package com.nxtaigen.mytec

import kotlin.math.*

enum class Source(private val text: () -> String, val estimated: Boolean = false) {
    PHONE({ tr("Position du téléphone") }), TEC({ tr("Véhicule localisé par le TEC") }), USER({ tr("Station indiquée") }),
    SENSOR({ tr("Estimation avec les capteurs") }, true), CLOCK({ tr("Estimation horaire") }, true),
    PEERS({ tr("Estimation partagée") }, true),
    WAIT({ tr("En attente de localisation") }), STALE({ tr("Dernière position connue") }, true);

    val label: String get() = text()
}

data class Tracking(
    val offset: Double, val source: Source, val stop: Int?, val previous: Int, val next: Int,
    val eta: Long, val nextTime: Long, val tunnel: Boolean, val away: Boolean,
    val anchor: Double, val measuredAt: Long, val offRoute: Boolean, val pace: RideSpeed? = null
)

class RideTracker(val ride: Ride, started: Long) {
    private var anchor = ride.first.offset
    private var anchorTime = started
    private var anchorSource = Source.USER
    private var lastStop: Int? = ride.from
    private var manualUntil = 0L
    private var lastSettled = 0L
    private var farSince = 0L
    private var lastMeasurement = 0L
    private var pace: RideSpeed? = null
    private var trainValidUntil = 0L
    private val stops = ride.stops

    fun correct(index: Int, at: Long) {
        require(index in ride.from..ride.to)
        anchor = stops[index].offset
        lastStop = index
        anchorSource = Source.USER
        anchorTime = at
        manualUntil = at + 15
        lastMeasurement = at
        farSince = 0
    }

    private fun schedule(timing: Timing, i: Int): Long {
        val t = timing.arrive(i)
        if (i <= ride.from || i >= ride.to || timing.depart(i - 1) != t) return t
        return t + ((timing.arrive(i + 1) - t) / 2).coerceIn(0L, 30L)
    }

    private fun timeAt(d: Double, served: List<Int>, timing: Timing): Long {
        val next = served.firstOrNull { stops[it].offset >= d } ?: return schedule(timing, served.last())
        val prev = served.lastOrNull { it < next } ?: return timing.depart(next)
        val fraction = (d - stops[prev].offset) / max(1.0, stops[next].offset - stops[prev].offset)
        val start = timing.depart(prev)
        return start + ((schedule(timing, next) - start) * fraction.coerceIn(0.0, 1.0)).roundToLong()
    }

    private fun positionAt(time: Long, served: List<Int>, timing: Timing): Pair<Double, Int?> {
        var prev = served.first()
        if (time <= timing.depart(prev) + 4) return stops[prev].offset to prev
        for (next in served.drop(1)) {
            val start = max(timing.depart(prev), schedule(timing, prev)) + 4
            val end = schedule(timing, next)
            if (time < end) {
                val k = ((time - start).toDouble() / max(1L, end - start)).coerceIn(0.0, 1.0)
                return (stops[prev].offset + k * (stops[next].offset - stops[prev].offset)) to null
            }
            if (time <= max(timing.depart(next), end + 7)) return stops[next].offset to next
            prev = next
        }
        return stops[prev].offset to prev
    }

