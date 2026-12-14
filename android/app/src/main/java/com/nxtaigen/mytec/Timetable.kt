package com.nxtaigen.mytec

import java.time.*
import java.time.format.DateTimeFormatter
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

val belgium: ZoneId = ZoneId.of("Europe/Brussels")
val french: Locale = Locale.forLanguageTag("fr-BE")
private val timeFormat = DateTimeFormatter.ofPattern("HH:mm", french).withZone(belgium)
fun now() = System.currentTimeMillis() / 1000L
fun day(time: Long) = Instant.ofEpochSecond(time).atZone(belgium).toLocalDate()
fun clock(time: Long): String = timeFormat.format(Instant.ofEpochSecond(time))
fun serviceStart(date: LocalDate): Long = date.atTime(12, 0).atZone(belgium).toEpochSecond() - 43200

data class Station(
    val id: String, val name: String, val city: String, val point: Point, val entrances: List<Point>
) {
    fun distance(p: Point) = minOf(point.distance(p), entrances.minOfOrNull { it.distance(p) } ?: Double.MAX_VALUE)
}

data class Stop(val station: Station, val platform: String, val point: Point, val sequence: Int, val offset: Double)
class Pattern(
    val line: String, val direction: String, val stops: List<Stop>, val path: Path,
    val noBoard: Set<Int>, val noAlight: Set<Int>, val tunnels: List<ClosedFloatingPointRange<Double>>
) {
    fun serves(from: Int, to: Int) =
        from in stops.indices && to in stops.indices && from < to && from !in noBoard && to !in noAlight
}

class Trip(
    val id: String, val service: String, val pattern: Pattern,
    val departures: List<Int>, val arrivals: List<Int>, val operator: String? = null
)

data class Ride(val trip: Trip, val date: LocalDate, val from: Int, val to: Int) {
    init { require(trip.pattern.serves(from, to)) }
    val pattern get() = trip.pattern
    val line get() = pattern.line
    val start = serviceStart(date)
    val stops get() = pattern.stops
    val first get() = stops[from]
    val last get() = stops[to]
    fun arrival(i: Int) = start + trip.arrivals[i]
    fun departure(i: Int) = start + trip.departures[i]
    val depart get() = departure(from)
    val arrive get() = arrival(to)
    val key = "$date:${trip.id}"
}

class Timetable(network: JSONObject, geometry: JSONObject) {
    val published = network.getLong("published")
    private val days = network.getJSONObject("calendar").let { dates ->
        dates.keys().asSequence().associate { LocalDate.parse(it) to dates.getJSONArray(it).strings().toSet() }
    }
    val validUntil = days.keys.maxOrNull()!!
    val colors = geometry.getJSONObject("colors").let { map ->
        map.keys().asSequence().associateWith { map.getString(it) }
    }
    val stations = network.getJSONObject("stations").let { raw ->
        raw.keys().asSequence().associateWith { id ->
            val s = raw.getJSONObject(id)
            val extra = geometry.getJSONObject("stations").optJSONObject(id)
            Station(id, extra?.optString("label") ?: s.getString("name"), s.getString("city"),
                s.getJSONArray("coord").point(), extra?.optJSONArray("entrances")?.points().orEmpty())
        }
    }
    val patterns = run {
        val known = geometry.getJSONArray("patterns").objects()
        val platforms = network.getJSONObject("platforms")
        network.getJSONArray("patterns").objects().map { p ->
            val line = p.getString("line")
            val codes = p.getJSONArray("stops").strings()
            val ids = codes.map { platforms.getJSONObject(it).getString("station") }
            val points = codes.map { platforms.getJSONObject(it).getJSONArray("coord").point() }
            val sequences = p.getJSONArray("sequences").ints()
            val destination = p.getString("destination")
            val survey = known.firstOrNull {
                it.getString("line") == line && it.getJSONArray("stations").strings() == ids &&
                    it.getString("destination") == destination &&
                    it.getJSONArray("path").getJSONArray(0).point().distance(points.first()) < 160
            }
            val fallback = network.getJSONObject("shapes").optJSONArray(p.optString("shape"))
            val path = Path(survey?.getJSONArray("path")?.points()
                ?: fallback?.takeIf { it.length() >= 2 }?.points() ?: points)
            var cursor = 0.0
            val stops = codes.mapIndexed { i, platform ->
                cursor = (survey?.getJSONArray("offsets")?.getDouble(i)
                    ?: path.project(points[i], cursor).offset).coerceIn(cursor, path.total)
                Stop(stations.getValue(ids[i]), platform, points[i], sequences[i], cursor)
            }
            val tunnels = survey?.getJSONArray("tunnels")?.let { ranges ->
                ranges.list { ranges.getJSONArray(it).let { r -> r.getDouble(0)..r.getDouble(1) } }
            }.orEmpty()
            Pattern(line, survey?.getString("label") ?: destination, stops, path,
                p.getJSONArray("noBoard").ints().toSet(), p.getJSONArray("noAlight").ints().toSet(), tunnels)
        }
    }
    val lines = patterns.map { it.line }.distinct().sorted()
    private val trips = network.getJSONArray("trips").objects().map { t ->
        val departures = t.getJSONArray("departures").ints()
        val arrivals = t.optJSONArray("arrivals")?.ints() ?: departures
        val pattern = patterns[t.getInt("pattern")]
        require(pattern.stops.size == departures.size && arrivals.size == departures.size)
        Trip(t.getString("id"), t.getString("service"), pattern, departures, arrivals)
    }.associateBy { it.id }

    init { require(lines.isNotEmpty() && trips.isNotEmpty() && stations.isNotEmpty()) }

    fun choices(line: String): List<Station> = patterns.filter { it.line == line }
        .sortedByDescending { it.stops.size }.flatMap { it.stops }.map { it.station }.distinctBy { it.id }

    fun resolve(date: LocalDate, trip: String, from: Int, to: Int): Ride {
        val t = trips.getValue(trip)
        require(t.service in days[date].orEmpty())
        return Ride(t, date, from, to)
    }

    fun routes(line: String, from: String, to: String, time: Long, arriveBy: Boolean = false,
               limit: Int = 6, live: Live = Live(), at: Long = time, recent: Boolean = false): List<Ride> {
        val pairs = patterns.filter { it.line == line }.associateWith { p ->
            p.stops.indices.flatMap { i ->
                if (p.stops[i].station.id != from) emptyList() else p.stops.indices.mapNotNull { j ->
                    if (p.stops[j].station.id == to && p.serves(i, j)) i to j else null
                }
            }
        }
        val date = day(time)
        val matches = mutableListOf<Pair<Ride, Long>>()
        for (d in listOf(date.minusDays(1), date, date.plusDays(1))) {
            val services = days[d] ?: continue
            for (trip in trips.values) {
                if (trip.service !in services) continue
                for ((i,j) in pairs[trip.pattern].orEmpty()) {
                    val ride = Ride(trip, d, i, j)
                    val estimate = live.timing(ride, at)
                    if (estimate.cancelled || i in estimate.skipped || j in estimate.skipped) continue
                    val departure = estimate.depart(i)
                    if (arriveBy && (estimate.arrive(j) > time || departure < at - 90)) continue
                    if (recent && (departure >= time - 90 || estimate.arrive(j) < at - 90)) continue
                    if (!recent && !arriveBy && departure < time - 90) continue
                    matches.add(ride to departure)
                }
            }
        }
        val sorted = matches.sortedBy { it.second }
        return (if (arriveBy || recent) sorted.takeLast(limit).asReversed() else sorted.take(limit)).map { it.first }
    }
}
