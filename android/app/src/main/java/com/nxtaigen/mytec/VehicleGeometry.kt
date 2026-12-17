package com.nxtaigen.mytec

import kotlin.math.*
import org.json.JSONObject

internal fun Point.bearing(q: Point): Double =
    Math.toDegrees(
        atan2(
            (q.lon - lon) * cos(Math.toRadians((lat + q.lat) * 0.5)),
            q.lat - lat,
        ),
    )

internal fun turnDelta(a: Double, b: Double): Double = ((b - a) % 360 + 540) % 360 - 180

internal data class MapPose(
    val point: Point,
    val path: Path?,
    val offset: Double,
    val turns: List<Double> = emptyList(),
    val measuredHeading: Double? = null,
) {
    fun heading(delta: Double = 0.0, span: Double = 4.0): Double? {
        val route = path?.takeIf { it.total > 0.2 } ?: return measuredHeading
        // At a terminal keep the incoming track through the dwell. Never let
        // half the consist sample the outgoing direction before the reversal.
        val low = turns.lastOrNull { it + 0.2 < offset } ?: 0.0
        val high = turns.firstOrNull { it + 0.2 >= offset } ?: route.total
        val s = (offset + delta).coerceIn(low, high)
        return route.at(max(low, s - span)).bearing(route.at(min(high, s + span)))
    }
}

internal data class Prediction(val speed: Double, val limit: Double) {
    // Match shared/vehicleMotion.ts. Do not send this visual extrapolation to
    // RideTracker, the alert service or other participants.
    fun travel(age: Double): Double {
        val remaining = min(300.0, limit)
        if (remaining <= 0 || speed < 0.6 || age <= 0) return 0.0
        val t = min(age, 46.0)
        val elapsed = if (t <= 12) t else 12 + (t - 12) * 0.75 * (1 - (t - 12) / 68)
        val projected = elapsed * min(speed, 20.0)
        val braking = minOf(65.0, remaining / 2, speed * 3)
        val cruise = remaining - braking
        if (projected <= cruise) return projected
        val rest = max(0.0, 1 - (projected - cruise) / (2 * braking))
        return remaining - braking * rest * rest
    }
}

// The model belongs to the service, even when the operator has no fix.
// It carries neither a position nor a timestamp and cannot enter Live.
class RideModel
internal constructor(
    internal val service: PublicService,
    internal val family: String,
    internal val schematic: Boolean = false,
    internal val gaps: List<IntRange> = emptyList(),
) {
    internal val key
        get() = service.id

    internal companion object {
        fun read(data: JSONObject): RideModel? {
            val family =
                data.optJSONObject("display")?.optString("family")?.takeIf { it.isNotBlank() }
                    ?: return null
            return runCatching {
                RideModel(
                    PublicService.read(data),
                    family,
                    data.optBoolean("schematic"),
                    data.routeGaps(),
                )
            }
                .getOrNull()
        }
    }
}

// Both timed fleet traces and on-board estimates use seconds and cumulative metres.
private fun DoubleArray.offsetAt(age: Double): Double {
    for (i in 2 until size step 2) {
        if (age > this[i]) continue
        val t = ((age - this[i - 2]) / max(0.0001, this[i] - this[i - 2])).coerceIn(0.0, 1.0)
        return this[i - 1] + (this[i + 1] - this[i - 1]) * t
    }
    return last()
}

// A display-only time profile, separate from observations and the boarding
// and notification clocks. A manual correction takes priority over this curve.
class RideClock private constructor(internal val issued: Long, private val samples: DoubleArray) {
    internal fun offset(ride: Ride, at: Double): Double? {
        val age = at - issued
        if (age !in 0.0..150.0 || age > samples[samples.size - 2]) return null
        val value = samples.offsetAt(age)
        if (value < ride.first.offset - 0.1 || value > ride.last.offset + 0.1) return null
        if (
            age > 45 &&
                ride.pattern.tunnels.none {
                    it.start <= samples[1] && value < it.endInclusive
                }
        )
            return null
        return value.coerceIn(ride.first.offset, ride.last.offset)
    }

    internal companion object {
        fun read(data: JSONObject, ride: Ride): RideClock? {
            if (ride.trip.operator != "tec") return null
            val d = data.optJSONObject("display") ?: return null
            val pairs = d.optJSONArray("rideClock") ?: return null
            if (
                pairs.length() !in 4..512 ||
                    pairs.length() % 2 != 0 ||
                    d.optBoolean("waiting") ||
                    d.optBoolean("pending") ||
                    d.optBoolean("done") ||
                    !d.isNull("motion")
            )
                return null
            val at = d.optLong("at")
            val start = d.optDouble("offset")
            val values = DoubleArray(pairs.length()) { pairs.optDouble(it) }
            if (at <= 0L || !start.isFinite() || values[0] != 0.0 || abs(start - values[1]) > 0.2)
                return null
            for (i in values.indices step 2) {
                if (
                    values[i] !in 0.0..150.0 ||
                        values[i + 1] !in 0.0..(ride.pattern.path.total + 0.1)
                )
                    return null
                if (i > 0 && (values[i] <= values[i - 2] || values[i + 1] < values[i - 1]))
                    return null
            }
            return RideClock(at, values)
        }
    }
}

