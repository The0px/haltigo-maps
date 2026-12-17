import Foundation

// Keep just the speed and timestamp accepted by guidance. Use full speed
// between fixes and ease to rest if another one never arrives.
struct RideSpeed {
    let at, metresPerSecond: Double
    func travel(_ now: Double) -> Double {
        let age = min(5, max(0, now - at))
        let brake = max(0, age - 2)
        return metresPerSecond * (age - brake * brake / 6)
    }
}

struct RideAcceleration {
    private var last = -Double.infinity, ready = Double.infinity
    private var east = 0.0, north = 0.0

    mutating func sample(clock: Double, x: Double, y: Double, up: Double, rotation: Double) {
        guard clock > last else { return }
        let dt = clock - last
        last = clock
        guard x * x + y * y <= 2.8 * 2.8, abs(up) <= 1.6, abs(rotation) <= 0.55 else {
            east = 0
            north = 0
            ready = clock + 0.75
            return
        }
        if dt > 0.28 {
            east = 0
            north = 0
            ready = clock + 0.3
        }
        let gain = 1 - exp(-min(0.08, dt) / 0.18)
        east += gain * (x - east)
        north += gain * (y - north)
    }

    func along(_ clock: Double, bearing: Double) -> Double? {
        guard clock >= ready, (-0.02...0.24).contains(clock - last), bearing.isFinite else { return nil }
        let angle = bearing * .pi / 180
        let sine = sin(angle), cosine = cos(angle)
        let forward = east * sine + north * cosine
        guard abs(east * cosine - north * sine) <= max(0.45, abs(forward)) else { return nil }
        return abs(forward) < 0.14 ? 0 : min(1.6, max(-1.6, forward))
    }
}

// One timeline per leg. Only a new reference can start a correction.
// Clock, operator and measured phone speeds keep advancing between fixes.
struct RidePace {
    private var lastTime = Double.nan, lastReport = Double.nan
    private var lastSource: GuidanceSource?
    private var lastValue = 0.0, lastTarget = 0.0, lastSpeed = 0.0
    private var shown = 0.0, joined = 0.0
    private var shift: RouteCorrection?
    private var rolling = false
    private var boost = 0.0, lead = 0.0

    func moving(_ clock: Double) -> Bool {
        rolling || shift.map { clock < $0.start + $0.duration } == true
    }

    mutating func position(_ value: Double, clock: Double, source: GuidanceSource, report: Double,
                           dynamic: Bool, stopped: Bool, acceleration: Double?,
                           floor: Double, ceiling: Double, rate: Double) -> Double {
        let dt = clock - lastTime
        let elapsed = clock - joined
        let fresh = !(0...3).contains(dt)
        let changed = source != lastSource || report != lastReport
        let delta = value - lastValue
        let interrupted = !dynamic || abs(delta) > 0.35 + dt * (rate * 1.7)
        let newTarget = changed || interrupted && abs(delta) > 0.0001
        let previous = shown
        // Short, leaky velocity adjustment only. Inertial drift cannot
        // create a position, confirm an arrival or enter a peer report.
        if !fresh, !stopped, dynamic, !changed, !interrupted, delta > 0 || dt == 0,
           let acceleration, acceleration.isFinite {
            boost = min(2, max(-2, boost * exp(-dt / 1.35) + acceleration * min(dt, 0.12)))
            lead = min(3, max(-3, lead * exp(-dt / 2) + boost * dt))
        } else {
            boost = 0
            lead = fresh || stopped || newTarget ? 0 : lead * exp(-dt / 0.55)
        }
        let target = min(ceiling, max(floor, value + lead))
        if fresh {
            joined = clock
            shift = nil
            shown = target
        } else if newTarget {
            let predicted = previous + lastSpeed * dt
            let from: Double
            if dynamic && dt <= 1.5 && abs(predicted - target) < 0.15 { from = target }
            else if dt <= 0.12 && previous < ceiling { from = min(ceiling, predicted) }
            else { from = previous }
            let gap = target - from
            let duration: Double
            if abs(gap) > 16 { duration = correctionSeconds(gap, rate: rate) }
            else if stopped { duration = 0.32 }
            else if dynamic { duration = source == .device ? 0.78 : 0.95 }
            else { duration = min(0.95, max(0.2, elapsed)) }
            joined = clock
            shift = abs(gap) < 0.15 ? nil : RouteCorrection(from: from, target: target, start: clock,
                                                             duration: duration, speed: lastSpeed)
            shown = shift == nil ? target : from
        } else {
            if let shift, clock >= shift.start + shift.duration { self.shift = nil }
            shown = shift?.offset(target, at: clock) ?? target
        }
        if fresh { lastSpeed = 0 }
        else if dt > 0 && !newTarget { lastSpeed = min(rate * 1.5, max(0, (shown - previous) / dt)) }
        rolling = dynamic && !stopped && (fresh || newTarget || abs(target - lastTarget) > 0.00001 || dt == 0 && rolling)
        lastSource = source
        lastReport = report
        lastTime = clock
        lastValue = value
        lastTarget = target
        return shown
    }
}
