package com.nxtaigen.mytec

import java.time.LocalDate
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

internal fun Point.json() = JSONArray().put(lon).put(lat)

internal fun Point.inBelgium() = lon in 2.45..6.45 && lat in 49.45..51.55

internal fun Point.coarse(): Point {
    fun round(d: Double) = kotlin.math.round(d * 1000) / 1000
    return Point(round(lon).coerceIn(2.45, 6.45), round(lat).coerceIn(49.45, 51.55))
}

internal fun JSONObject.list(key: String) = optJSONArray(key)?.objects().orEmpty()

internal fun JSONObject?.tunnels(length: Double) =
    this?.optJSONArray("tunnels")
        ?.let { values ->
            values.list { i ->
                val pair = values.getJSONArray(i)
                val start = pair.getDouble(0)
                val end = pair.getDouble(1)
                require(pair.length() == 2 && start >= 0 && start <= end && end <= length + 2)
                start..end
            }
        }
        .orEmpty()

internal data class HomeCity(
    val id: String,
    val region: String,
    val labels: Map<String, String>,
    val point: Point,
) {
    val name
        get() = labels[AppLanguages.phrases.language] ?: labels["fr"].orEmpty()

    companion object {
        fun read(data: String) =
            JSONArray(data).objects().map { obj ->
                val names = obj.getJSONObject("names")
                HomeCity(
                    obj.getString("id"),
                    obj.getString("region"),
                    supportedLanguages.associateWith { names.getString(it) },
                    obj.getJSONArray("coord").point(),
                )
            }

        fun default(lang: String): String =
            when (lang) {
                "nl" -> "antwerp"
                "de" -> "eupen"
                else -> "charleroi"
            }
    }
}

internal fun agencyName(key: String, language: String = AppLanguages.phrases.language) =
    when (key) {
        "sncb" -> if (language == "nl") "NMBS" else "SNCB"
        "stib" -> if (language == "nl") "MIVB" else "STIB"
        "tec" -> "TEC"
        else -> "De Lijn"
    }

internal fun modeTitle(key: String) =
    when (key) {
        "train" -> tr("Train")
        "metro" -> tr("Métro")
        "tram" -> tr("Tram")
        else -> tr("Bus")
    }

internal data class Line(
    val id: String,
    val operator: String,
    val mode: String,
    val name: String,
    val title: String,
    val color: String,
) {
    constructor(
        v: JSONObject,
    ) : this(
        v.getString("id"),
        v.getString("operator"),
        v.getString("mode"),
        v.getString("name"),
        v.getString("title"),
        v.getString("color"),
    )

    fun json() =
        JSONObject()
            .put("id", id)
            .put("operator", operator)
            .put("mode", mode)
            .put("name", name)
            .put("title", title)
            .put("color", color)
}

internal data class MapFilter(
    val operator: String? = null,
    val mode: String? = null,
    val line: Line? = null,
) {
    fun operator(key: String): MapFilter {
        val next = key.takeUnless { operator == it }
        return MapFilter(next, mode?.takeIf { supported(next, it) })
    }

    fun mode(key: String): MapFilter {
        val next = key.takeUnless { mode == it }
        return MapFilter(operator?.takeIf { supported(it, next) }, next)
    }

    fun line(value: Line) = MapFilter(value.operator, value.mode, value)

    fun label() =
        listOfNotNull(operator?.let { agencyName(it) }, mode?.let { modeTitle(it) }, line?.name)
            .joinToString(" · ")

    // Only the timetable must match the board. A footpath can connect
    // addresses and stops served by other lines.
    fun forSearch(selection: Pick): MapFilter =
        when (selection) {
            Pick.TIMETABLE -> this
            Pick.LINE -> copy(line = null)
            Pick.FROM,
            Pick.TO -> MapFilter()
        }

    fun supports(line: Line) =
        (operator == null || operator == line.operator) &&
            (mode == null || mode == line.mode) &&
            (this.line == null || this.line.id == line.id)

    private fun supported(network: String?, transport: String?) =
        when {
            network == null || transport == null || transport == "bus" -> true
            transport == "train" -> network == "sncb"
            transport == "metro" -> network in listOf("stib", "tec")
            else -> network != "sncb"
        }
}

