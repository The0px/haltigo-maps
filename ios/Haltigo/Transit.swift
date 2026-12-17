import Foundation

typealias Seconds = Int

enum Language: String, CaseIterable, Identifiable, Codable {
    case fr, nl, de, en
    var id: String { rawValue }
    var name: String { switch self { case .fr: "Français"; case .nl: "Nederlands"; case .de: "Deutsch"; case .en: "English" } }
    var locale: Locale { Locale(identifier: rawValue + "_BE") }
    static let system = Locale.preferredLanguages.lazy.compactMap { Language(rawValue: String($0.prefix(2)).lowercased()) }.first ?? .fr
    private static let words = bundleData("phrases", as: [String: [String]].self) ?? [:]

    func text(_ key: String, _ args: String...) -> String {
        var label = key
        if self != .fr, let pair = Self.words[key], pair.count == 3 {
            label = pair[self == .nl ? 0 : (self == .de ? 1 : 2)]
        }
        for (i, value) in args.enumerated() {
            label = label.replacingOccurrences(of: "{\(i)}", with: value)
        }
        return label
    }

    func journeyDuration(_ seconds: Seconds) -> String {
        let total = max(1, (seconds + 59) / 60)
        if total < 60 { return "\(total) " + text("min") }
        return text("{0} h {1}", String(total / 60), String(format: "%02d", total % 60))
    }

    func network(_ id: String) -> String {
        switch id {
        case "sncb": self == .nl ? "NMBS" : "SNCB"
        case "stib": self == .nl ? "MIVB" : "STIB"
        case "tec": "TEC"
        default: "De Lijn"
        }
    }
}

func bundleData<T: Decodable>(_ resource: String, as type: T.Type) -> T? {
    guard let url = Bundle.main.url(forResource: resource, withExtension: "json"),
          let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(type, from: data)
}

let brusselsTime = TimeZone(identifier: "Europe/Brussels") ?? .gmt
func clock(_ seconds: Seconds) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = brusselsTime
    let time = calendar.dateComponents([.hour, .minute], from: Date(timeIntervalSince1970: Double(seconds)))
    return String(format: "%02d:%02d", time.hour ?? 0, time.minute ?? 0)
}
func unixTime() -> Int { Int(Date.now.timeIntervalSince1970) }

struct City: Decodable, Identifiable, Hashable {
    let id, region: String
    let names: [String: String]
    let coord: Geo

    func name(_ lang: Language) -> String { names[lang.rawValue] ?? names["fr"] ?? id }
    static let all = bundleData("cities", as: [City].self) ?? []
    static func home(_ lang: Language, id: String?) -> City {
        let start = id ?? (lang == .nl ? "antwerp" : lang == .de ? "eupen" : "charleroi")
        return all.first { $0.id == start } ?? City(id: "brussels", region: "brussels",
            names: ["fr": "Bruxelles", "nl": "Brussel", "de": "Brüssel", "en": "Brussels"], coord: Geo(4.35678, 50.84542))
    }
}

enum Transport: String, CaseIterable, Codable, Identifiable {
    case train, bus, tram, metro
    var id: String { rawValue }
    var label: String {
        switch self { case .train: "Train"; case .bus: "Bus"; case .tram: "Tram"; case .metro: "Métro" }
    }
    var symbol: String {
        switch self { case .train: "train.side.front.car"; case .bus: "bus.fill"; case .tram: "tram.fill"; case .metro: "tram.tunnel.fill" }
    }
    func supports(_ network: String?) -> Bool {
        guard let network else { return true }
        switch self {
        case .train: return network == "sncb"
        case .metro: return ["tec", "stib"].contains(network)
        case .bus: return true
        case .tram: return network != "sncb"
        }
    }
}

struct Line: Codable, Hashable, Identifiable {
    let id, name, title, color: String
    let `operator`: String
    let mode: Transport
}

