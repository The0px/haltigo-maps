import CryptoKit
import Foundation

struct Reading {
    static let planningAccuracy = 100.0
    let point: Geo
    let time: Double
    let accuracy, speed, bearing: Double

    func valid(_ now: Int, maximum: Double = 60, age: Double = 15) -> Bool {
        (-90...90).contains(point.lat) && (-180...180).contains(point.lon) &&
            (0...maximum).contains(accuracy) && (-3...age).contains(Double(now) - time)
    }

    // Only the map may retain an older fix. Planning, sharing and guidance
    // use their own stricter age and accuracy limits.
    func displayable(at now: Int) -> Bool {
        valid(now, maximum: 25_000, age: 180)
    }
    var overviewZoom: Float {
        min(16.6, max(8, Float(log2(10_000_000 / max(1, accuracy)))))
    }
}

struct Assistance {
    struct Sample: Codable, Equatable {
        let step: Int
        let at: Seconds
        func decode(_ stops: [Double], from: Int, to: Int) -> Double? {
            guard stops.indices.contains(from), stops.indices.contains(to),
                  (from * 64 ... to * 64).contains(step) else { return nil }
            let i = step / 64
            return step % 64 == 0 ? stops[i] : stops[i] + (stops[i + 1] - stops[i]) * Double(step % 64) / 64
        }
        static func measured(_ offset: Double, stops: [Double], from: Int, to: Int, at: Seconds) -> Sample {
            let i = min(to, max(from, stops.lastIndex(where: { $0 <= offset }) ?? from))
            if i == to { return Sample(step: i * 64, at: at) }
            let length = max(1, stops[i + 1] - stops[i])
            let bins = Double(min(64, max(1, Int(length / 50))))
            let bin = min(bins, max(0, ((offset - stops[i]) / length * bins).rounded()))
            return Sample(step: i * 64 + Int((bin * 64 / bins).rounded()), at: at)
        }
    }

    struct Payload: Encodable {
        let room, member: String
        var step: Int?
        var at: Seconds?
        var leave: Bool?
    }
    struct Result: Decodable { let key: String?; let hint: Sample? }
    let room: String
    let member = UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
    init(_ run: RunID, count: Int) {
        let value = "haltigo.v1|\(run.agency)|\(run.day)|\(count)|\(run.ref)"
        room = SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
    }
    func exchange(_ sample: Sample?, leave: Bool = false) async throws -> Result {
        let payload = Payload(room: room, member: member, step: sample?.step, at: sample?.at, leave: leave ? true : nil)
        return try await Network.send(.share, payload, as: Result.self)
    }
}

enum GuidanceSource {
    case device, network, prediction, clock, peer, stale
    var description: String {
        switch self {
        case .device: "Position GPS"
        case .network: "En direct"
        case .prediction: "Position estimée"
        case .clock: "D’après les horaires"
        case .peer: "Estimation des voyageurs"
        case .stale: "Recherche du signal GPS…"
        }
    }
}

struct ProgressReading {
    let offset: Double
    let index: Int
    let stopped: Bool
    let source: GuidanceSource
    let at: Int
    let sample: Assistance.Sample?
    var pace: RideSpeed? = nil
    var confirmed: Bool { source == .device || source == .network }
}

struct StopSign {
    let stop: Stop
    let caption: [String]
    let at: Seconds
    let departing: Bool
    let displayedTime: String?
}

extension Trip {
    // The clock follows the station named in the banner, including at a
    // lengthy intermediate stop. Keep the rider's destination ETA separate.
    func stopSign(at now: Seconds, progress: ProgressReading? = nil, destination: Int? = nil) -> StopSign? {
        guard let index = progress?.index ?? display?.index, calls.indices.contains(index) else { return nil }
        let call = calls[index]
        let label: String
        let source: String
        let stopped: Bool
        let awaitingDeparture: Bool
        let confirmed: Bool
        if let progress {
            guard progress.source != .stale else { return nil }
            awaitingDeparture = false
            confirmed = progress.confirmed
            stopped = progress.stopped
            label = stopped ? (confirmed ? "À l’arrêt" : "Arrêt estimé") : "Prochain arrêt"
            source = progress.source.description
        } else {
            guard let display, let stop = display.stopDescription(at: now) else { return nil }
            awaitingDeparture = display.waiting == true || display.pending == true
            confirmed = display.observed && display.motion?.estimated(at: now) == false
            label = stop
            stopped = display.stopped == true
            source = display.quality(at: now)
        }
        let departing = index < (destination ?? calls.count - 1) && (index == 0 || stopped || awaitingDeparture)
        let caption: [String]
        if awaitingDeparture { caption = [source] }
        else if departing { caption = confirmed ? ["À l’arrêt", "Départ"] : ["Départ estimé"] }
        else if stopped { caption = [label] }
        else { caption = [label, source] }
        let time = departing ? call.departure : call.arrival
        let valid = call.projected(time, at: now) != nil
        return StopSign(stop: call.stop, caption: caption, at: time, departing: departing,
                        displayedTime: valid ? call.displayTime(time, at: now) : nil)
    }
}

