import Foundation

private let radians = Double.pi / 180

struct Geo: Hashable, Codable {
    let lon, lat: Double
    init(_ longitude: Double, _ latitude: Double) {
        lon = longitude
        lat = latitude
    }

    init(from decoder: Decoder) throws {
        var elements = try decoder.unkeyedContainer()
        lon = try elements.decode(Double.self)
        lat = try elements.decode(Double.self)
        guard elements.isAtEnd, abs(lon) <= 180, abs(lat) <= 90 else { throw URLError(.cannotParseResponse) }
    }
    func encode(to encoder: Encoder) throws {
        var pair = encoder.unkeyedContainer()
        try pair.encode(lon)
        try pair.encode(lat)
    }
    var inRegion: Bool { (2.45...6.45).contains(lon) && (49.45...51.55).contains(lat) }
    var areaCenter: Geo {
        Geo(min(6.45, max(2.45, (lon * 1000).rounded() / 1000)), min(51.55, max(49.45, (lat * 1000).rounded() / 1000)))
    }
    func xy(to p: Geo) -> SIMD2<Double> {
        SIMD2((p.lon - lon) * cos((p.lat + lat) * radians / 2), p.lat - lat) * 111195
    }
    func distance(_ other: Geo) -> Double {
        let v = xy(to: other)
        return hypot(v.x, v.y)
    }
    func heading(_ other: Geo) -> Double {
        let v = xy(to: other)
        return atan2(v.x, v.y) / radians
    }
    func mix(_ other: Geo, _ t: Double) -> Geo {
        Geo(lon + (other.lon - lon) * t, lat + (other.lat - lat) * t)
    }
}

func turn(_ from: Double, _ to: Double) -> Double {
    let delta = (to - from).truncatingRemainder(dividingBy: 360)
    return delta < -180 ? delta + 360 : delta > 180 ? delta - 360 : delta
}

struct Course {
    let path: [Geo]
    let metres: [Double]
    var length: Double { metres.last ?? 0 }

    init(_ points: [Geo]) {
        path = points
        var distance = 0.0
        metres = points.indices.map { i in
            if i > 0 { distance += points[i - 1].distance(points[i]) }
            return distance
        }
    }

    private func index(_ s: Double) -> Int {
        var left = 0, right = path.count - 1
        while right - left > 1 {
            let mid = (right + left) / 2
            if metres[mid] < s { left = mid } else { right = mid }
        }
        return left
    }
    func point(_ s: Double) -> Geo {
        guard let first = path.first, let last = path.last else { return Geo(0, 0) }
        if s <= 0 { return first }
        if s >= length { return last }
        let i = index(s)
        let f = (s - metres[i]) / max(0.0001, metres[i + 1] - metres[i])
        return path[i].mix(path[i + 1], f)
    }
    func heading(_ s: Double, span: Double = 4) -> Double {
        let middle = min(max(0, s), length)
        return point(middle - span).heading(point(middle + span))
    }
    struct Match { let offset, distance: Double }
    // A window around the last accepted observation keeps crossings and return
    // tracks from skipping half a journey. Reject distant fixes at the caller.
    func closest(_ p: Geo, low: Double = 0, high: Double = .infinity, expected: Double? = nil) -> Match? {
        guard path.count > 1, high >= low else { return nil }
        let a = index(max(0, low)), b = index(min(length, high))
        var best: Match?
        var bestScore = Double.infinity
        for i in a...b {
            let v = path[i].xy(to: path[i + 1]), d = path[i].xy(to: p)
            let square = v.x * v.x + v.y * v.y
            guard square > 0.00001 else { continue }
            let t = min(1, max(0, (v.x * d.x + v.y * d.y) / square))
            let s = metres[i] + (metres[i + 1] - metres[i]) * t
            guard s >= low, s <= high else { continue }
            let distance = hypot(d.x - v.x * t, d.y - v.y * t)
            let score = distance + (expected.map { min(abs(s - $0) * 0.024, 38) } ?? 0)
            if score < bestScore {
                best = Match(offset: s, distance: distance)
                bestScore = score
            }
        }
        return best
    }
}

struct Motion: Decodable {
    let points: [Double]
    let motion: [Double]
    let coast: Coast?
    var origin: Double? = nil