struct Stop: Codable, Hashable, Identifiable {
    let id, name: String
    let `operator`: String
    let coord: Geo
    let modes: [Transport]
    let names: [String: String]?
    var short: String? = nil
    func label(_ lang: Language) -> String { names?[lang.rawValue] ?? name }
    func onBoardName(_ lang: Language) -> String { short ?? label(lang) }
    var point: Place { Place(name: name, coord: coord, stop: self) }
}

struct Place: Decodable, Hashable, Identifiable {
    let name: String
    var detail: String?
    let coord: Geo
    var stop: Stop?
    var id: String { stop?.id ?? "\(coord.lon)_\(coord.lat)_\(name)" }
    var endpoint: Endpoint { Endpoint(stop: stop?.id, coord: stop == nil ? coord : nil) }
}

struct Endpoint: Encodable, Sendable {
    let stop: String?
    let coord: Geo?
}

struct SearchResult: Decodable {
    let stops: [Stop]
    let lines: [Line]
    static let empty = SearchResult(stops: [], lines: [])
}

struct Warning: Decodable, Hashable { let title, detail: String }
struct RunID: Hashable, Sendable {
    let ref, day, agency: String
    var id: String { "\(agency)|\(day)|\(ref)" }
}

protocol Service {
    var line: Line { get }
    var ref: String { get }
    var day: String { get }
    var number: String? { get }
    var destination: String { get }
}
extension Service {
    var run: RunID { RunID(ref: ref, day: day, agency: line.operator) }
    var badge: String {
        if let n = number, !n.isEmpty, line.mode == .train, !line.name.contains(n) { return "\(line.name) \(n)" }
        return line.name
    }
}

struct RoadEstimate: Codable {
    let time, delay: Seconds
    let slow: Bool
    var departureDelay: Seconds? = nil

    func label(_ lang: Language) -> String {
        if delay < 60 { return lang.text("Circulation ralentie") }
        let minutes = String((delay + 30) / 60)
        return lang.text(slow ? "Trafic · retard estimé de {0} min" : "Retard estimé · +{0} min", minutes)
    }
}

protocol Timed {
    var road: RoadEstimate? { get }
    var status: String { get }
    var arrival: Seconds { get }
    var departure: Seconds { get }
    var scheduledArrival: Seconds { get }
    var scheduled: Seconds { get }
    var platform: String? { get }
    var estimated: Bool? { get }
}
extension Timed {
    func traffic(at now: Seconds, departing: Bool = true) -> RoadEstimate? {
        guard status == "planned", let road, (0..<36).contains(now - road.time) else { return nil }
        let delay = departing ? (road.departureDelay ?? road.delay) : road.delay
        guard delay >= 60 || road.slow else { return nil }
        return RoadEstimate(time: road.time, delay: delay, slow: road.slow)
    }

    // Planning, alarms and boarding keep the original times.
    func forecastDelay(at now: Seconds, departing: Bool = true) -> Seconds {
        let delay = traffic(at: now, departing: departing)?.delay ?? 0
        return delay >= 60 ? delay : 0
    }

    func displayTime(_ time: Seconds, at now: Seconds) -> String {
        let extra = forecastDelay(at: now, departing: time == departure)
        return ((extra > 0 || estimated == true) && !cancelled ? "≈ " : "") + clock(time + extra)
    }

    func projected(_ time: Seconds, at now: Seconds) -> Seconds? {
        let result = time + forecastDelay(at: now, departing: time == departure)
        return !cancelled && result / 60 >= now / 60 ? result : nil
    }

    var cancelled: Bool { status == "cancelled" || status == "skipped" }
    // Compare the same two minutes shown on the board. A scheduled pause
    // can absorb an incoming delay, even when arrival now equals departure.
    func minutesLate(departing: Bool) -> Int {
        departing ? departure / 60 - scheduled / 60 : arrival / 60 - scheduledArrival / 60
    }
    var quality: String {
        if cancelled { return status == "skipped" ? "Arrêt non desservi" : "Supprimé" }
        if status == "updated" { return "En direct" }
        return estimated == true ? "Heure estimée" : "Prévu"
    }
}