struct RideRoute {
    let course: Course
    let offsets: [Double]
    let from, to: Int
    let run: RunID
    let first, last: String
    let plannedFrom, plannedTo: Int
    let gaps: [ClosedRange<Double>]

    init?(_ trip: Trip, from: Int, to: Int) {
        guard trip.validShape, from >= 0, to > from, trip.calls.indices.contains(to), trip.calls.count <= 512,
              !trip.calls[from].cancelled, !trip.calls[to].cancelled, trip.calls[from].board, trip.calls[to].alight else { return nil }
        let path = Course(trip.path)
        let stops = trip.offsets.map { path.metres[$0] }
        guard stops[to] > stops[from], path.length < 800000 else { return nil }
        course = path
        offsets = stops
        self.from = from
        self.to = to
        run = trip.run
        first = trip.calls[from].stop.id
        last = trip.calls[to].stop.id
        plannedFrom = trip.calls[from].scheduled
        plannedTo = trip.calls[to].scheduledArrival
        if trip.schematic {
            let skipped = (trip.gaps ?? []).compactMap { pair -> ClosedRange<Double>? in
                guard pair.count == 2, pair[0] <= pair[1], path.path.indices.contains(pair[0]), path.path.indices.contains(pair[1]) else { return nil }
                return path.metres[pair[0]] ... path.metres[pair[1]]
            }
            gaps = skipped.isEmpty ? [0 ... path.length] : skipped
        } else { gaps = [] }
    }
    func matches(_ trip: Trip) -> Bool {
        guard trip.run == run, trip.calls.count == offsets.count else { return false }
        let board = trip.calls[from], end = trip.calls[to]
        return first == board.stop.id && last == end.stop.id && board.scheduled == plannedFrom &&
            end.scheduledArrival == plannedTo && !board.cancelled && !end.cancelled && end.alight
    }
    func fraction(_ offset: Double) -> Double { max(0, min(1, (offset - offsets[from]) / (offsets[to] - offsets[from]))) }

    func stopsRemaining(_ progress: ProgressReading, on trip: Trip) -> Int? {
        guard progress.source != .stale, (from...to).contains(progress.index),
              matches(trip) else { return nil }
        let start = progress.index + (progress.stopped ? 1 : 0)
        guard start <= to else { return 0 }
        return trip.calls[start...to].count { !$0.cancelled }
    }

    // The operator may have no GPS in a tunnel. Time samples are prepared
    // by the same timetable as the web map. Only continue beyond the normal
    // freshness window inside a known, uninterrupted underground section.
    fileprivate func estimate(_ trip: Trip, now: Double, prior: ProgressReading?) -> Double? {
        guard let display = trip.display, display.waiting != true, display.done != true,
              display.pending != true, display.motion == nil, let samples = display.rideClock,
              samples.count >= 4, samples.count.isMultiple(of: 2), samples.first == 0,
              let base = display.offset, abs(base - samples[1]) <= 0.2 else { return nil }
        let age = now - Double(display.at)
        guard age >= 0, age <= 150, age <= samples[samples.count - 2] else { return nil }
        let value = Motion.timedOffset(samples, age)
        guard value >= offsets[from] - 0.1, value <= offsets[to] + 0.1 else { return nil }
        if age > 45 {
            guard let prior, prior.source == .clock, prior.at == display.at,
                  display.tunnels?.contains(where: {
                      $0.count == 2 && $0[0] <= base && base <= value && value < $0[1]
                  }) == true else { return nil }
        }
        return value
    }