    struct Coast: Decodable {
        let speed, limit: Double
        // Mirrors the visual prediction in shared/vehicleMotion.ts. Never used
        // for boarding, peer reports, or arrival notifications.
        func travel(_ seconds: Double) -> Double {
            let remaining = min(300, limit)
            guard remaining > 0, speed >= 0.6, seconds > 0 else { return 0 }
            let age = min(46, seconds)
            let elapsed = age <= 12 ? age : 12 + (age - 12) * 0.75 * (1 - (age - 12) / 68)
            let projected = elapsed * min(speed, 20)
            let braking = min(65, remaining / 2, speed * 3)
            let cruise = remaining - braking
            if projected <= cruise { return projected }
            let rest = max(0, 1 - (projected - cruise) / (2 * braking))
            return remaining - braking * rest * rest
        }
    }

    func course(at base: Geo) -> Course? {
        guard points.count >= 4, points.count.isMultiple(of: 2), motion.count >= 2, motion.count.isMultiple(of: 2) else { return nil }
        let path = stride(from: 0, to: points.count, by: 2).map { i in
            Geo(base.lon + points[i] / 1e6, base.lat + points[i + 1] / 1e6)
        }
        return Course(path)
    }
    func offset(_ seconds: Double) -> Double {
        guard motion.count >= 2, motion.count.isMultiple(of: 2) else { return 0 }
        if let coast { return motion[1] + coast.travel(seconds) }
        return Self.timedOffset(motion, seconds)
    }
    func advance(_ seconds: Double) -> Double {
        guard motion.count >= 2 else { return 0 }
        return offset(max(0, seconds)) - motion[1]
    }
    static func timedOffset(_ motion: [Double], _ seconds: Double) -> Double {
        guard motion.count >= 2, motion.count.isMultiple(of: 2) else { return 0 }
        for i in stride(from: 2, to: motion.count, by: 2) where seconds <= motion[i] {
            let t = min(1, max(0, (seconds - motion[i - 2]) / max(0.00001, motion[i] - motion[i - 2])))
            return motion[i - 1] + (motion[i + 1] - motion[i - 1]) * t
        }
        return motion.last ?? 0
    }
}

struct VehiclePosition {
    let coord: Geo
    let track: Course?
    let offset: Double
    var turns: [Double]? = nil
    var measuredHeading: Double? = nil
    func heading(_ delta: Double = 0, span: Double = 4) -> Double? {
        guard let track, track.length > 0.2 else { return measuredHeading }
        let low = turns?.last(where: { $0 + 0.2 < offset }) ?? 0
        let high = turns?.first(where: { $0 + 0.2 >= offset }) ?? track.length
        let s = max(low, min(high, offset + delta))
        let a = max(low, s - span), b = min(high, s + span)
        return track.point(a).heading(track.point(b))
    }
}

func correctionSeconds(_ metres: Double, rate: Double) -> Double {
    let ordinary = 0.35 + abs(metres) / rate
    return min(14, max(0.6, ordinary - max(0, ordinary - 5.2) * 0.55))
}

// Match vehicleCorrection.ts. Ease the residual, preserving the distance
// travelled during catch-up and the velocity at both ends.
struct RouteCorrection {
    let from, target, start, duration, speed: Double
    var catchUp = false

    func offset(_ current: Double, at now: Double) -> Double {
        let t = min(1, max(0, (now - start) / duration))
        if t >= 1 { return current }
        let blend = t * t * (3 - 2 * t)
        let travel = (current - target) * t * (2 - t)
        let inertia = speed * duration * t * (1 - t) * (1 - t)
        let shown = from + (target - from) * blend + travel + inertia
        return catchUp ? max(from, shown) : min(max(from, current), max(min(from, current), shown))
    }
}

struct VehicleTrack {
    let item: Vehicle
    let course: Course?
    let family: String?
    private var correction: RouteCorrection?