struct Departure: Codable, Identifiable, Service, Timed {
    let line: Line
    let ref, day, destination, status: String
    let number, platform: String?
    let index, departure, scheduled: Int
    var arrival: Seconds { departure }
    var scheduledArrival: Seconds { scheduled }
    let estimated: Bool?
    var road: RoadEstimate? = nil
    var id: String { "\(run.id)|\(index)" }
}

struct Board: Decodable {
    let stop: Stop
    let departures: [Departure]
    let nearby: [Stop]
    let alerts: [Warning]
}

struct LineDetail: Decodable {
    let line: Line
    let variants: [Branch]
    let alerts: [Warning]
    struct Branch: Decodable, Identifiable {
        let destination, ref, day: String
        let stops: [Stop]
        let path: [Geo]
        var id: String { "\(day)|\(ref)" }
    }
}
struct Call<S: Decodable & Sendable>: Decodable, Timed {
    let stop: S
    let arrival, departure, scheduledArrival, scheduled: Seconds
    let platform, plannedPlatform: String?
    let status: String
    let estimated: Bool?
    let board, alight: Bool
    var road: RoadEstimate? = nil
    func replacingStop(_ original: Stop) -> Call<Stop> {
        Call<Stop>(stop: original, arrival: arrival, departure: departure, scheduledArrival: scheduledArrival,
                   scheduled: scheduled, platform: platform, plannedPlatform: plannedPlatform, status: status,
                   estimated: estimated, board: board, alight: alight, road: road)
    }
}
typealias Visit = Call<Stop>
struct StopReference: Decodable { let id: String }

struct JourneyResult: Decodable { let journeys: [Journey] }
struct Journey: Decodable, Identifiable {
    let departure, arrival: Seconds
    let walk, metres: Double
    let legs: [Leg]
    let alerts: [Warning]?
    var access: Geo? = nil
    // Detailed footpaths are resolved locally after opening this journey.
    private enum CodingKeys: String, CodingKey { case departure, arrival, walk, metres, legs, alerts, access }
    var paths = [Int: Walk]()
    var id: String { "\(departure)|" + legs.map(\.id).joined(separator: ":") }
}
struct Leg: Decodable, Identifiable, Service {
    let ref, day, destination: String
    let line: Line
    let number: String?
    let from, to: Visit
    let start, end: Int
    let path: [Geo]
    let schematic: Bool
    let gaps: [[Int]]?
    let walk, metres: Double
    var access: Geo? = nil
    var id: String { "\(run.id)|\(start)|\(end)" }
}

struct Vehicle: Decodable, Identifiable, Service {
    let line: Line
    let ref, day, destination, source, next: String
    let number: String?
    let coord: Geo
    let index, time: Int
    let until: Int?
    let samples: [Geo]?
    let trace: Motion?
    let family: String?
    let turns: [Double]?
    var bearing: Double? = nil
    var id: String { run.id }

    func fresh(at now: Double) -> Bool {
        if let until, now > Double(until) { return false }
        let age = now - Double(time)
        switch source {
        case "gps": return (-15.0..<36.0).contains(age)
        case "network": return (-15.0..<90.0).contains(age)
        default: return age <= 45
        }
    }

    func estimated(at now: Seconds) -> Bool {
        (source != "gps" && source != "network") || (trace?.coast != nil && now - time > 1)
    }

    var label: String {
        switch source {
        case "gps": "Position GPS"
        case "network": "En direct"
        case "updated": "Heure estimée"
        default: "D’après les horaires"
        }
    }
}
struct Display: Decodable {
    let at: Seconds
    let family: String
    let index: Int?
    let stopped, waiting, pending, done: Bool?
    let offset: Double?
    let motion: Vehicle?
    var tunnels: [[Double]]?
    var rideClock: [Double]?