    // Only actual nearby observations can confirm arrival or leave the device.
    // Time interpolation, steps and peers can change the displayed estimate.
    func progress(_ trip: Trip, now: Int, fix: Reading?, stepping: Bool, prior: ProgressReading?,
                  hint: Assistance.Sample?) -> ProgressReading? {
        guard matches(trip) else { return nil }
        let start = offsets[from], end = offsets[to]
        let previous = prior.flatMap { now - $0.at <= 120 ? $0.offset : nil }
        let info = trip.display.flatMap { (-3...45).contains(now - $0.at) ? $0 : nil }
        let expected = previous ?? info?.offset ?? start
        let train = trip.line.mode == .train
        let window = max(320, Double(now - (prior?.at ?? now - 60)) * (train ? 70 : 30))
        let low = max(0, max(start - 40, expected - (previous == nil ? window : 90)))
        let high = min(end + 70, expected + window)
        var source = GuidanceSource.stale
        var at = prior?.at ?? now
        var offset = previous ?? start
        var stopped = false
        var sample: Assistance.Sample?
        var pace: RideSpeed?
        if let fix, fix.valid(now, maximum: 38), let match = course.closest(fix.point, low: low, high: high, expected: expected),
           match.distance < max(22, min(54, fix.accuracy * 1.6)), !gaps.contains(where: { $0.contains(match.offset) }),
           fix.speed < 5 || fix.bearing < 0 || abs(turn(fix.bearing, course.heading(match.offset, span: 14))) < 100 {
            source = .device
            at = Int(fix.time)
            offset = match.offset
            stopped = fix.speed < 1.8
            if !stepping, !stopped, fix.accuracy <= 28, fix.speed <= (train ? 85 : 32),
               fix.bearing < 0 || abs(turn(fix.bearing, course.heading(match.offset, span: 14))) < 65 {
                pace = RideSpeed(at: fix.time, metresPerSecond: fix.speed)
            }
            if !stepping && fix.accuracy <= 30 && (0...12).contains(now - at) {
                sample = Assistance.Sample.measured(offset, stops: offsets, from: from, to: to, at: at)
            }
        } else if let info, let vehicle = info.motion, let value = info.offset,
                  (vehicle.source == "gps" || vehicle.source == "network"),
                  vehicle.run == trip.run, vehicle.time <= now + 3, vehicle.fresh(at: Double(now)) {
            source = .network
            at = vehicle.time
            offset = value
            stopped = info.stopped == true
        } else if let hint, hint.fresh(at: now), !stepping, (from * 64 ..< to * 64).contains(hint.step),
                  !trip.calls[hint.step / 64].cancelled, hint.at > (prior?.confirmed == true ? prior?.at ?? 0 : 0),
                  let suggested = hint.decode(offsets, from: from, to: to),
                  suggested >= low, suggested <= high, abs(suggested - expected) < (train ? 1800 : 550) {
            source = .peer
            offset = suggested
            at = hint.at
        } else if let value = estimate(trip, now: Double(now), prior: prior), let display = trip.display {
            source = .clock
            offset = value
            at = display.at
            stopped = offsets[from...to].contains { abs($0 - value) < 0.2 }
        } else if let info, let value = info.offset, info.motion?.source != "gps", info.motion?.source != "network" {
            source = info.motion?.source == "updated" ? .prediction : .clock
            offset = value
            at = info.at
            stopped = info.stopped == true
        }
        offset = min(end, max(start, offset))
        // Clock samples are already aligned to the route to a decimetre.
        // A GPS tolerance here would keep naming the stop we just left.
        let radius: Double = source == .clock ? 0.2 : (stopped ? 26 : 4)
        let next = (from...to).first { !trip.calls[$0].cancelled && offsets[$0] >= offset - radius } ?? to
        return ProgressReading(offset: offset, index: next, stopped: stopped && abs(offsets[next] - offset) <= radius,
                               source: source, at: at, sample: sample, pace: pace)
    }
}

// This only drives the local camera and mesh. It never writes into the
// operator's Vehicle, the progress reading, the relay or the alert clock.
struct RideMotion {
    private var run: RunID?
    private var boarding = 0, alighting = 0
    private var pace = RidePace()

    func moving(_ clock: Double) -> Bool { pace.moving(clock) }