    init(_ item: Vehicle, family: String? = nil, previous: VehicleTrack? = nil, now: Double = 0) {
        self.item = item
        self.family = family ?? item.family
        if let trace = item.trace { course = trace.course(at: item.coord) }
        else if let samples = item.samples { course = Course([item.coord] + samples) }
        else { course = nil }
        guard let old = previous, old.item.run == item.run, old.item.source == item.source,
              item.time >= old.item.time, item.time - old.item.time < (item.source == "network" ? 90 : 46), let course else { return }
        if item.time == old.item.time {
            if item.coord == old.item.coord, item.trace?.origin == old.item.trace?.origin {
                correction = old.correction
            }
            return
        }
        guard let from = old.position(now), let target = rawPosition(now), target.track != nil else { return }
        // Keep the correct side of overlapping streets as the trace window moves.
        let start: Double
        if let prior = old.item.trace?.origin, let origin = item.trace?.origin, from.track != nil {
            start = prior + from.offset - origin
        } else if let hit = course.closest(from.coord) {
            start = hit.offset
        } else { return }
        let delta = target.offset - start
        guard (0...course.length).contains(start), course.point(start).distance(from.coord) <= 3,
              abs(delta) >= 0.2 else { return }
        let rate = item.line.mode == .train ? 52.0 : item.line.mode == .bus ? 19.0 : 25.0
        let duration = correctionSeconds(delta, rate: rate)
        let age = now - Double(item.time)
        let forward = delta < 0 ? (item.trace?.offset(age + 1) ?? target.offset) - target.offset : 0
        let wait = forward > 0 ? min(14, max(duration, -1.7 * delta / forward)) : duration
        let catchUp = forward > 0 && (item.trace?.offset(age + wait) ?? target.offset) >= start
        let speed = (from.offset - (old.position(now - 0.1)?.offset ?? from.offset)) * 10
        correction = RouteCorrection(from: start, target: target.offset, start: now,
                                     duration: catchUp ? wait : duration, speed: max(0, min(rate * 1.5, speed)),
                                     catchUp: catchUp)
    }

    // Only the marker and camera see this visual transition. Guidance and
    // notifications continue to use the original timestamped observation.
    func position(_ now: Double) -> VehiclePosition? {
        let target = rawPosition(now)
        guard let shift = correction, let pose = target, let path = pose.track,
              now < shift.start + shift.duration else { return target }
        let s = shift.offset(pose.offset, at: now)
        return VehiclePosition(coord: path.point(s), track: path, offset: s, turns: pose.turns)
    }

    private func rawPosition(_ now: Double) -> VehiclePosition? {
        let age = now - Double(item.time)
        guard item.fresh(at: now) else { return nil }
        let measured = VehiclePosition(coord: item.coord, track: nil, offset: 0, measuredHeading: item.bearing)
        guard let course else { return measured }
        let s: Double
        if let trace = item.trace {
            s = trace.offset(max(0, age))
            if age <= 0 || (trace.coast == nil && trace.motion.count <= 2) {
                let onTrack = course.point(s)
                let close = item.coord.distance(onTrack) <= (item.line.mode == .bus ? 17 : 32)
                guard close else { return measured }
                return VehiclePosition(coord: onTrack, track: course, offset: s, turns: item.turns)
            }
        } else if course.path.count > 1 {
            let i = min(course.path.count - 2, max(0, Int(age / 5)))
            let left = Double(i * 5)
            let duration = min(5, Double((item.until ?? item.time + 60) - item.time) - left)
            let t = min(1, max(0, (age - left) / max(0.01, duration)))
            s = course.metres[i] + (course.metres[i + 1] - course.metres[i]) * t
        } else { s = 0 }
        return VehiclePosition(coord: course.point(s), track: course, offset: s, turns: item.turns)
    }
}

// Track the last submitted centre independently of the SDK's delayed
// camera callbacks. Only interrupted observations need a second transition.
struct FollowMotion {
    // A double tap zooms toward the tapped point, even when scrolling during
    // a pinch is disabled. Release only for a separate, deliberate drag.
    static func draggedAway(metres: Double, zoomDelta: Float) -> Bool {
        metres > 2 && abs(zoomDelta) < 0.04
    }

    private var point: Geo?
    private var lastTarget: Geo?
    private var from: Geo?
    private var started = 0.0, duration = 0.0
    private var lastFrame = 0.0
    var moving: Bool { from != nil }
    mutating func reset() { self = FollowMotion() }