internal data class Place(
    val name: String,
    val point: Point,
    val stopId: String? = null,
    val operator: String? = null,
    val modes: List<String> = emptyList(),
    val hint: String? = null,
    val pin: String = name,
) {
    val id
        get() = stopId ?: (name + "|" + point)

    fun endpoint() =
        if (stopId == null) JSONObject().put("coord", point.json())
        else JSONObject().put("stop", stopId)

    fun stored(): JSONObject {
        require(stopId != null && operator != null)
        return JSONObject()
            .put("name", name)
            .put("coord", point.json())
            .put("id", stopId)
            .put("operator", operator)
            .put("modes", JSONArray(modes))
            .put("short", pin)
    }

    companion object {
        fun read(v: JSONObject): Place {
            val name = v.getString("name")
            val full =
                v.optJSONObject("names")?.optString(AppLanguages.phrases.language)?.takeIf {
                    it.isNotBlank()
                } ?: name
            return Place(
                full,
                v.getJSONArray("coord").point(),
                v.optString("id").ifBlank { null },
                v.optString("operator").ifBlank { null },
                v.optJSONArray("modes")?.strings().orEmpty(),
                v.optString("detail").ifBlank { null },
                v.optString("short", full),
            )
        }
    }
}

internal data class RunKey(val ref: String, val day: String, val operator: String) {
    val id
        get() = listOf(operator, day, ref).joinToString("|")

    fun query(progress: Boolean) =
        transitQuery(if (progress) "progress" else "trip")
            .put("operator", operator)
            .put("ref", ref)
            .put("day", day)
            .put("native", true)
}

internal data class PublicService(
    val id: RunKey,
    val line: Line,
    val destination: String,
    val number: String,
) {
    val label
        get() =
            if (line.mode != "train" || number.isBlank() || number in line.name) line.name
            else line.name + " " + number

    companion object {
        fun read(v: JSONObject): PublicService {
            val line = Line(v.getJSONObject("line"))
            val id = RunKey(v.getString("ref"), v.getString("day"), line.operator)
            return PublicService(id, line, v.getString("destination"), v.optString("number"))
        }
    }
}

internal data class RoadEstimate(
    val time: Long,
    val delay: Long,
    val slow: Boolean,
    val departureDelay: Long? = null,
) {
    fun label(): String? {
        if (delay < 60) return if (slow) tr("Circulation ralentie") else null
        val minutes = (delay + 30) / 60
        return if (slow) tr("Trafic · retard estimé de {0} min", minutes)
        else tr("Retard estimé · +{0} min", minutes)
    }
}

