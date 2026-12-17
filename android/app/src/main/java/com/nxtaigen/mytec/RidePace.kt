package com.nxtaigen.mytec

import kotlin.math.*

// Only the speed and monotonic sample time of an accepted, on-route fix.
// Never extrapolate past the next served stop or keep coasting in an outage.
data class RideSpeed(val at: Long, val metresPerSecond: Double) {
    fun travel(ms: Long): Double {
        val age = ((ms - at) / 1000.0).coerceIn(0.0, 5.0)
        val brake = max(0.0, age - 2)
        return metresPerSecond * (age - brake * brake / 6)
    }
}

// Horizontal acceleration in map axes, after gravity removal. Only sustained,
// aligned motion is useful. A handled phone needs a new quiet window.
internal class RideAcceleration {
    private var last = Double.NEGATIVE_INFINITY
    private var ready = Double.POSITIVE_INFINITY
    private var east = 0.0
    private var north = 0.0

    fun reset() {
        last = Double.NEGATIVE_INFINITY
        ready = Double.POSITIVE_INFINITY
        east = 0.0
        north = 0.0
    }

    fun sample(clock: Double, x: Double, y: Double, up: Double, rotation: Double) {
        if (clock <= last) return
        val dt = clock - last
        last = clock
        if (
            !x.isFinite() ||
                !y.isFinite() ||
                x * x + y * y > 2.8 * 2.8 ||
                abs(up) !in 0.0..1.6 ||
                abs(rotation) !in 0.0..0.55
        ) {
            east = 0.0
            north = 0.0
            ready = clock + 0.75
            return
        }
        if (dt > 0.28) {
            east = 0.0
            north = 0.0
            ready = clock + 0.3
        }
        val gain = 1 - exp(-min(0.08, dt) / 0.18)
        east += gain * (x - east)
        north += gain * (y - north)
    }

    fun along(clock: Double, bearing: Double): Double? {
        if (clock < ready || clock - last !in -0.02..0.24 || !bearing.isFinite()) return null
        val angle = Math.toRadians(bearing)
        val sine = sin(angle)
        val cosine = cos(angle)
        val forward = east * sine + north * cosine
        if (abs(east * cosine - north * sine) > max(0.45, abs(forward))) return null
        return if (abs(forward) < 0.14) 0.0 else forward.coerceIn(-1.6, 1.6)
    }
}

// The display has its own clock. Moving targets (phone speed, operator
// trace, tunnel timetable) are sampled each frame, never retargeted each frame.
internal class RidePace {
    private var lastTime = Double.NaN
    private var lastReport = Double.NaN
    private var lastSource: Source? = null
    private var lastValue = 0.0
    private var lastTarget = 0.0
    private var lastSpeed = 0.0
    private var shown = 0.0
    private var joined = 0.0
    private var shift: RouteCorrection? = null
    private var rolling = false
    private var boost = 0.0
    private var lead = 0.0

    fun moving(clock: Double) = rolling || shift?.let { clock < it.start + it.duration } == true

    fun position(
        value: Double,
        clock: Double,
        source: Source,
        report: Double,
        dynamic: Boolean,
        stopped: Boolean,
        acceleration: Double?,
        floor: Double,
        ceiling: Double,
        rate: Double,
    ): Double {
        val dt = clock - lastTime
        val elapsed = clock - joined
        val fresh = dt !in 0.0..3.0
        val changed = source != lastSource || report != lastReport
        val delta = value - lastValue
        val interrupted = !dynamic || abs(delta) > 0.35 + dt * (rate * 1.7)
        val newTarget = changed || interrupted && abs(delta) > 0.0001
        val previous = shown
        val canAssist =
            !fresh &&
                !stopped &&
                dynamic &&
                !changed &&
                !interrupted &&
                (delta > 0 || dt == 0.0) &&
                acceleration != null &&
                acceleration.isFinite()
        // A leaky, bounded speed adjustment, never dead reckoning. Neither
        // samples nor estimates leave this view or change the arrival clock.
        if (canAssist) {
            boost = (boost * exp(-dt / 1.35) + acceleration!! * min(dt, 0.12)).coerceIn(-2.0, 2.0)
            lead = (lead * exp(-dt / 2.0) + boost * dt).coerceIn(-3.0, 3.0)
        } else {
            boost = 0.0
            lead = if (fresh || stopped || newTarget) 0.0 else lead * exp(-dt / 0.55)
        }
        val target = (value + lead).coerceIn(floor, ceiling)
        if (fresh || source == Source.USER) {
            joined = clock
            shift = null
            shown = target
        } else if (newTarget) {
            val predicted = previous + lastSpeed * dt
            val from =
                when {
                    dynamic && dt <= 1.5 && abs(predicted - target) < 0.15 -> target
                    dt in 0.0..0.12 && previous < ceiling -> min(ceiling, predicted)
                    else -> previous
                }
            val gap = target - from
            val duration =
                when {
                    abs(gap) > 16 -> correctionSeconds(gap, rate)
                    stopped -> 0.32
                    dynamic -> if (source == Source.PHONE) 0.78 else 0.95
                    source == Source.CLOCK -> elapsed.coerceIn(0.2, 2.5)
                    else -> elapsed.coerceIn(0.2, 0.95)
                }
            joined = clock
            shift =
                if (abs(gap) < 0.15) null
                else RouteCorrection(from, target, clock, duration, lastSpeed)
            shown = if (shift == null) target else from
        } else {
            val active = shift
            if (active != null && clock >= active.start + active.duration) shift = null
            shown = shift?.offset(target, clock) ?: target
        }
        if (fresh) lastSpeed = 0.0
        else if (dt > 0 && !newTarget)
            lastSpeed = ((shown - previous) / dt).coerceIn(0.0, rate * 1.5)
        rolling =
            dynamic &&
                !stopped &&
                (fresh || newTarget || abs(target - lastTarget) > 0.00001 || dt == 0.0 && rolling)
        lastSource = source
        lastReport = report
        lastTime = clock
        lastValue = value
        lastTarget = target
        return shown
    }
}