    mutating func sample(current: Geo, target: Geo, time: Double, animate: Bool, onRoute: Bool = false) -> Geo {
        let start = point ?? current
        // The vehicle already follows the curve. A second linear pan after
        // a missed display frame would leave the route at a bend.
        let allowance = onRoute ? 95 * min(1, max(0, time - lastFrame)) : 0
        let threshold = lastTarget == nil ? 0.3 : max(9, allowance)
        lastFrame = time
        let jump = (lastTarget ?? current).distance(target)
        lastTarget = target
        if !animate { from = nil }
        // Moving the target during recovery must not restart the transition.
        else if jump > threshold && from == nil {
            from = start
            started = time
            duration = min(1.4, max(0.38, 0.32 + start.distance(target) * 0.004))
        }
        guard let anchor = from, time - started < duration else {
            from = nil
            point = target
            return target
        }
        let t = max(0, (time - started) / duration)
        let next = anchor.mix(target, t * t * (3 - 2 * t))
        point = next
        return next
    }
}

func travelCourse(wasDriving: Bool, speed: Double) -> Bool {
    speed.isFinite && speed >= (wasDriving ? 2 : 3)
}

// Integrate on the display clock. Maps may return the previous frame when
// the compass crosses north. Never feed that older bearing back into a turn.
struct BearingMotion {
    private var last: Double?
    private var frame = 0.0

    mutating func reset() { last = nil }

    mutating func sample(current: Double, goal: Double?, time: Double, animate: Bool) -> Double {
        guard let goal, goal.isFinite else { reset(); return current }
        let dt = time - frame
        let previous = last.flatMap { (0...0.18).contains(dt) && abs(turn(current, $0)) < 32 ? $0 : nil }
        let start = previous ?? current
        let step = previous == nil ? 0.016 : min(0.042, max(0, dt))
        let delta = turn(start, goal)
        let amount = abs(delta)
        let tau = amount < 2 ? 0.095 : amount < 15 ? 0.070 : 0.058
        let limit = 520 * step
        let adjust = min(limit, max(-limit, delta * (1 - exp(-step / tau))))
        let value = animate ? (amount <= 0.12 ? start : start + adjust) : goal
        last = value
        frame = time
        return value
    }
}

// Coordinates used for display stay separate from the fix used for guidance.
// A short forecast ends even if Core Location stops delivering samples.
struct RiderMotion {
    private var fix: Reading?
    private var start: Geo?
    private var end: Geo?
    private var epoch = 0.0, duration = 0.0, horizon = 0.0

    mutating func update(_ next: Reading?, now: Double, clock: Double, animate: Bool) {
        guard let next else { self = RiderMotion(); return }
        if fix?.time == next.time && fix?.point == next.point && animate { return }
        let current = sample(clock), period = next.time - (fix?.time ?? next.time - 1)
        fix = next
        start = next.point
        end = next.point
        epoch = clock
        duration = 0
        horizon = 0
        let age = now - next.time
        guard animate, next.accuracy <= 35, (-0.1...1.5).contains(age) else { return }
        if let current, (0.05...4).contains(period), current.distance(next.point) < min(110, 30 + 58 * period) {
            start = current
            duration = max(0.18, min(0.78, period * 0.65))
        }
        guard next.accuracy <= 25, (1.15...55).contains(next.speed),
              (0...360).contains(next.bearing) else { return }
        horizon = max(0, min(1.25 - max(0, age), 16 / next.speed))
        let d = next.speed * horizon, angle = next.bearing * radians
        end = Geo(next.point.lon + sin(angle) * d / (111195 * cos(next.point.lat * radians)),
                  next.point.lat + cos(angle) * d / 111195)
    }
    func sample(_ clock: Double) -> Geo? {
        guard let start, let fix, let end else { return nil }
        let dt = max(0, clock - epoch)
        let base = start.mix(fix.point, duration > 0 ? min(1, dt / duration) : 1)
        let advance = horizon > 0 ? min(1, dt / horizon) : 0
        return Geo(base.lon + (end.lon - fix.point.lon) * advance, base.lat + (end.lat - fix.point.lat) * advance)
    }
    func moving(_ clock: Double) -> Bool { clock < epoch + max(duration, horizon) }
}

// Use the on-screen extent of each carriage and badge instead of offsetting
// the coordinates of two services which happen to be at the same stop.
struct VehicleFootprint {
    private let center: CGPoint
    private let end: CGPoint
    private(set) var label: CGRect = .null
    private(set) var anchorX: CGFloat = 0.5
    let body: CGRect