internal data class ServiceTime(
    val arrival: Long,
    val departure: Long,
    val plannedArrival: Long,
    val scheduled: Long,
    val platform: String,
    val status: String,
    val estimated: Boolean,
    val board: Boolean,
    val alight: Boolean,
    val road: RoadEstimate? = null,
) {
    constructor(
        v: JSONObject,
    ) : this(
        v.getLong("arrival"),
        v.getLong("departure"),
        v.getLong("scheduledArrival"),
        v.getLong("scheduled"),
        v.optString("platform"),
        v.getString("status"),
        v.optBoolean("estimated"),
        v.optBoolean("board"),
        v.optBoolean("alight"),
        v.optJSONObject("road")?.let {
            RoadEstimate(
                it.optLong("time"),
                it.optLong("delay"),
                it.optBoolean("slow"),
                if (it.isNull("departureDelay")) null else it.optLong("departureDelay"),
            )
        },
    )

    // Apply recent estimates only to the live display. Do not shift connection checks or alarms.
    fun traffic(at: Long, departing: Boolean = true): RoadEstimate? {
        val hint = road?.takeIf { status == "planned" && at - it.time in 0L..35L } ?: return null
        val seconds = if (departing) hint.departureDelay ?: hint.delay else hint.delay
        if (!hint.slow && seconds < 60L) return null
        return if (seconds == hint.delay) hint else hint.copy(delay = seconds)
    }

    fun forecastDelay(at: Long, departing: Boolean = true): Long =
        traffic(at, departing)?.delay?.takeIf { it >= 60L } ?: 0L

    fun passage(at: Long, departing: Boolean): Long? {
        if (cancelled) return null
        val time = (if (departing) departure else arrival) + forecastDelay(at, departing)
        return time.takeIf { it / 60 >= at / 60 }
    }

    val cancelled
        get() = status == "skipped" || status == "cancelled"

    // Compare the same two minutes the rider sees, even when a scheduled
    // pause absorbs the incoming delay or the two clocks happen to coincide.
    fun minutesLate(departing: Boolean) =
        if (departing) departure / 60 - scheduled / 60 else arrival / 60 - plannedArrival / 60

    fun quality(departing: Boolean): String {
        if (status == "skipped") return tr("Arrêt non desservi")
        if (cancelled) return tr("Supprimé")
        val delay = minutesLate(departing)
        return when {
            estimated -> tr("Heure estimée") + if (delay > 0) " · +$delay min" else ""
            delay > 0 -> "+$delay min"
            status == "updated" -> tr("En direct")
            else -> tr("Prévu")
        }
    }
}

internal data class Call(val stop: Place, val time: ServiceTime) {
    constructor(v: JSONObject) : this(Place.read(v.getJSONObject("stop")), ServiceTime(v))
}

internal data class Departure(val service: PublicService, val index: Int, val time: ServiceTime) {
    constructor(v: JSONObject) : this(PublicService.read(v), v.getInt("index"), ServiceTime(v))

    fun published() =
        JSONObject()
            .put("line", service.line.json())
            .put("ref", service.id.ref)
            .put("day", service.id.day)
            .put("number", service.number)
            .put("destination", service.destination)
            .put("index", index)
            .put("status", "planned")
            .put("arrival", time.plannedArrival)
            .put("scheduledArrival", time.plannedArrival)
            .put("departure", time.scheduled)
            .put("scheduled", time.scheduled)
            .put("board", time.board)
            .put("alight", time.alight)
}

internal data class Alert(val title: String, val detail: String)

internal fun JSONObject.alerts() =
    list("alerts").map { Alert(it.getString("title"), it.getString("detail")) }

internal data class Departures(
    val stop: Place,
    val departures: List<Departure>,
    val nearby: List<Place> = emptyList(),
    val alerts: List<Alert> = emptyList(),
    val offline: Boolean = false,
) {
    constructor(
        v: JSONObject,
    ) : this(
        Place.read(v.getJSONObject("stop")),
        v.list("departures").map(::Departure),
        v.list("nearby").map(Place::read),
        v.alerts(),
    )

    fun stored(at: Long): JSONObject {
        val rows =
            departures
                .filter { !it.time.cancelled && it.time.scheduled in at..(at + 86400) }
                .take(32)
        return JSONObject().put("at", at).put("departures", JSONArray(rows.map { it.published() }))
    }
}

internal data class Leg(
    val service: PublicService,
    val from: Call,
    val to: Call,
    val start: Int,
    val end: Int,
    val path: List<Point>,
    val schematic: Boolean,
    val walk: Int,
    val metres: Int = 0,
    val access: Point? = null,
) {
    constructor(
        x: JSONObject,
    ) : this(
        PublicService.read(x),
        Call(x.getJSONObject("from")),
        Call(x.getJSONObject("to")),
        x.getInt("start"),
        x.getInt("end"),
        x.getJSONArray("path").points(),
        x.optBoolean("schematic"),
        x.getInt("walk"),
        x.optInt("metres"),
        x.optJSONArray("access")?.point(),
    )
}