    func current(at now: Seconds) -> Bool { (-3...45).contains(now - at) }
    func position(at now: Double) -> VehiclePosition? {
        guard current(at: Int(now)), let motion else { return nil }
        return VehicleTrack(motion).position(now)
    }
    func quality(at now: Seconds) -> String {
        guard current(at: now) else { return "Position indisponible" }
        if pending == true { return "Départ à confirmer" }
        if done == true { return "Course terminée" }
        if waiting == true { return "Départ prévu" }
        guard let motion, motion.fresh(at: Double(now)) else { return "Position indisponible" }
        return observed && motion.estimated(at: now) ? "Position estimée" : motion.label
    }
    var observed: Bool { motion?.source == "gps" || motion?.source == "network" }
    func stopDescription(at now: Seconds) -> String? {
        guard current(at: now), done != true else { return nil }
        if waiting == true || pending == true { return "Départ" }
        guard motion?.fresh(at: Double(now)) == true else { return nil }
        guard stopped == true else { return "Prochain arrêt" }
        return motion?.estimated(at: now) == false ? "À l’arrêt" : "Arrêt estimé"
    }
}
struct Trip: Decodable, Service {
    let line: Line
    let ref, day, destination: String
    let number, platformKey: String?
    let path: [Geo]
    let offsets: [Int]
    let schematic: Bool
    let gaps: [[Int]]?
    var calls: [Visit]
    var alerts: [Warning]
    var display: Display?

    var validShape: Bool {
        calls.count >= 2 && offsets.count == calls.count && path.count >= 2 &&
        offsets.allSatisfy(path.indices.contains) && zip(offsets, offsets.dropFirst()).allSatisfy { $0 <= $1 }
    }
    func accepts(_ leg: Leg) -> Bool {
        guard run == leg.run, calls.indices.contains(leg.start), calls.indices.contains(leg.end), leg.start < leg.end else { return false }
        let board = calls[leg.start], alight = calls[leg.end]
        return board.stop.id == leg.from.stop.id && alight.stop.id == leg.to.stop.id &&
            board.scheduled == leg.from.scheduled && alight.scheduledArrival == leg.to.scheduledArrival &&
            !board.cancelled && !alight.cancelled && board.board && alight.alight
    }
    func updating(_ update: TripUpdate) -> Trip? {
        guard ref == update.ref, day == update.day, line.id == update.line.id, line.operator == update.line.operator,
              platformKey == update.platformKey, calls.count == update.calls.count,
              zip(calls, update.calls).allSatisfy({ original, newer in
                  original.stop.id == newer.stop.id && original.scheduled == newer.scheduled &&
                  original.scheduledArrival == newer.scheduledArrival
              }) else { return nil }
        var result = self
        result.calls = zip(calls, update.calls).map { $1.replacingStop($0.stop) }
        result.alerts = update.alerts
        result.display = update.display
        result.display?.tunnels = display?.tunnels
        return result
    }
    func underground(_ metres: Double) -> Bool {
        display?.tunnels?.contains { $0.count == 2 && $0[0] <= metres && metres < $0[1] } ?? false
    }
}
struct TripUpdate: Decodable {
    let ref, day: String
    let line: Line
    let platformKey: String?
    let calls: [Call<StopReference>]
    let alerts: [Warning]
    let display: Display?
}

struct Area: Decodable {
    struct Track: Decodable {
        let path: [Geo]
        let color: String
        let offset: Double?
        let kind: String?
    }
    struct Bulletin: Decodable { let alerts: [Warning] }
    let stops: [Stop]
    let vehicles: [Vehicle]
    var tracks: [Track]?
    let traffic: [Bulletin]
    static let empty = Area(stops: [], vehicles: [], tracks: [], traffic: [])
}

struct Walk: Decodable {
    struct Cue: Decodable {
        let at: Double
        let text: String
        let labels: [String: String]?
        var direction: String? = nil

        var symbol: String {
            switch direction {
            case "left", "sharp left": "arrow.turn.up.left"
            case "right", "sharp right": "arrow.turn.up.right"
            case "slight left": "arrow.up.left"
            case "slight right": "arrow.up.right"
            case "straight": "arrow.up"
            case "roundabout": "arrow.counterclockwise"
            case "uturn": "arrow.uturn.down"
            case "end": "flag.checkered"
            default: "figure.walk"
            }
        }
    }
    let path: [Geo]
    let cues: [Cue]
    let duration: Int
    let distance: Double
    let source: String?
}