    init(center: CGPoint, badge: CGSize, lift: Double, length: Double, width: Double, angle: Double,
         tilt: Double = 0, viewport: CGRect = .null, tools: CGRect = .null) {
        self.center = center
        let s = sin(angle * radians), c = cos(angle * radians)
        end = CGPoint(x: length * s / 2, y: -length * c * cos(tilt) / 2)
        let w = abs(end.x) * 2 + width * abs(c), h = abs(end.y) * 2 + width * abs(s)
        body = length > 0 ? CGRect(x: center.x - w / 2, y: center.y - h / 2, width: w, height: h) : .null
        placeLabel(badge, lift: lift, viewport: viewport, tools: tools)
    }

    /// The badge may slide within its width. Its vehicle and tap target
    /// stay on the projected coordinate, even under a horizontal toolbar.
    mutating func placeLabel(_ badge: CGSize, lift: Double, viewport: CGRect, tools: CGRect) {
        let y = center.y - lift * badge.height
        var left = viewport.minX + 4, right = viewport.maxX - 4
        if !tools.isNull, y < tools.maxY, y + badge.height > tools.minY {
            if tools.midX >= viewport.midX { right = min(right, tools.minX) }
            else { left = max(left, tools.maxX) }
        }
        let natural = center.x - badge.width / 2
        anchorX = 0.5
        if badge.width > 0, right - left >= badge.width, viewport.contains(center) {
            let start = min(right - badge.width, max(left, natural))
            anchorX = max(0, min(1, (center.x - start) / badge.width))
        }
        label = CGRect(x: center.x - anchorX * badge.width, y: y, width: badge.width,
                       height: badge.height).insetBy(dx: -3, dy: -3)
    }

    func labelFits(in viewport: CGRect, tools: CGRect, attribution: CGRect) -> Bool {
        let visible = label.insetBy(dx: 3, dy: 3)
        return viewport.contains(visible) && !visible.intersects(tools) && !visible.intersects(attribution)
    }

    /// Distance to the projected centre line, including both ends of a train.
    /// A large rectangle around a diagonal train would absorb taps on nearby streets.
    func distanceToBody(from point: CGPoint) -> CGFloat {
        guard !body.isNull else { return .infinity }
        let x = point.x - center.x, y = point.y - center.y
        let span = end.x * end.x + end.y * end.y
        let t = span > 0 ? min(1, max(-1, (x * end.x + y * end.y) / span)) : 0
        return hypot(x - t * end.x, y - t * end.y)
    }

    func overlaps(_ other: VehicleFootprint) -> Bool {
        label.intersects(other.label) || body.intersects(other.body) ||
            label.intersects(other.body) || body.intersects(other.label)
    }
}

// Resolve the local perspective from the current SDK projection. Camera
// zoom is a target property during a gesture and can be a frame ahead.
struct GroundLens {
    let center: CGPoint
    let scale, bearing, angle, focal: Double

    init?(center: CGPoint, size: CGSize, ray: (CGPoint) -> Geo) {
        let d = min(90, center.x * 0.5, (size.width - center.x) * 0.5,
                    center.y * 0.5, (size.height - center.y) * 0.5)
        guard d >= 8 else { return nil }
        let zero = ray(center)
        let right = ray(CGPoint(x: center.x + d, y: center.y))
        let north = asinh(tan(zero.lat * radians))
        let rx = (right.lon - zero.lon) * radians
        let ry = north - asinh(tan(right.lat * radians))
        let a = atan2(ry, rx)
        let unit = d / hypot(rx, ry)
        func ratio(_ delta: Double) -> Double {
            let p = ray(CGPoint(x: center.x, y: center.y + delta))
            let dy = (north - asinh(tan(p.lat * radians))) * cos(a)
            let dx = (p.lon - zero.lon) * radians * sin(a)
            return delta / ((dy - dx) * unit)
        }
        let top = ratio(-d), bottom = ratio(d)
        let c = (top + bottom) * 0.5
        guard (1000...1e10).contains(unit), (0.2...1.02).contains(c), top > 0, bottom > 0 else { return nil }
        self.center = center
        scale = unit
        bearing = a / radians
        let tilt = c >= 0.99997 ? 0 : acos(c)
        angle = tilt
        let f = 2 * d * sin(tilt) / (bottom - top)
        focal = (size.height * 0.25...size.height * 12).contains(f) ? f : size.height * 1.5
    }

    func pointsPerMetre(latitude: Double, y: Double) -> Double {
        let factor = 1 + (y - center.y) * tan(angle) / focal
        return max(0, factor * scale / (6371008.8 * cos(latitude * radians)))
    }
}