internal fun journeyDuration(seconds: Long): String {
    val total = ((seconds + 59) / 60).coerceAtLeast(1)
    if (total < 60) return minutes(seconds)
    return tr("{0} h {1}", total / 60, (total % 60).toString().padStart(2, '0'))
}

internal data class Journey(
    val departure: Long,
    val arrival: Long,
    val walk: Int,
    val metres: Int,
    val legs: List<Leg>,
    val alerts: List<Alert>,
    val paths: Map<Int, Pedestrian> = emptyMap(),
    val access: Point? = null,
) {
    constructor(
        x: JSONObject,
    ) : this(
        x.getLong("departure"),
        x.getLong("arrival"),
        x.getInt("walk"),
        x.getInt("metres"),
        x.list("legs").map(::Leg),
        x.alerts(),
        access = x.optJSONArray("access")?.point(),
    )
}

internal data class LineRoute(val line: Line, val variants: List<Branch>, val alerts: List<Alert>) {
    data class Branch(
        val id: RunKey,
        val name: String,
        val stops: List<Place>,
        val path: List<Point>,
    )

    constructor(
        line: Line,
        obj: JSONObject,
    ) : this(
        line,
        obj.list("variants").map {
            Branch(
                RunKey(it.getString("ref"), it.getString("day"), line.operator),
                it.getString("destination"),
                it.list("stops").map(Place::read),
                it.getJSONArray("path").points(),
            )
        },
        obj.alerts(),
    )
}

internal data class StopSign(
    val name: String,
    val caption: String,
    val at: Long,
    val displayedAt: Long?,
    val approximate: Boolean,
    val departing: Boolean,
)

