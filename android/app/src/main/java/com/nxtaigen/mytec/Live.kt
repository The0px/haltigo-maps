package com.nxtaigen.mytec

import org.json.JSONObject
import java.time.LocalDate

data class Vehicle(
    val point: Point, val time: Long, val platform: String?, val stopped: Boolean,
    val segmentEnd: Int? = null, val alignedOffset: Double? = null,
    val rolling: Boolean = false, val unchangedSince: Long? = null
) {
    val validUntil: Long get() = minOf(time, unchangedSince ?: time) + 35
    fun fresh(at: Long): Boolean = at - time in -8L..35L && at <= validUntil
}

class Timing(
    val ride: Ride, val cancelled: Boolean = false, val skipped: Set<Int> = emptySet(),
    private val arrivals: LongArray? = null, private val departures: LongArray? = null
) {
    fun arrive(i: Int) = arrivals?.get(i) ?: ride.arrival(i)
    fun depart(i: Int) = departures?.get(i) ?: ride.departure(i)
    fun served() = (ride.from..ride.to).filter { it !in skipped }
    val disrupted get() = cancelled || ride.from in skipped || ride.to in skipped
}

class Live(data: JSONObject? = null, private val transit: TransitReading? = null) {
    private val vehicles = data?.optJSONObject("vehicles")
    private val updates = data?.optJSONObject("updates")
    private val alerts = data?.optJSONObject("alerts")
    private fun JSONObject?.items() = this?.optJSONArray("items")?.objects().orEmpty()
    private fun JSONObject?.fresh(at: Long, seconds: Long) =
        this != null && at - optLong("timestamp") in -60L..seconds

    private fun JSONObject.matches(date: LocalDate, at: Long): Boolean {
        val raw = optString("date")
        return if (raw.isBlank()) day(at) == date else raw.replace("-", "") == date.toString().replace("-", "")
    }

    private val positions = vehicles.items().groupBy { it.optString("trip") }
    private val changes = updates.items().groupBy { it.optString("trip") }
    private val notices = alerts.items()
    private val cancellations = notices.filter { it.optBoolean("cancelled") }
        .flatMap { alert -> alert.optJSONArray("trips")?.objects().orEmpty().map { it to alert } }
        .groupBy { (ref, _) -> ref.optString("id") }

    private fun JSONObject.applies(ride: Ride) =
        optJSONArray("periods")?.objects().orEmpty().let { periods ->
            periods.isEmpty() || periods.any {
                it.optLong("start", 0) <= ride.arrive && it.optLong("end", Long.MAX_VALUE) >= ride.depart
            }
        }

    fun notice(ride: Ride, at: Long): String? {
        if (transit != null) return transit.notice?.takeIf {
            ride.key == transit.timing.ride.key && at - transit.noticeTime in -45L..1800L
        }
        if (!alerts.fresh(at, 1800)) return null
        return notices.firstOrNull { a ->
            a.applies(ride) && (ride.line in a.optJSONArray("lines")?.strings().orEmpty() ||
                a.optJSONArray("trips")?.objects().orEmpty().any { it.optString("id") == ride.trip.id && it.matches(ride.date, at) } ||
                a.optJSONArray("stations")?.strings().orEmpty().any { station ->
                    (ride.from..ride.to).any { ride.stops[it].station.id == station }
                })
        }?.let { alert ->
            val translated = alert.optJSONObject("translations")?.optJSONObject(AppLanguages.phrases.language)
                ?.optString("title")?.takeIf { it.isNotBlank() }
            (translated ?: alert.optString("title")).take(180)
        }
    }

    fun vehicle(ride: Ride, at: Long): Vehicle? {
        if (transit != null) return transit.vehicle?.takeIf {
            ride.key == transit.timing.ride.key && it.fresh(at)
        }
        if (!vehicles.fresh(at, 90)) return null
        val row = positions[ride.trip.id].orEmpty().filter {
            it.matches(ride.date, at) && it.optString("line") == ride.line &&
                at - it.optLong("time") in -8L..35L &&
                at - it.optLong("unchangedSince", at) <= 35L
        }.maxByOrNull { it.optLong("time") } ?: return null
        return runCatching {
            Vehicle(row.getJSONArray("coord").point(), row.getLong("time"),
                row.optString("stop").takeIf { it.isNotBlank() }, row.optInt("status", -1) == 1,
                row.optInt("segmentEnd", -1).takeIf { it in 1..ride.stops.lastIndex },
                unchangedSince = row.numberOrNull("unchangedSince"))
        }.getOrNull()
    }

    internal fun displayEstimate(frame: Frame, timing: Timing?, at: Long): RideEstimate? {
        val reading = transit ?: return null
        val ride = frame.ride ?: return null
        val tracking = frame.tracking ?: return null
        if (timing == null || timing.disrupted || reading.timing.ride !== ride ||
            frame.source != Source.CLOCK || tracking.away || tracking.eta != timing.arrive(ride.to)) return null
        val curve = reading.rideClock ?: return null
        val value = curve.offset(ride, at.toDouble()) ?: return null
        // Never allow a clock correction to rewind through a measured position.
        if (value < tracking.anchor - 0.1 || kotlin.math.abs(value - tracking.offset) > 120) return null
        return RideEstimate(value, at, curve)
    }

    fun timing(ride: Ride, at: Long): Timing {
        if (transit != null) return transit.timing.takeIf {
            it.ride.key == ride.key && at - transit.updated in -45L..300L
        } ?: Timing(ride)
        val cancelled = alerts.fresh(at, 1800) && cancellations[ride.trip.id].orEmpty()
            .any { (ref, alert) -> ref.matches(ride.date, at) && alert.applies(ride) }
        val update = if (updates.fresh(at, 600)) changes[ride.trip.id]?.firstOrNull {
            it.matches(ride.date, at)
        } else null
        if (cancelled || update == null || update.optBoolean("cancelled")) {
            return Timing(ride, cancelled || update?.optBoolean("cancelled") == true)
        }
        val rows = update.optJSONArray("stops")?.objects().orEmpty()
        val bySequence = rows.associateBy { it.optInt("seq", -1) }
        val byPlatform = rows.associateBy { it.optString("stop") }
        val skipped = mutableSetOf<Int>()
        val departures = LongArray(ride.stops.size)
        val arrivals = LongArray(ride.stops.size)
        var delay = update.optLong("delay")
        ride.stops.forEachIndexed { index, stop ->
            val row = bySequence[stop.sequence]?.takeIf { it.optString("stop", stop.platform) == stop.platform }
                ?: byPlatform[stop.platform]
            when (row?.optInt("state")) {
                1 -> skipped.add(index)
                2 -> delay = 0
                else -> if (row != null) {
                    delay = row.numberOrNull("departure")?.minus(ride.departure(index))
                        ?: row.numberOrNull("arrival")?.minus(ride.arrival(index))
                        ?: row.numberOrNull("delay") ?: delay
                }
            }
            departures[index] = ride.departure(index) + delay
            arrivals[index] = row?.takeIf { it.optInt("state") != 2 }?.numberOrNull("arrival")
                ?: (ride.arrival(index) + delay)
        }
        return Timing(ride, false, skipped, arrivals, departures)
    }
}