// Sample only between consecutive guidance ticks. Never advance past
// the last valid time in the profile, even when the map stays open.
data class RideEstimate(val offset: Double, val at: Long, val curve: RideClock) {
    internal fun sample(ride: Ride, now: Double): Double? {
        if (now - at !in 0.0..4.0) return null
        return curve.offset(ride, now)
    }
}

internal class MapVehicle(data: JSONObject) {
    val service = PublicService.read(data)
    val key
        get() = service.id

    val family = data.optString("family")
    val symbol = RideModel(service, family)
    val time = data.getLong("time")
    val source = data.getString("source")
    val point = data.getJSONArray("coord").point()
    val origin =
        data.optJSONObject("trace")?.optDouble("origin")?.takeIf { it.isFinite() && it >= 0 }
    private val until = data.numberOrNull("until")
    private val bearing = data.optDouble("bearing").takeIf { it.isFinite() && it >= 0 && it < 360 }
    private val motion: DoubleArray?
    private val course: Path?
    private val coast: Prediction?
    private val turns = data.optJSONArray("turns")?.let { it.list(it::getDouble) }.orEmpty()

    init {
        val trace = data.optJSONObject("trace")
        val coords = trace?.optJSONArray("points")
        val knots = trace?.optJSONArray("motion")
        if (
            coords != null &&
                coords.length() >= 4 &&
                coords.length() % 2 == 0 &&
                knots != null &&
                knots.length() >= 2 &&
                knots.length() % 2 == 0
        ) {
            course =
                Path(
                    List(coords.length() / 2) { i ->
                        Point(
                            point.lon + coords.getDouble(i * 2) / 1e6,
                            point.lat + coords.getDouble(i * 2 + 1) / 1e6,
                        )
                    },
                )
            motion = DoubleArray(knots.length()) { knots.getDouble(it) }
            coast =
                trace.optJSONObject("coast")?.let {
                    Prediction(it.getDouble("speed"), it.getDouble("limit"))
                }
        } else {
            course =
                data
                    .optJSONArray("samples")
                    ?.points()
                    ?.takeIf { it.isNotEmpty() }
                    ?.let { Path(listOf(point) + it) }
            motion = null
            coast = null
        }
    }

    val measured
        get() = source == "gps" || source == "network"

    val liveEligible
        get() = service.line.operator != "tec" || source == "gps"

    fun estimated(now: Double) = !measured || coast != null && now - time > 1

    fun fresh(now: Double): Boolean {
        if (until != null && now > until.toDouble()) return false
        val age = now - time
        return when (source) {
            "gps" -> age >= -15 && age < 36
            "network" -> age >= -15 && age < 90
            else -> age <= 45
        }
    }

    // Metres since the accepted observation, independent of the clipped
    // path's origin. The owner checks freshness before using a projection.
    fun advance(now: Double): Double {
        val knots = motion ?: return 0.0
        val age = max(0.0, now - time)
        return coast?.travel(age) ?: (knots.offsetAt(age) - knots[1])
    }

    fun pose(now: Double): MapPose? {
        if (!fresh(now)) return null
        val path = course ?: return MapPose(point, null, 0.0, measuredHeading = bearing)
        val age = max(0.0, now - time)
        val a = motion
        if (a == null) {
            val i = min(path.points.size - 2, (age / 5).toInt())
            val duration = min(5.0, ((until ?: time + 60) - time - i * 5).toDouble())
            val t = ((age - i * 5) / max(0.01, duration)).coerceIn(0.0, 1.0)
            val s = path.metresAt(i) + (path.metresAt(i + 1) - path.metresAt(i)) * t
            return MapPose(path.at(s), path, s)
        }
        val s = a[1] + advance(now)
        val onTrack = path.at(s)
        val snap = if (service.line.mode == "bus") 17.0 else 32.0
        val raw = (age <= 0 || (a.size <= 2 && coast == null)) && onTrack.distance(point) > snap
        return MapPose(if (raw) point else onTrack, path, s, turns)
    }
}