    fun read(at: Long, fix: Fix?, motion: Movement, train: TrainPoint?, timing: Timing): Tracking {
        val served = timing.served().ifEmpty { (ride.from..ride.to).toList() }
        val fresh = fix?.takeIf { it.usable(at) && it.accuracy <= 55 && at - it.time <= 12 }
        val hit = fresh?.let { ride.pattern.path.project(it.point) }
        val phone = hit?.takeIf {
            it.distance < (fresh.accuracy + 22).coerceIn(38.0, 70.0) &&
                it.offset in (ride.first.offset - 100)..(ride.last.offset + 140)
        }
        val atTunnel = ride.pattern.tunnels.any { anchor in it }
        val usableTrain = train?.takeIf {
            it.offset in (ride.first.offset - 70)..(ride.last.offset + 130) &&
                at - it.time in -8..35 && at <= it.validUntil && (phone == null || abs(phone.offset - it.offset) < 280)
        }
        val preferTrain = usableTrain != null && (phone == null || (atTunnel && fresh.accuracy > 28) ||
            usableTrain.time > fresh.time + 5)
        val source = if (preferTrain) Source.TEC else if (phone != null) Source.PHONE else null
        val timestamp = if (preferTrain) usableTrain!!.time else fresh?.time ?: 0L
        val distance = if (preferTrain) usableTrain!!.offset else phone?.offset
        val age = max(0L, timestamp - anchorTime)
        val far = fresh != null && fresh.accuracy < 35 && hit != null && hit.distance > 125
        if (!far) farSince = 0 else if (farSince == 0L) farSince = at
        val away = farSince != 0L && at - farSince >= 15
        val maxAdvance = if (ride.trip.operator == "sncb") 85 else 32
        if (!away && at >= manualUntil && source != null && timestamp > lastMeasurement && distance != null &&
            distance >= anchor - 95 && (lastMeasurement == 0L || distance <= anchor + 145 + maxAdvance * age)) {
            val nearest = served.minBy { abs(stops[it].offset - distance) }
            val gap = abs(stops[nearest].offset - distance)
            val platform = if (preferTrain) usableTrain!!.stoppedAt else null
            val stopped = when {
                platform in served -> platform
                preferTrain && usableTrain?.rolling == true -> null
                gap < 28 && (preferTrain || (fresh?.speed ?: 0.0) < 3.2 || gap < 12) -> nearest
                else -> null
            }
            pace = if (preferTrain || stopped != null || fresh == null || motion.stepping(at) ||
                fresh.accuracy > 28 || fresh.measuredAtMs == null || fresh.speed == null ||
                fresh.speed !in 0.9..maxAdvance.toDouble()) null else {
                val path = ride.pattern.path
                val direction = path.at(distance - 6).bearing(path.at(distance + 6))
                if (fresh.course != null && abs(turnDelta(direction, fresh.course)) > 65) null
                else RideSpeed(fresh.measuredAtMs, fresh.speed)
            }
            lastStop = stopped
            if (preferTrain) trainValidUntil = usableTrain!!.validUntil
            anchor = if (stopped != null) stops[stopped].offset else distance.coerceIn(ride.first.offset, ride.last.offset)
            anchorTime = minOf(timestamp, at)
            lastMeasurement = timestamp
            anchorSource = source
        }
        var reference = timeAt(anchor, served, timing)
        // Do not advance the timetable just because the rider confirmed boarding early.
        if (anchor == ride.first.offset) reference = minOf(reference, anchorTime)
        var drift = anchorTime - reference
        var position = anchor
        var current = lastStop
        var quality = anchorSource
        val reliableFor = when (anchorSource) {
            Source.TEC -> minOf(35L, trainValidUntil - anchorTime)
            Source.PHONE -> 12L
            Source.USER -> 15L
            else -> 8L
        }
        if (away) {
            quality = Source.STALE
            current = null
        } else if (at - anchorTime > reliableFor || (anchorSource == Source.USER && manualUntil == 0L)) {
            val forecast = positionAt(at - drift, served, timing)
            position = max(anchor, forecast.first)
            current = forecast.second?.takeIf { stops[it].offset >= anchor - 25 }
            quality = if (anchorSource == Source.SENSOR && at - anchorTime < 70) Source.SENSOR else Source.CLOCK
            if (motion.settled > lastSettled && at - motion.settled in 0..6 && !motion.stepping(at)) {
                lastSettled = motion.settled
                val likely = served.minBy { abs(schedule(timing, it) + drift - at) }
                if (abs(schedule(timing, likely) + drift - at) <= 23 &&
                    stops[likely].offset > anchor + 40 && abs(stops[likely].offset - position) < 240) {
                    anchorSource = Source.SENSOR
                    quality = Source.SENSOR
                    anchor = stops[likely].offset
                    anchorTime = motion.settled
                    position = anchor
                    lastStop = likely
                    current = likely
                    drift = anchorTime - schedule(timing, likely)
                }
            }
        }
        if (current !in served) current = null
        val previous = current ?: served.lastOrNull { stops[it].offset <= position } ?: served.first()
        val next = served.firstOrNull { it > previous } ?: served.last()
        val eta = timing.arrive(ride.to) + drift
        return Tracking(position, quality, current, previous, next, eta, schedule(timing, next) + drift,
            ride.pattern.tunnels.any { position in it }, away, anchor, anchorTime, far, pace.takeIf { quality == Source.PHONE && !far && !motion.stepping(at) })
    }
}
