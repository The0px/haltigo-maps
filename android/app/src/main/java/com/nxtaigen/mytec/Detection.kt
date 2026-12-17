package com.nxtaigen.mytec

import kotlin.math.*

data class Fix(val point: Point, val accuracy: Double, val speed: Double?, val time: Long, val course: Double? = null, val measuredAtMs: Long? = null) {
    fun usable(at: Long) = accuracy in 0.1..60.0 && at - time in -2L..18L
}

enum class Activity { UNKNOWN, WALKING, STILL, VEHICLE }

data class Movement(
    val activity: Activity = Activity.UNKNOWN,
    val detectedAt: Long = 0,
    val lastStep: Long = 0,
    val vibration: Long = 0,
    val settled: Long = 0
) {
    fun stepping(at: Long) = (lastStep > 0 && at - lastStep in 0..5) ||
        (activity == Activity.WALKING && at - detectedAt in 0..12)
    fun inVehicle(at: Long) = activity == Activity.VEHICLE && at - detectedAt in 0..25 && !stepping(at)
}

// Use windows of motion, never double-integrate a phone's acceleration into a location.
class MotionFilter {
    private var start = 0L
    private var energy = 0.0
    private var count = 0
    private var quiet = 0
    private var moving = 0

    fun sample(ms: Long, acceleration: Double, current: Movement, at: Long): Movement {
        if (start == 0L || ms - start > 3500 || ms < start) {
            start = ms
            energy = 0.0
            count = 0
            quiet = 0
            moving = 0
        }
        energy += (acceleration - 9.81).pow(2).coerceAtMost(12.0)
        count++
        if (ms - start < 1000) return current
        val rms = sqrt(energy / count)
        val valid = count >= 5
        count = 0
        energy = 0.0
        start = ms
        moving = if (valid && rms in 0.18..1.35 && !current.stepping(at)) moving + 1 else 0
        quiet = if (valid && rms < 0.13) quiet + 1 else 0
        return when {
            moving >= 3 -> current.copy(vibration = at)
            quiet == 3 && current.vibration > 0 && at - current.vibration in 2..12 -> current.copy(settled = at)
            else -> current
        }
    }
}

data class TrainPoint(val offset: Double, val time: Long, val stoppedAt: Int?,
    val validUntil: Long = time + 35, val rolling: Boolean = false)

fun Ride.locate(vehicle: Vehicle): TrainPoint? {
    var hit = pattern.path.projectVehicle(vehicle.point, stops, vehicle.segmentEnd?.takeIf {
        !vehicle.stopped && vehicle.platform != null && stops.getOrNull(it)?.platform == vehicle.platform
    })
    // A validated pair of reports can tell the two passes on a return
    // loop apart. Recheck that the offset still belongs to this shape.
    val d = vehicle.alignedOffset
    val end = vehicle.segmentEnd
    if (end != null && end in 1..stops.lastIndex && d != null &&
        d in stops[end - 1].offset..stops[end].offset) {
        val gap = vehicle.point.distance(pattern.path.at(d))
        if (gap <= hit.distance + 10) hit = Projection(d, gap)
    }
    if (hit.distance > 85) return null
    val platform = stops.indexOfFirst { it.platform == vehicle.platform }
    if (vehicle.stopped && platform >= 0 && abs(stops[platform].offset - hit.offset) > 160) return null
    val stop = platform.takeIf { vehicle.stopped && it >= 0 }
    return TrainPoint(if (stop == null) hit.offset else stops[stop].offset, vehicle.time, stop,
        vehicle.validUntil, vehicle.rolling)
}

class Boarding(private val ride: Ride) {
    var atStation = false
        private set
    private var lastHere = 0L
    private var sampleTime = 0L
    private var nearTime = 0L
    private var nearOffset = 0.0
    private var fast = 0
    private var firstMoving = 0L
    private var previousTrain: TrainPoint? = null

    fun arrived(at: Long) {
        atStation = true
        lastHere = at
        nearTime = at
        nearOffset = 0.0
    }

    fun observe(at: Long, fix: Fix?, movement: Movement, train: TrainPoint?, timing: Timing): Boolean {
        val inWindow = at - timing.depart(ride.from) in -150L..600L && !timing.disrupted
        val previous = previousTrain
        if (train != null && train.time > (previous?.time ?: 0)) previousTrain = train
        val origin = ride.first.offset
        val fresh = fix?.takeIf { it.usable(at) }
        if (fresh != null && fresh.time > sampleTime) {
            sampleTime = fresh.time
            val point = fresh.point
            val distance = minOf(ride.first.station.distance(point), ride.first.point.distance(point))
            val tolerance = (fresh.accuracy * 0.9 + 12).coerceIn(24.0, 48.0)
            if (distance <= tolerance) {
                atStation = true
                lastHere = fresh.time
            }
            val hit = ride.pattern.path.project(point, origin - 130, minOf(ride.last.offset, origin + 2300))
            val offset = hit.offset - origin
            val elapsed = fresh.time - nearTime
            val along = offset - nearOffset
            val plausible = hit.distance <= (fresh.accuracy + 12).coerceIn(26.0, 54.0) && offset >= -30
            val speed = fresh.speed ?: (along / max(1L, elapsed))
            val top = if (ride.trip.operator == "sncb") 85.0 else 35.0
            val advances = elapsed in 1..24 && along >= 3.2 * elapsed && along < top * elapsed + 35
            if (inWindow && plausible && advances && speed in 3.8..top &&
                !movement.stepping(at) && (at - lastHere in 0..360 || movement.inVehicle(at))) {
                if (fast == 0) firstMoving = fresh.time
                fast++
            } else fast = 0
            nearTime = fresh.time
            nearOffset = offset
            if (fast >= 2 && fresh.time - firstMoving >= 2 && offset > max(65.0, fresh.accuracy * 1.8)) return true
            if (distance > 135 && (!plausible || movement.stepping(at)) && speed < 3.5) {
                atStation = false
                lastHere = 0
            }
        }
        // In a tunnel pair independent evidence from the rider and the actual departing vehicle.
        if (!inWindow || !atStation || at - lastHere !in 0L..300L || train == null || !movement.inVehicle(at)) return false
        val delta = train.offset - origin
        val moving = previous != null && train.time - previous.time in 2L..60L && train.offset - previous.offset >= 30
        val contradicts = fresh != null && at - fresh.time < 8 &&
            (ride.first.station.distance(fresh.point) < 40 || (fresh.speed ?: 5.0) < 2)
        return !contradicts && train.stoppedAt == null && delta in 50.0..1400.0 &&
            (moving || (movement.vibration > 0 && at - movement.vibration in 0L..8L))
    }
}
