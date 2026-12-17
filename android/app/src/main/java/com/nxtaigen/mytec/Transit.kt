package com.nxtaigen.mytec

import java.time.LocalDate
import org.json.JSONObject

/** Only public service identifiers cross the bridge. Timings and geometry
 * come from the same HTTPS endpoint as the map, never from intent extras. */
data class TransitRequest(
    val operator: String, val ref: String, val date: LocalDate,
    val from: Int, val to: Int, val first: String, val last: String
) {
    fun query(refresh: Boolean = false): JSONObject = JSONObject()
        .put("action", if (refresh) "progress" else "trip")
        .put("operator", operator).put("ref", ref).put("day", date.toString())
        .put("language", AppLanguages.phrases.language).put("native", true)

    private fun checkReply(data: JSONObject): List<JSONObject> {
        require(data.getString("ref") == ref && data.getString("day") == date.toString())
        require(data.getJSONObject("line").getString("operator") == operator)
        val calls = data.getJSONArray("calls")
        require(calls.length() in (to + 1)..512)
        val result = calls.objects()
        require(result[from].getJSONObject("stop").getString("id") == first)
        require(result[to].getJSONObject("stop").getString("id") == last)
        return result
    }

    fun plan(data: JSONObject, at: Long): Plan {
        val calls = checkReply(data)
        val line = data.getJSONObject("line")
        val coords = data.getJSONArray("path")
        require(coords.length() in 2..25000)
        val path = Path(coords.points())
        require(path.total in 1.0..800000.0)
        val indices = data.getJSONArray("offsets").ints()
        require(indices.size == calls.size && indices.first() == 0 && indices.last() == path.points.lastIndex)
        require(indices.zipWithNext().all { (a,b) -> a <= b })
        val noBoard = mutableSetOf<Int>()
        val noExit = mutableSetOf<Int>()
        val start = serviceStart(date)
        val arrivals = mutableListOf<Int>()
        val departures = mutableListOf<Int>()
        val stops = calls.mapIndexed { i, c ->
            val s = c.getJSONObject("stop")
            val station = Station(s.getString("id"), label(s.getString("name")), "", s.getJSONArray("coord").point(), emptyList())
            if (!c.getBoolean("board")) noBoard.add(i)
            if (!c.getBoolean("alight")) noExit.add(i)
            val arrive = c.getLong("scheduledArrival") - start
            val leave = c.getLong("scheduled") - start
            require(arrive in (departures.lastOrNull()?.toLong() ?: 0L)..leave && leave <= 259200L)
            arrivals.add(arrive.toInt())
            departures.add(leave.toInt())
            val j = indices[i]
            Stop(station, c.optString("platform"), path.points[j], i, path.metresAt(j))
        }
        require(stops[to].offset > stops[from].offset)
        val route = label(line.getString("name")).take(28)
        val number = if (operator == "sncb") data.optString("number").take(8) else ""
        val pattern = Pattern(listOf(route,number).filter { it.isNotBlank() }.joinToString(" "),
            label(data.getString("destination")), stops, path, noBoard, noExit, data.optJSONObject("display").tunnels(path.total))
        val ride = Ride(Trip(ref, "", pattern, departures, arrivals, operator), date, from, to)
        val current = read(data, ride, at)
        val plan = Plan(listOf(ride), transit = this, snapshot = current, rideModel = RideModel.read(data))
        require(plan.canStart(at) && !current.timing(ride, at).disrupted)
        return plan
    }

    fun read(data: JSONObject, ride: Ride, at: Long): Live {
        val calls = checkReply(data)
        require(calls.size == ride.stops.size)
        val arrivals = LongArray(calls.size)
        val departures = LongArray(calls.size)
        val skipped = mutableSetOf<Int>()
        var cancelled = false
        for ((i, c) in calls.withIndex()) {
            require(c.getJSONObject("stop").getString("id") == ride.stops[i].station.id)
            require(c.getLong("scheduled") == ride.departure(i))
            require(c.getLong("scheduledArrival") == ride.arrival(i))
            when (c.getString("status")) {
                "cancelled" -> cancelled = true
                "skipped" -> skipped.add(i)
                "updated", "planned" -> Unit
                else -> error("Invalid service state")
            }
            arrivals[i] = c.getLong("arrival")
            departures[i] = c.getLong("departure")
            require(arrivals[i] in (ride.arrival(i)-21600)..(ride.arrival(i)+21600))
            require(departures[i] in arrivals[i]..(ride.departure(i)+21600))
        }
        val vehicle = data.optJSONObject("vehicle")?.takeIf {
            operator == "tec" && it.optString("source") == "gps" &&
                (it.optString("day").isBlank() || it.optString("day") == date.toString()) &&
                at - it.optLong("time") in -8..35
        }?.let {
            Vehicle(it.getJSONArray("coord").point(), it.getLong("time"), null, false,
                segmentEnd = it.optInt("segmentEnd", -1).takeIf { end -> end in 1..ride.stops.lastIndex },
                alignedOffset = it.optDouble("alignedOffset").takeIf { offset -> offset.isFinite() },
                rolling = !it.optBoolean("stopped") && it.optDouble("speed", 0.0) >= 0.6,
                unchangedSince = it.numberOrNull("unchangedSince"))
        }?.takeIf { it.fresh(at) }
        val notice = data.optJSONArray("alerts")?.objects()?.firstOrNull {
            !it.optBoolean("network") && it.optString("title").isNotBlank()
        }?.let { label(it.getString("title")) }
        val updated = maxOf(data.optLong("time", 0L), if (cancelled) data.optLong("alertsTime", 0L) else 0L)
        val timing = Timing(ride,cancelled,skipped,arrivals,departures)
        return Live(transit = TransitReading(timing, updated, vehicle, notice, data.optLong("alertsTime"),
            if (cancelled || vehicle != null) null else RideClock.read(data, ride)))
    }

    companion object {
        private fun label(name: String): String =
            name.replace(Regex("[\\p{Cc}\\p{Cf}]"), " ").trim().take(150).also { require(it.isNotBlank()) }

        fun fromWeb(data: JSONObject, at: Long): TransitRequest {
            require(data.getString("type") == "transit.v1")
            val id = data.getString("operator")
            require(id in setOf("sncb","tec","stib","delijn"))
            val ref = data.getString("ref")
            require(ref.length in 1..400 && !ref.any { it.isISOControl() })
            val date = LocalDate.parse(data.getString("day"))
            require(date in day(at).minusDays(2)..day(at).plusDays(1))
            val from = data.getInt("from")
            val to = data.getInt("to")
            require(from in 0..510 && to in (from + 1)..511)
            val start = data.getString("start")
            val end = data.getString("end")
            require(listOf(start,end).all { it.startsWith("$id:") && it.length <= 400 })
            return TransitRequest(id,ref,date,from,to,start,end)
        }
    }
}

data class TransitReading(
    val timing: Timing, val updated: Long, val vehicle: Vehicle?, val notice: String?, val noticeTime: Long,
    val rideClock: RideClock? = null
)
