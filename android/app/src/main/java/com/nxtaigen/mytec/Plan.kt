package com.nxtaigen.mytec

import java.time.LocalDate
import org.json.JSONObject

data class Cue(val offset: Double, val text: String)
data class Foot(val path: Path, val duration: Int, val cues: List<Cue>) {
    fun remaining(offset: Double) = ((path.total - offset) / maxOf(1.0, path.total) * duration).toLong().coerceAtLeast(0)
}

data class Plan(
    val rides: List<Ride>, val before: Foot? = null, val after: Foot? = null, val deadline: Long? = null
) {
    init {
        require(rides.size <= 2 && (rides.isNotEmpty() || before != null))
        require(rides.isNotEmpty() || after == null)
        rides.zipWithNext().forEach { (a,b) ->
            require(a.last.station.id == b.first.station.id && b.depart >= a.arrive - 300)
        }
    }

    val title: String get() = if (rides.isEmpty()) "Trajet à pied" else
        "${rides.first().first.station.name} → ${rides.last().last.station.name}"
    val journey get() = rides.joinToString(" + ") { it.line }
    val start get() = rides.firstOrNull()?.depart?.minus(before?.duration ?: 0)
    val end get() = rides.lastOrNull()?.arrive?.plus(after?.duration ?: 0)

    fun canStart(at: Long): Boolean {
        val first = rides.firstOrNull() ?: return true
        return start!! <= at + 3600 && first.arrive >= at - 600 && first.depart >= at - 5400
    }

    companion object {
        const val MAX_MESSAGE = 480000
        private fun foot(json: JSONObject?): Foot? {
            if (json == null) return null
            val points = json.getJSONArray("path")
            require(points.length() in 2..6000)
            val path = Path(points.points())
            require(path.total in 0.1..50000.0 && path.points.all { it.lat in 49.4..51.6 && it.lon in 2.4..6.5 })
            val duration = json.getInt("duration")
            require(duration in 1..43200)
            val cues = json.getJSONArray("cues")
            require(cues.length() <= 800)
            val steps = cues.objects().map {
                val text = it.getString("text").replace(Regex("[\\p{Cc}\\p{Cf}]"), " ").take(150)
                val d = it.getDouble("at")
                require(d in 0.0..path.total + 4)
                Cue(d, text)
            }
            return Foot(path, duration, steps.sortedBy { it.offset })
        }

        // Accept route data only. The activity must separately confirm a start while visible.
        fun fromWeb(message: String, data: Timetable): Plan {
            require(message.length in 2..MAX_MESSAGE)
            val raw = JSONObject(message)
            require(raw.getString("type") == "journey.v1")
            val entries = raw.getJSONArray("rides")
            require(entries.length() <= 2)
            val rides = entries.objects().map {
                val ride = data.resolve(LocalDate.parse(it.getString("date")),
                    it.getString("trip"), it.getInt("from"), it.getInt("to"))
                require(it.getString("line") == ride.line && it.getString("start") == ride.first.station.id &&
                    it.getString("end") == ride.last.station.id)
                ride
            }
            val before = foot(raw.optJSONObject("before"))
            val after = foot(raw.optJSONObject("after"))
            if (rides.isNotEmpty()) {
                if (before != null) require(rides.first().first.station.distance(before.path.points.last()) < 400)
                if (after != null) require(rides.last().last.station.distance(after.path.points.first()) < 400)
            }
            return Plan(rides, before, after, raw.numberOrNull("deadline"))
        }
    }
}

data class Update(val code: Int, val version: String) {
    init { require(code > 0 && version.matches(Regex("[0-9]{1,5}([.][0-9]{1,5}){2}"))) }
    val url get() = "$RELEASES/tag/android-v$version"

    companion object {
        const val RELEASES = "https://github.com/The0px/mytec/releases"
        private val tag = Regex(Regex.escape(RELEASES) + "/tag/android-v(0|[1-9][0-9]{0,3})[.](0|[1-9][0-9]{0,2})[.](0|[1-9][0-9]{0,2})/?", RegexOption.IGNORE_CASE)

        fun fromUrl(url: String): Update? {
            val parts = tag.matchEntire(url)?.groupValues?.drop(1) ?: return null
            val code = parts[0].toLong() * 1000000 + parts[1].toLong() * 1000 + parts[2].toLong()
            if (code !in 1..2100000000L) return null
            return Update(code.toInt(), parts.joinToString("."))
        }
    }
}