    // Reuse the provider's animated trace only while it is the very
    // observation selected by guidance. A rider's own fix takes priority.
    static func followsReport(_ vehicle: Vehicle, trip: Trip, reading: ProgressReading, now: Double) -> Bool {
        guard reading.source == .network, !reading.stopped,
              vehicle.run == trip.run, vehicle.time == reading.at, vehicle.fresh(at: now),
              let offset = trip.display?.offset else { return false }
        return abs(offset - reading.offset) < 0.2
    }

    mutating func pose(_ ride: RideRoute?, trip: Trip?, reading: ProgressReading?,
                       clock: Double, animate: Bool, now: Double? = nil,
                       acceleration: RideAcceleration? = nil) -> VehiclePosition? {
        guard let ride, let trip, let reading, ride.matches(trip), reading.source != .stale,
              reading.offset.isFinite, (ride.from...ride.to).contains(reading.index),
              reading.confirmed || (trip.display?.done != true && trip.display?.waiting != true &&
                trip.display?.pending != true) else {
            self = RideMotion()
            return nil
        }
        if !animate {
            self = RideMotion()
            return VehiclePosition(coord: ride.course.point(reading.offset), track: ride.course, offset: reading.offset)
        }
        if run != ride.run || boarding != ride.from || alighting != ride.to {
            pace = RidePace()
            run = ride.run
            boarding = ride.from
            alighting = ride.to
        }
        var sample: Double?
        var advance: Double?
        var reference = Double(reading.at)
        if let now {
            if reading.source == .clock, reading.at == trip.display?.at {
                sample = ride.estimate(trip, now: now, prior: reading)
            } else if reading.source == .device, !reading.stopped, let speed = reading.pace {
                advance = speed.travel(now)
                reference = speed.at
            } else if let vehicle = trip.display?.motion,
                      Self.followsReport(vehicle, trip: trip, reading: reading, now: now) {
                advance = vehicle.trace?.advance(now - Double(vehicle.time))
            }
        }
        let start = ride.offsets[ride.from], end = ride.offsets[ride.to]
        var next = reading.index
        while next < ride.to && (ride.offsets[next] <= reading.offset || trip.calls[next].cancelled) {
            next += 1
        }
        let stop = ride.offsets[next]
        let ahead = min(advance ?? 0, max(0, stop - reading.offset))
        let value = min(end, max(start, sample ?? (reading.offset + ahead)))
        let dynamic = sample != nil || advance != nil
        let stopped = sample != nil ? reading.stopped && abs(value - reading.offset) < 0.2
            : reading.stopped || value >= end || advance != nil && value >= stop
        let a = dynamic && !stopped ? acceleration?.along(clock, bearing: ride.course.heading(value, span: 12)) : nil
        let ceiling = dynamic && value <= stop ? min(stop, end) : end
        let shown = pace.position(value, clock: clock, source: reading.source, report: reference,
                                  dynamic: dynamic, stopped: stopped, acceleration: a, floor: start,
                                  ceiling: ceiling, rate: trip.line.mode == .train ? 52 : 25)
        return VehiclePosition(coord: ride.course.point(shown), track: ride.course, offset: shown)
    }
}

struct WalkProgress {
    static let maximumAccuracy = 40.0
    let course: Course
    let walk: Walk
    private(set) var offset = 0.0
    private(set) var cue = 0
    private(set) var offRoute = false
    private(set) var arrived = false
    private(set) var fresh = false
    private var offSince: Int?
    init(_ walk: Walk) {
        self.walk = walk
        course = Course(walk.path)
    }
    mutating func update(_ fix: Reading?, now: Seconds) {
        fresh = false
        guard let fix, fix.valid(now, maximum: Self.maximumAccuracy) else { return }
        guard let hit = course.closest(fix.point, expected: offset) else { return }
        fresh = true
        if hit.distance > max(28, fix.accuracy * 1.45) {
            if offSince == nil { offSince = now }
            offRoute = now - (offSince ?? now) >= 8
            return
        }
        offSince = nil
        offRoute = false
        offset = hit.offset
        cue = walk.cues.lastIndex(where: { $0.at <= offset + 3 }) ?? 0
        arrived = course.length - offset <= 15 && fix.accuracy <= 25 && fix.point.distance(course.point(course.length)) < 22
    }
}