internal data class MapRun(
    val service: PublicService,
    val calls: List<Call>,
    val path: Path,
    val indices: List<Int>,
    val platformKey: String,
    val schematic: Boolean,
    val gaps: List<IntRange>,
    val tunnels: List<ClosedFloatingPointRange<Double>>,
    val alerts: List<Alert>,
    val display: RunDisplay?,
) {
    val key
        get() = service.id

    // The clock belongs to the stop in the banner, even during a long
    // intermediate dwell or while waiting for confirmation of departure.
    fun stopSign(time: Long): StopSign? {
        val d = display ?: return null
        val i = d.index ?: return null
        val call = calls.getOrNull(i) ?: return null
        val label = d.stopLabel(time) ?: return null
        val departure = i < calls.lastIndex && (i == 0 || d.stopped || d.pending || d.waiting)
        val caption =
            when {
                d.pending || d.waiting -> d.label(time)
                departure ->
                    if (d.motion?.source in listOf("gps", "network"))
                        tr("À l’arrêt") + " · " + tr("Départ")
                    else tr("Départ estimé")
                d.stopped -> label
                else -> label + " · " + d.label(time)
            }
        return StopSign(
            call.stop.pin,
            caption,
            if (departure) call.time.departure else call.time.arrival,
            call.time.passage(time, departure),
            call.time.estimated || call.time.forecastDelay(time, departure) > 0,
            departure,
        )
    }

    fun inTunnel(time: Long): Boolean {
        val offset = display?.offset ?: return false
        return display.current(time) &&
            !display.waiting &&
            !display.done &&
            tunnels.any { offset >= it.start && offset < it.endInclusive }
    }

    fun accepts(leg: Leg): Boolean {
        if (
            key != leg.service.id ||
                leg.start !in calls.indices ||
                leg.end !in calls.indices ||
                leg.start >= leg.end
        )
            return false
        val from = calls[leg.start]
        val to = calls[leg.end]
        return from.stop.stopId == leg.from.stop.stopId &&
            to.stop.stopId == leg.to.stop.stopId &&
            from.time.scheduled == leg.from.time.scheduled &&
            to.time.plannedArrival == leg.to.time.plannedArrival &&
            from.time.board &&
            to.time.alight &&
            !from.time.cancelled &&
            !to.time.cancelled
    }

    fun request(start: Int, end: Int) =
        TransitRequest(
            key.operator,
            key.ref,
            LocalDate.parse(key.day),
            start,
            end,
            requireNotNull(calls[start].stop.stopId),
            requireNotNull(calls[end].stop.stopId),
        )

    fun canBoard(start: Int, end: Int, time: Long): Boolean =
        start in calls.indices &&
            end in calls.indices &&
            end > start &&
            display?.done != true &&
            calls[start].time.board &&
            !calls[start].time.cancelled &&
            calls[end].time.alight &&
            !calls[end].time.cancelled &&
            calls[start].time.departure in (time - 5400)..(time + 3600) &&
            calls[end].time.arrival >= time - 90

    fun updated(obj: JSONObject): MapRun? {
        val line = obj.getJSONObject("line")
        val changes = obj.list("calls")
        if (
            obj.getString("ref") != key.ref ||
                obj.getString("day") != key.day ||
                line.getString("operator") != key.operator ||
                line.getString("id") != service.line.id ||
                obj.optString("platformKey") != platformKey ||
                calls.size != changes.size
        )
            return null
        val merged = ArrayList<Call>(changes.size)
        for ((i, x) in changes.withIndex()) {
            val old = calls[i]
            val stamp = ServiceTime(x)
            if (
                old.stop.stopId != x.getJSONObject("stop").getString("id") ||
                    stamp.scheduled != old.time.scheduled ||
                    stamp.plannedArrival != old.time.plannedArrival
            )
                return null
            merged.add(old.copy(time = stamp))
        }
        return copy(
            calls = merged,
            alerts = obj.alerts(),
            display = obj.optJSONObject("display")?.let(::RunDisplay),
        )
    }

    companion object {
        fun read(obj: JSONObject): MapRun {
            val points = obj.getJSONArray("path").points()
            val path = Path(points)
            val calls = obj.list("calls").map(::Call)
            val indices = obj.getJSONArray("offsets").ints()
            require(
                calls.size in 2..512 &&
                    calls.size == indices.size &&
                    indices.all { it in points.indices } &&
                    indices.zipWithNext().all { it.first <= it.second },
            )
            val d = obj.optJSONObject("display")
            val gaps =
                obj.optJSONArray("gaps")
                    ?.let { values ->
                        values.list { i ->
                            val gap = values.getJSONArray(i)
                            gap.getInt(0)..gap.getInt(1)
                        }
                    }
                    .orEmpty()
            return MapRun(
                PublicService.read(obj),
                calls,
                path,
                indices,
                obj.optString("platformKey"),
                obj.optBoolean("schematic"),
                gaps,
                d.tunnels(path.total),
                obj.alerts(),
                d?.let(::RunDisplay),
            )
        }
    }
}

internal data class RunDisplay(
    val at: Long,
    val index: Int?,
    val stopped: Boolean,
    val done: Boolean,
    val pending: Boolean,
    val waiting: Boolean,
    val offset: Double?,
    val motion: MapVehicle?,
) {
    constructor(
        v: JSONObject,
    ) : this(
        v.getLong("at"),
        v.numberOrNull("index")?.toInt(),
        v.optBoolean("stopped"),
        v.optBoolean("done"),
        v.optBoolean("pending"),
        v.optBoolean("waiting"),
        v.optDouble("offset", Double.NaN).takeIf(Double::isFinite),
        v.optJSONObject("motion")?.let(::MapVehicle),
    )

    fun current(time: Long) = time - at in -3..45

    fun stopLabel(time: Long): String? =
        when {
            !current(time) || done -> null
            pending || waiting -> tr("Départ")
            motion?.fresh(time.toDouble()) != true -> null
            !stopped -> tr("Prochain arrêt")
            motion.source == "gps" || motion.source == "network" -> tr("À l’arrêt")
            else -> tr("Arrêt estimé")
        }

    fun label(time: Long): String =
        when {
            !current(time) -> tr("Position indisponible")
            pending -> tr("Départ à confirmer")
            done -> tr("Course terminée")
            waiting -> tr("Départ prévu")
            motion?.fresh(time.toDouble()) != true -> tr("Position indisponible")
            motion.estimated(time.toDouble()) && motion.measured -> tr("Position estimée")
            motion.source == "gps" -> tr("Position transmise")
            motion.source == "network" -> tr("En direct")
            motion.source == "updated" -> tr("Position estimée")
            else -> tr("D’après les horaires")
        }
}