internal class FleetModel(
    val cars: Int,
    val unit: Double,
    val bend: Double,
    val height: Double,
    val first: Int,
    val vertices: Int,
) {
    constructor(
        item: JSONObject,
    ) : this(
        item.getInt("count"),
        item.getDouble("unit"),
        item.getDouble("bend"),
        item.getDouble("height"),
        item.getInt("first"),
        item.getInt("vertices"),
    )

    val length = unit * cars

    init {
        require(cars in 1..7 && unit > 0 && first >= 0 && vertices >= 3)
    }

    // Project the highest roof edge for the badge. Odd entries are the
    // couplings, already bounded by their two neighbouring carriages.
    fun clearance(parts: FloatArray, scale: Double, tilt: Double): Double {
        var reach = 0.0
        for (i in parts.indices step 8) {
            reach =
                max(reach, parts[i + 1] + abs(parts[i + 3]) * unit * 0.5 + abs(parts[i + 2]) * 1.65)
        }
        return max(0.0, scale * (reach * cos(tilt) + height * sin(tilt)))
    }

    /**
     * Four floats per rigid section: east, forward, sine and cosine. Each odd slot is the shared
     * gangway between two adjacent cars.
     */
    fun poses(pose: MapPose, bearing: Double, scale: Double): FloatArray? {
        val fallback = pose.heading() ?: return null
        val middle = (cars - 1) * 0.5
        val mid = middle.toInt()
        val sample = unit * min(scale, max(1.35, 122 / (unit * max(2, cars))))
        val headings =
            DoubleArray(cars) { i ->
                (pose.heading((i - middle) * sample, sample * 0.35) ?: fallback) - bearing
            }
        val arm = 0.5 * unit
        val out = FloatArray(4 * (2 * cars - 1))
        fun part(i: Int, x: Double, y: Double, h: Double) {
            val r = Math.toRadians(h)
            out[i * 4] = x.toFloat()
            out[i * 4 + 1] = y.toFloat()
            out[i * 4 + 2] = sin(r).toFloat()
            out[i * 4 + 3] = cos(r).toFloat()
        }
        var x = 0.0
        var y = 0.0
        if (cars % 2 == 0) {
            val angle = turnDelta(headings[mid], headings[mid + 1])
            val shift = (angle - angle.coerceIn(-bend, bend)) * 0.5
            headings[mid] += shift
            headings[mid + 1] -= shift
            x = -arm * sin(Math.toRadians(headings[mid]))
            y = -arm * cos(Math.toRadians(headings[mid]))
        }
        part(2 * mid, x, y, headings[mid])
        for (sign in -1..1 step 2) {
            var px = x
            var py = y
            var i = mid
            while (i + sign in headings.indices) {
                val j = i + sign
                val delta = turnDelta(headings[i], headings[j]).coerceIn(-bend, bend)
                headings[j] = headings[i] + delta
                val jx = px + arm * sign * sin(Math.toRadians(headings[i]))
                val jy = py + arm * sign * cos(Math.toRadians(headings[i]))
                part(i * 2 + sign, jx, jy, headings[i] + delta / 2)
                px = jx + arm * sign * sin(Math.toRadians(headings[j]))
                py = jy + arm * sign * cos(Math.toRadians(headings[j]))
                part(j * 2, px, py, headings[j])
                i = j
            }
        }
        return out
    }
}

// Google returns the current ground plane. Derive camera scale, rotation
// and perspective from four rays of a single frame, including a pinch.
internal class GroundLens
private constructor(
    private val anchor: Point,
    val x: Int,
    val y: Int,
    private val scale: Double,
    val bearing: Double,
    val tilt: Float,
    val focal: Float,
) {
    private val rad = Math.PI / 180
    private val r = cos(bearing * rad)
    private val s = sin(bearing * rad)
    private val z = sin(tilt * rad)
    private val c = cos(tilt * rad)
    private val mercator = asinh(tan(anchor.lat * rad))

    data class Screen(val x: Float, val y: Float, val ppm: Double)

    fun project(p: Point): Screen? {
        val dx = (p.lon - anchor.lon) * rad * scale
        val dy = (asinh(tan(p.lat * rad)) - mercator) * scale
        val forward = dx * s + dy * r
        val depth = 1 + forward * z / focal
        if (depth <= 0.06) return null
        return Screen(
            (x + (dx * r - dy * s) / depth).toFloat(),
            (y - forward * c / depth).toFloat(),
            scale / (6371008.8 * cos(p.lat * rad) * depth),
        )
    }

    companion object {
        fun read(x: Int, y: Int, d: Int, height: Int, ray: (Int, Int) -> Point?): GroundLens? {
            if (d < 8) return null
            val zero = ray(x, y) ?: return null
            val right = ray(x + d, y) ?: return null
            val up = ray(x, y - d) ?: return null
            val down = ray(x, y + d) ?: return null
            val rad = Math.PI / 180
            val north = asinh(tan(zero.lat * rad))
            val rx = (right.lon - zero.lon) * rad
            val ry = north - asinh(tan(right.lat * rad))
            val unit = d / hypot(rx, ry)
            val a = atan2(ry, rx)
            fun distance(p: Point) =
                ((north - asinh(tan(p.lat * rad))) * cos(a) - (p.lon - zero.lon) * rad * sin(a)) *
                    unit
            val top = -d / distance(up)
            val bottom = d / distance(down)
            val c = (top + bottom) * 0.5
            if (unit !in 1000.0..1e10 || c !in 0.2..1.02 || top <= 0 || bottom <= 0) return null
            val angle = if (c >= 0.99997) 0.0 else acos(c)
            val f = 2 * d * sin(angle) / (bottom - top)
            val focal = if (f in height * 0.25..height * 12.0) f else height * 1.5
            return GroundLens(zero, x, y, unit, a / rad, (angle / rad).toFloat(), focal.toFloat())
        }
    }
}
