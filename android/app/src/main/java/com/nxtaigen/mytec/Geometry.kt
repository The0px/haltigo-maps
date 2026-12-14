package com.nxtaigen.mytec

import kotlin.math.*
import org.json.JSONArray
import org.json.JSONObject

internal inline fun <T> JSONArray.list(read: (Int) -> T): List<T> = List(length(), read)
internal fun JSONArray.strings() = list(::getString)
internal fun JSONArray.ints() = list(::getInt)
internal fun JSONArray.points() = list { getJSONArray(it).point() }
internal fun JSONArray.objects() = list(::getJSONObject)
internal fun JSONObject.numberOrNull(key: String) = if (isNull(key)) null else getLong(key)
internal fun JSONArray.point() = Point(getDouble(0), getDouble(1))

data class Point(val lon: Double, val lat: Double) {
    init { require(lon in -180.0..180.0 && lat in -90.0..90.0) }

    fun distance(other: Point): Double {
        val x = (other.lon - lon) * cos(Math.toRadians((lat + other.lat) * 0.5))
        return hypot(x, other.lat - lat) * 111195.0
    }

    fun mix(other: Point, fraction: Double) =
        Point(lon + (other.lon - lon) * fraction, lat + (other.lat - lat) * fraction)
}

data class Projection(val offset: Double, val distance: Double)

class Path(val points: List<Point>) {
    init { require(points.size >= 2) }
    private val metres = DoubleArray(points.size).apply {
        for (i in 1 until size) this[i] = this[i - 1] + points[i - 1].distance(points[i])
    }
    val total = metres.last()
    fun metresAt(index: Int) = metres[index]

    fun at(offset: Double): Point {
        val i = metres.binarySearch(offset)
        if (i >= 0) return points[i]
        val next = -i - 1
        if (next == 0) return points.first()
        if (next == points.size) return points.last()
        return points[next - 1].mix(points[next], (offset - metres[next - 1]) / (metres[next] - metres[next - 1]))
    }

    // Same near-tie rule as shared/geo.ts. Never replace a clearly closer track.
    fun projectVehicle(point: Point, stops: List<Stop>, end: Int?): Projection {
        val hit = project(point)
        if (end == null || end !in 1..stops.lastIndex || hit.distance > 55) return hit
        val a = stops[end - 1].offset
        val b = stops[end].offset
        if (a >= b || hit.offset in (a - 25)..(b + 25)) return hit
        val other = project(point, a, b)
        return if (other.distance <= 55 && other.distance <= hit.distance + 10) other else hit
    }

    fun project(point: Point, from: Double = 0.0, to: Double = total): Projection {
        val low = from.coerceIn(0.0, total)
        val high = to.coerceIn(low, total)
        var best = Double.POSITIVE_INFINITY
        var position = low
        val scale = cos(Math.toRadians(point.lat))
        for (i in 1 until points.size) {
            val start = metres[i - 1]
            if (start > high) break
            if (metres[i] < low) continue
            val length = metres[i] - start
            if (length < 0.001) continue
            val a = points[i - 1]
            val b = points[i]
            val x = (b.lon - a.lon) * scale
            val y = b.lat - a.lat
            val f = ((point.lon - a.lon) * scale * x + (point.lat - a.lat) * y) / (x * x + y * y)
            val offset = (start + f * length).coerceIn(max(start, low), min(metres[i], high))
            val t = (offset - start) / length
            val error = hypot((point.lon - a.lon) * scale - t * x, point.lat - a.lat - t * y)
            if (error < best) {
                best = error
                position = offset
            }
        }
        if (!best.isFinite()) return Projection(low, at(low).distance(point))
        return Projection(position, best * 111195.0)
    }
}