internal data class TrackLine(val path: List<Point>, val color: String, val kind: String = "") {
    constructor(
        v: JSONObject,
    ) : this(v.getJSONArray("path").points(), v.getString("color"), v.optString("kind"))
}

internal class MapArea(
    val stops: List<Place> = emptyList(),
    val vehicles: List<MapVehicle> = emptyList(),
    val tracks: List<TrackLine> = emptyList(),
    val alerts: List<Alert> = emptyList(),
) {
    constructor(
        v: JSONObject,
        prior: List<TrackLine>,
    ) : this(
        v.list("stops").map(Place::read),
        v.list("vehicles").map(::MapVehicle),
        v.optJSONArray("tracks")?.objects()?.map(::TrackLine) ?: prior,
        v.list("traffic").flatMap { it.alerts() },
    )
}

internal fun transitQuery(action: String, filter: MapFilter = MapFilter()): JSONObject =
    JSONObject()
        .put("action", action)
        .put("language", AppLanguages.phrases.language)
        .put("operator", filter.operator)
        .put("mode", filter.mode)
        .put("line", filter.line?.id)

internal suspend fun <T> transit(query: JSONObject, parse: (JSONObject) -> T): T =
    withContext(Dispatchers.IO) {
        parse(JSONObject(readPublic("/api/transit", 12_000_000, query).toString(Charsets.UTF_8)))
    }

internal suspend fun serviceRun(key: RunKey, prior: MapRun? = null): MapRun {
    if (prior?.key == key)
        transit(key.query(true), prior::updated)?.let {
            return it
        }
    return transit(key.query(false), MapRun::read).also { require(it.key == key) }
}

internal suspend fun places(query: String): List<Place> =
    withContext(Dispatchers.IO) {
        val data = readPublic("/api/search", 512000, JSONObject().put("query", query))
        JSONArray(data.toString(Charsets.UTF_8)).objects().map(Place::read)
    }

internal data class Pedestrian(
    val foot: Foot,
    val destination: Place,
    val distance: Int,
    val google: Boolean,
    val next: Leg?,
    val plannedStart: Long? = null,
)

internal suspend fun walking(
    start: Point,
    destination: Place,
    pace: String,
    google: Boolean,
    next: Leg? = null,
): Pedestrian =
    withContext(Dispatchers.IO) {
        require(start.inBelgium() && destination.point.inBelgium())
        val q =
            JSONObject()
                .put("origin", start.json())
                .put("points", JSONArray().put(destination.point.json()))
                .put("mode", "route")
                .put("googleMaps", google)
                .put("native", true)
                .put("pace", pace)
                .put("language", AppLanguages.phrases.language)
        val raw = JSONObject(readPublic("/api/walk", 1_800_000, q).toString(Charsets.UTF_8))
        val foot = requireNotNull(Plan.foot(raw))
        Pedestrian(
            foot,
            destination,
            raw.getDouble("distance").roundToInt(),
            raw.optString("source") == "google",
            next,
        )
    }

// A notification for an earlier trip, another day or a corrected exit
// must never advance a different itinerary.
internal fun Journey.nextLeg(finished: TransitRequest?): Int? {
    if (finished == null) return null
    val key = RunKey(finished.ref, finished.date.toString(), finished.operator)
    val index = legs.indexOfFirst {
        it.service.id == key &&
            it.start == finished.from &&
            it.end == finished.to &&
            it.from.stop.stopId == finished.first &&
            it.to.stop.stopId == finished.last
    }
    return if (index >= 0) index + 1 else null
}
