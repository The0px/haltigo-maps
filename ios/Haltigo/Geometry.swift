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
    func heading(_ delta: Double = 0, span: Double = 4) -> Double? {
        guard let track, track.length > 0.2 else { return nil }
        let low = turns?.last(where: { $0 + 0.2 < offset }) ?? 0
        let high = turns?.first(where: { $0 + 0.2 >= offset }) ?? track.length
        let s = max(low, min(high, offset + delta))
        let a = max(low, s - span), b = min(high, s + span)
        return track.point(a).heading(track.point(b))
    }
}

struct VehicleTrack {
    let item: Vehicle
    let course: Course?
    let family: String?
    init(_ item: Vehicle, family: String? = nil) {
        self.item = item
        self.family = family ?? item.family
        if let trace = item.trace { course = trace.course(at: item.coord) }
        else if let samples = item.samples { course = Course([item.coord] + samples) }
        else { course = nil }
    }
    func position(_ now: Double) -> VehiclePosition? {
        let age = now - Double(item.time)
        if let end = item.until, now > Double(end) { return nil }
        if item.source == "gps" || item.source == "network" {
            if age < -15 || age >= (item.source == "gps" ? 36 : 90) { return nil }
        } else if age > 45 { return nil }
        guard let course else { return VehiclePosition(coord: item.coord, track: nil, offset: 0) }
        let s: Double
        if let trace = item.trace {
            s = trace.offset(max(0, age))
            if age <= 0 || (trace.coast == nil && trace.motion.count <= 2) {
                let onTrack = course.point(s)
                let close = item.coord.distance(onTrack) <= (item.line.mode == .bus ? 17 : 32)
                return VehiclePosition(coord: close ? onTrack : item.coord, track: course, offset: s, turns: item.turns)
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
