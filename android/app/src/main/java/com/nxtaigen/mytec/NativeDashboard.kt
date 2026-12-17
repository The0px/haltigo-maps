package com.nxtaigen.mytec

import android.os.SystemClock
import androidx.compose.runtime.*
import androidx.core.content.edit
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

internal val charleroiLines = listOf("M2", "M3", "M4")

internal enum class Page {
    HOME,
    SEARCH,
    FAVORITES,
    BOARD,
    LINE,
    VEHICLE,
    ROUTE,
    PLANNER,
    RESULTS,
    WALK,
    GUIDANCE,
    SETTINGS,
    ALERTS,
    FILTERS,
}

internal enum class Pick {
    TIMETABLE,
    FROM,
    TO,
    LINE,
}

internal enum class Sheet {
    COMPACT,
    PARTIAL,
    FULL,
}

internal enum class Follow {
    NONE,
    USER,
    HEADING,
    VEHICLE,
    GUIDE,
}

internal data class ViewTarget(
    val point: Point,
    val zoom: Float,
    val bounds: List<Point> = emptyList(),
    val bearing: Float = 0f,
    val tilt: Float? = null,
    val keepView: Boolean = false,
)

internal class SearchMatches(
    val stops: List<Place> = emptyList(),
    val lines: List<Line> = emptyList(),
    val addresses: List<Place> = emptyList(),
)

internal data class Access(val gps: Boolean, val motion: Boolean, val notifications: Boolean)

internal data class AppStatus(
    val phase: String,
    val percent: Int,
    val version: String,
    val message: String,
    val permitted: Boolean,
) {
    constructor(
        v: JSONObject,
    ) : this(
        v.optString("phase"),
        v.optInt("percent"),
        v.optString("version"),
        v.optString("message"),
        v.optBoolean("permitted"),
    )
}

internal data class Helpers(
    val network: Boolean,
    val radio: Boolean,
    val count: Int?,
    val receipt: RadioReceipt?,
    val ready: Boolean,
) {
    constructor(
        v: JSONObject,
        receipt: RadioReceipt?,
    ) : this(
        v.optBoolean("connected"),
        v.optBoolean("radio"),
        v.optInt("nearby", -1).takeIf { it >= 0 },
        receipt,
        v.optBoolean("ready"),
    )
}

internal fun mapRadius(zoom: Float) =
    when {
        zoom >= 15.5f -> 1400
        zoom >= 14f -> 3200
        zoom >= 12f -> 6300
        else -> 14500
    }

// Scoped to the native activity. The navigation service owns every ongoing
// trip independently, including while the screen is off or this UI is gone.
internal enum class Appearance(val key: String, val title: String) {
    SYSTEM("system", "Système"),
    LIGHT("light", "Clair"),
    DARK("dark", "Sombre");

    fun dark(systemDark: Boolean) = this == DARK || (this == SYSTEM && systemDark)

    companion object {
        fun read(key: String?) = entries.firstOrNull { it.key == key } ?: SYSTEM
    }
}

internal class NativeDashboard(val activity: MainActivity) {
    private val prefs = activity.prefs
    private val scope = activity.lifecycleScope
    private val limits by lazy {
        activity.assets.open("directions.json").bufferedReader().use {
            DirectionsBudget(JSONObject(it.readText()))
        }
    }

    private fun reserveWalk(): Boolean = runCatching {
        val key = "routeReservations"
        val state = limits.reserve(now(), prefs.getString(key, "[]") ?: "[]") ?: return false
        prefs.edit { putString(key, state) }
        true
    }
        .getOrDefault(false)

    val cities =
        activity.assets.open("cities.json").bufferedReader().use { HomeCity.read(it.readText()) }
    var language by mutableStateOf(AppLanguages.phrases.language)
        private set

    var city by
        mutableStateOf(
            cities.firstOrNull { it.id == prefs.getString("city", HomeCity.default(language)) }
                ?: cities.first(),
        )
        private set

    var welcomed by
        mutableStateOf(prefs.getBoolean("native.intro", false) || TripSession.plan != null)
        private set

    val guide =
        activity.assets.open("guide.json").bufferedReader().use {
            RiderGuide(JSONObject(it.readText()))
        }
    var help by mutableStateOf<HelpPage?>(null)
    var hasNews by mutableStateOf(guide.hasNews(welcomed, prefs.getString("news.edition", null)))
        private set

    fun readNews() {
        prefs.edit { putString("news.edition", guide.latest) }
        hasNews = false
    }

    fun openNews() {
        help = HelpPage.NEWS
        readNews()
    }

    var intro by mutableIntStateOf(0)
    var appearance by mutableStateOf(Appearance.read(prefs.getString("appearance", null)))
        private set

    fun chooseAppearance(value: Appearance) {
        appearance = value
        prefs.edit { putString("appearance", value.key) }
    }

    var roadTraffic by mutableStateOf(false)
    var buildings by mutableStateOf(prefs.getBoolean("buildings", true))
        private set

    var vehicles3d by mutableStateOf(prefs.getBoolean("fleet", true))
        private set

    var voice by mutableStateOf(prefs.getBoolean("voice", false))
        private set

    var sensors by mutableStateOf(prefs.getBoolean("sensors", true))
        private set

    var stops by mutableStateOf(prefs.getBoolean("stops", true))
        private set

    var pace by mutableStateOf(prefs.getString("pace", "normal") ?: "normal")
        private set

    val speed
        get() =
            when (pace) {
                "relaxed" -> 1.0
                "brisk" -> 1.6
                else -> 1.32
            }

    var margin by mutableIntStateOf(prefs.getInt("transfer", 60))
        private set

    var permissions by mutableStateOf(access())
        private set

    var appStatus by mutableStateOf(AppStatus(activity.updates.state()))
        private set

    var time by mutableLongStateOf(now())
        private set

    var accessTime by mutableStateOf<Long?>(null)
    var arriveBy by mutableStateOf(false)
    var boardTime by mutableStateOf<Long?>(null)
        private set

    val timestamp
        get() = accessTime ?: now()

    var filter by mutableStateOf(MapFilter())
        private set

    var pendingMetro by mutableStateOf<String?>(null)
        private set

    var metroFailed by mutableStateOf(false)
        private set

    private var metroJob: Job? = null
    private val metroLines = mutableMapOf<String, Line>()
    private var metroUpdated = -1L

    var page by mutableStateOf(Page.HOME)
        private set

    var sheet by mutableStateOf(Sheet.PARTIAL)

    private data class History(val page: Page, val sheet: Sheet)

    private val previous = ArrayDeque<History>()
    var canClose by mutableStateOf(false)
        private set

    var selection by mutableStateOf(Pick.TIMETABLE)
    var searchText by mutableStateOf("")
        private set

    var matches by mutableStateOf(SearchMatches())
        private set

    var target by mutableStateOf(ViewTarget(city.point, 15f), referentialEqualityPolicy())
        private set

    var tilt by mutableStateOf(prefs.getBoolean("tilt", true))
    var follow by mutableStateOf(Follow.NONE)
        private set

    var center = city.point
        private set

    var zoom = 15f
        private set

    var area by mutableStateOf(MapArea())
        private set

    var offline by mutableStateOf(false)
        private set

    var fix by mutableStateOf<Fix?>(null)
        private set

    var stars by
        mutableStateOf(
            runCatching {
                    JSONArray(prefs.getString("native.stars", "[]")).objects().map(Place::read)
                }
                .getOrDefault(emptyList()),
        )
        private set

    var board by mutableStateOf<Departures?>(null)
        private set

    var selectedStop by mutableStateOf<Place?>(null)
        private set

    var line by mutableStateOf<LineRoute?>(null)
        private set

    var branch by mutableIntStateOf(0)
    var run by mutableStateOf<MapRun?>(null)
        private set

    var nearbyServices by mutableStateOf<List<PublicService>>(emptyList())

    fun chooseVehicle(items: List<PublicService>) {
        if (items.size == 1) openRun(items.first().id) else nearbyServices = items
    }

    var selected by mutableStateOf<RunKey?>(null)
        private set

    var from by mutableStateOf<Place?>(null)
        private set

    var useGPS by mutableStateOf(false)
        private set

    var to by mutableStateOf<Place?>(null)
        private set

    val origin
        get() = if (useGPS) fix?.let { Place(tr("Ma position"), it.point) } else from

    val offersDirectWalk: Boolean
        get() {
            val start = origin ?: return false
            val end = to ?: return false
            return start.point.distance(end.point) <= 15000
        }

    var routes by mutableStateOf(emptyList<Journey>())
        private set

    var route by mutableStateOf<Journey?>(null)
        private set

    var routeIndex by mutableIntStateOf(0)
        private set

    var pedestrian by mutableStateOf<Pedestrian?>(null)
        private set

    var boarding by mutableIntStateOf(0)
    var alighting by mutableIntStateOf(0)
    var busy by mutableStateOf(false)
        private set

    var problem by mutableStateOf<String?>(null)
        private set

    var plan by mutableStateOf<Plan?>(null)
        private set

    var frame by mutableStateOf<Frame?>(null)
        private set

    var helpers by mutableStateOf<Helpers?>(null)
        private set

    // A one-ride opt-in lives in this session only, never in the app preferences.
    var shareNextRide by mutableStateOf(false)
        private set

    fun participate(enabled: Boolean) {
        val current = frame?.takeIf { it.canShare }?.ride
        if (current == null) {
            shareNextRide = enabled
        } else if (activity.enableSharing(current, enabled)) {
            shareNextRide = false
        }
    }

    private fun shareOnBoarding() {
        val current = frame?.takeIf { it.canShare }?.ride ?: return
        if (!shareNextRide || !visible) return
        if (helpers != null) {
            shareNextRide = false
            return
        }
        // Consume before calling the service. It can synchronously publish a new frame.
        shareNextRide = false
        if (!activity.enableSharing(current, true)) shareNextRide = true
    }

    val inTunnel
        get() =
            when (page) {
                Page.GUIDANCE -> frame?.tunnel == true
                Page.VEHICLE -> run?.inTunnel(time) == true
                else -> false
            }

    val alerts
        get() =
            (run?.alerts.orEmpty() +
                    board?.alerts.orEmpty() +
                    line?.alerts.orEmpty() +
                    route?.alerts.orEmpty() +
                    area.alerts)
                .distinct()

    private var phone: PhoneSensors? = null
    private var visible = false
    private var disposed = false
    private var clockJob: Job? = null
    private var areaJob: Job? = null
    private var fetchingAt: Point? = null
    private var fetchingRadius = 0
    private var action: Job? = null
    private var tripJob: Job? = null
    private var boardJob: Job? = null
    private var areaPoint by mutableStateOf<Point?>(null)
    val loadingArea: Boolean
        get() = areaPoint == null && !offline

    private var requestedRadius = 0
    private var lastArea = 0L
    private var lastTrip = 0L
    private var lastBoard = 0L
    private var resolving: TransitRequest? = null
    private var awaitingGPS: Follow? = null
    private var gestures = 0L

    fun mapGesture() {
        awaitingGPS = null
        gestures++
    }

    var travelCourse by mutableStateOf<Pair<Double, Long>?>(null)
        private set

    private var headingStart: Fix? = null

    init {
        stars.forEach { stop ->
            val saved = readBoard(stop.id)
            if (saved != null && time - saved.optLong("at") !in 0L..86400L)
                prefs.edit { remove("native.board." + stop.id) }
        }
    }

    private fun access() = Access(activity.canLocate(), activity.canDetect(), activity.canNotify())

    fun chooseLanguage(code: String) {
        AppLanguages.choose(activity, code)
        refreshSession()
        if (!welcomed) {
            chooseCity(cities.firstOrNull { it.id == HomeCity.default(code) } ?: cities.first())
        }
    }

    fun chooseCity(value: HomeCity) {
        city = value
        prefs.edit { putString("city", value.id) }
        center = value.point
        zoom = 15f
        if (welcomed) {
            home()
            chooseFilter(MapFilter())
            focus(value.point, 15f)
        }
    }

    fun completeIntro() {
        prefs.edit {
            putBoolean("native.intro", true)
            putString("news.edition", guide.latest)
        }
        hasNews = false
        welcomed = true
        focus(city.point, 15f)
        refreshSession()
        refreshArea()
    }

    fun setOption(name: String, enabled: Boolean) {
        when (name) {
            "buildings" -> buildings = enabled
            "fleet" -> vehicles3d = enabled
            "voice" -> voice = enabled
            "sensors" -> sensors = enabled
            "stops" -> stops = enabled
            "tilt" -> tilt = enabled
            else -> return
        }
        prefs.edit { putBoolean(name, enabled) }
        if (name in setOf("voice", "sensors", "stops")) TripSession.active?.onPreferencesChanged()
    }

    fun pace(value: String) {
        pace = value
        prefs.edit { putString("pace", value) }
    }

    fun margin(seconds: Int) {
        margin = seconds
        prefs.edit { putInt("transfer", seconds) }
    }

    fun schedule(whenTo: Long?, arrival: Boolean) {
        if (page == Page.BOARD) {
            boardTime = whenTo
            reloadBoard(true)
            return
        }
        accessTime = whenTo
        arriveBy = arrival && whenTo != null
        if (page == Page.RESULTS) planRoutes()
    }

    fun foreground(start: Boolean) {
        visible = start
        clockJob?.cancel()
        if (!start) {
            phone?.close()
            phone = null
            areaJob?.cancel()
            tripJob?.cancel()
            boardJob?.cancel()
            return
        }
        refreshSession()
        clockJob = scope.launch {
            while (isActive) {
                time = now()
                if (welcomed) {
                    phone?.check()
                    updateLocation()
                    val at = SystemClock.elapsedRealtime()
                    if (lastArea == 0L || at - lastArea >= 5000) refreshArea()
                    if ((page == Page.VEHICLE || plan != null) && at - lastTrip >= 5000)
                        refreshRun()
                    if (page == Page.BOARD && boardTime == null && at - lastBoard >= 10000)
                        reloadBoard(false)
                }
                delay(1000)
            }
        }
    }

    fun refreshSession() {
        if (disposed || !visible) return
        permissions = access()
        appStatus = AppStatus(activity.updates.state())
        val lang = AppLanguages.phrases.language
        if (lang != language) {
            language = lang
            metroJob?.cancel()
            metroLines.clear()
            metroUpdated = -1L
            if (welcomed) {
                if (plan == null) home()
                invalidateArea()
            }
        }
        val starting = plan == null && TripSession.plan != null
        val stopped = plan != null && TripSession.plan == null
        val completed = plan?.transit?.takeIf { stopped && frame?.stage == Stage.DONE }
        plan = TripSession.plan
        frame = TripSession.frame
        helpers =
            TripSession.active?.let { active ->
                active.sharingState?.let { Helpers(it, active.receipt) }
            }
        if (starting) showCurrent()
        shareOnBoarding()
        if (stopped) {
            shareNextRide = false
            val journey = route
            val resume = journey?.nextLeg(completed)
            if (journey != null && resume != null) {
                val walk = journey.link(resume, origin, to) != null
                if (resume < journey.legs.size || walk) {
                    previous.clear()
                    page = Page.HOME
                    selected = null
                    run = null
                    openRoute(journey, resume)
                } else home()
            } else if (page == Page.GUIDANCE) home()
            else previous.removeAll { it.page == Page.GUIDANCE }
        }
        val need = plan == null && permissions.gps && welcomed
        if (need && phone == null) {
            phone = PhoneSensors(activity, navigation = false) { updateLocation() }
            phone?.start()
        } else if (!need && phone != null) {
            phone?.close()
            phone = null
        }
        updateLocation()
    }

    private fun updateLocation() {
        val raw = TripSession.active?.fix ?: phone?.fix
        fix = raw?.takeIf { it.usable(now()) && it.point.inBelgium() }
        val latest = fix
        if (latest == null) {
            travelCourse = null
            headingStart = null
        } else {
            val course = travelBearing(headingStart, latest)
            if (course != null) travelCourse = course to latest.time
            if (
                headingStart == null ||
                    course != null ||
                    latest.time - (headingStart?.time ?: 0) > 9
            )
                headingStart = latest
            awaitingGPS?.let { locate(it) }
        }
    }

    fun dispose() {
        disposed = true
        metroJob?.cancel()
        foreground(false)
        cancelAction()
    }

    val mainTab: Page?
        get() {
            if (plan != null || page != Page.HOME && previous.lastOrNull()?.page != Page.HOME)
                return null
            return when (page) {
                Page.HOME,
                Page.FAVORITES,
                Page.FILTERS -> page
                Page.SEARCH -> page.takeIf { selection == Pick.TIMETABLE }
                else -> null
            }
        }

    fun openTab(next: Page) {
        if (next == mainTab) {
            sheet =
                if (next == Page.HOME && sheet == Sheet.PARTIAL) Sheet.FULL
                else if (next == Page.HOME) Sheet.PARTIAL else Sheet.FULL
            return
        }
        // Switching sections must not turn Android Back into a stack of tabs.
        if (page != Page.HOME) back()
        when (next) {
            Page.SEARCH -> choose(Pick.TIMETABLE)
            Page.FAVORITES,
            Page.FILTERS -> show(next)
            else -> sheet = Sheet.PARTIAL
        }
    }

    fun show(page: Page, size: Sheet = Sheet.FULL) {
        cancelAction()
        if (page != this.page) {
            if (previous.size >= 16) previous.removeFirst()
            previous.addLast(History(this.page, sheet))
        }
        canClose = previous.size > 1
        if (page != Page.VEHICLE && page != Page.GUIDANCE) unfollow()
        this.page = page
        if (page == Page.FILTERS) prepareMetroLines()
        sheet = size
    }

    private fun cancelAction() {
        pendingMetro = null
        metroFailed = false
        action?.cancel()
        resolving = null
        busy = false
        problem = null
    }

    fun back() {
        if (!welcomed) {
            intro = (intro - 1).coerceAtLeast(0)
            return
        }
        if (page == Page.HOME) {
            sheet = Sheet.COMPACT
            return
        }
        if (page == Page.GUIDANCE && sheet == Sheet.FULL) {
            sheet = Sheet.PARTIAL
            return
        }
        cancelAction()
        unfollow()
        val previousPage = previous.removeLastOrNull()
        page = previousPage?.page ?: Page.HOME
        sheet = previousPage?.sheet ?: Sheet.PARTIAL
        canClose = previous.size > 1
        when (page) {
            Page.VEHICLE -> {
                if (run == null && selected != null) refreshRun() else followVehicle()
            }
            Page.BOARD -> {
                selectedStop?.let { focus(it.point, 17.6f) }
                reloadBoard(false)
            }
            Page.ROUTE -> route?.let { fit(it.overview(routeIndex, origin, to)) }
            Page.GUIDANCE -> follow = Follow.GUIDE
            Page.HOME -> home()
            else -> Unit
        }
    }

    fun home() {
        if (plan != null) {
            showCurrent()
            return
        }
        previous.clear()
        canClose = false
        boardTime = null
        boardJob?.cancel()
        tripJob?.cancel()
        cancelAction()
        unfollow()
        page = Page.HOME
        sheet = Sheet.PARTIAL
        selected = null
        selectedStop = null
        run = null
        line = null
        board = null
        searchText = ""
        matches = SearchMatches()
        if (plan == null) {
            pedestrian = null
            route = null
        }
    }

    fun viewport(point: Point, level: Float) {
        center = point
        zoom = level
        if (
            areaPoint == null ||
                requestedRadius != mapRadius(level) ||
                areaPoint!!.distance(center) > requestedRadius * 0.34
        )
            refreshArea()
    }

    fun focus(point: Point, level: Float = 17f, bearing: Float = 0f, tilt: Float? = null) {
        unfollow()
        target = ViewTarget(point, level, bearing = bearing, tilt = tilt)
    }

    fun fit(points: List<Point>) {
        if (points.isEmpty()) return
        unfollow()
        target = ViewTarget(points.first(), 16f, points)
    }

    fun locate(mode: Follow = if (follow == Follow.HEADING) Follow.HEADING else Follow.USER) {
        if (!permissions.gps) {
            activity.requestLocation { granted ->
                if (granted) {
                    refreshSession()
                    locate(mode)
                }
            }
            return
        }
        val point = fix?.point
        awaitingGPS = if (point == null) mode else null
        if (point == null) {
            activity.toast(tr("Recherche du signal GPS…"))
            return
        }
        if (sheet == Sheet.FULL) sheet = Sheet.PARTIAL
        if (follow != Follow.USER && follow != Follow.HEADING) {
            target = ViewTarget(point, maxOf(zoom, if (mode == Follow.HEADING) 16f else 17f))
        }
        follow = mode
    }

    fun unfollow() {
        awaitingGPS = null
        follow = Follow.NONE
    }

    fun chooseFilter(value: MapFilter) {
        pendingMetro = null
        metroFailed = false
        if (filter == value) return
        filter = value
        invalidateArea(keepMap = true)
    }

    private fun prepareMetroLines() {
        if (city.id != "charleroi" || metroJob?.isActive == true) return
        val now = SystemClock.elapsedRealtime()
        val fresh = metroUpdated >= 0 && now - metroUpdated < 900_000L
        if (!fresh) metroLines.clear()
        for (vehicle in area.vehicles) {
            val line = vehicle.service.line
            if (line.operator == "tec" && line.mode == "metro") metroLines[line.name] = line
        }
        if (charleroiLines.all { it in metroLines }) {
            if (!fresh) metroUpdated = now
            return
        }
        val q =
            transitQuery("search", MapFilter("tec", "metro"))
                .put("near", city.point.json())
                .put("query", "M")
        // The entire selector shares one request. It never uses the page loading row.
        metroJob = scope.launch {
            val lines =
                try {
                    transit(q) { it.list("lines").map(::Line) }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    emptyList()
                }
            ensureActive()
            for (line in lines) {
                if (line.operator == "tec" && line.mode == "metro") metroLines[line.name] = line
            }
            metroUpdated = SystemClock.elapsedRealtime()
            resolveMetro(finished = true)
        }
    }

    private val showsLineChoices: Boolean
        get() = page == Page.FILTERS || page == Page.PLANNER || page == Page.HOME

    fun pickMetro(name: String) {
        if (!showsLineChoices || name !in charleroiLines) return
        if (filter.line?.name == name && pendingMetro == null) {
            chooseFilter(filter.copy(line = null))
            return
        }
        metroFailed = false
        pendingMetro = name
        prepareMetroLines()
        resolveMetro(finished = false)
    }

    private fun resolveMetro(finished: Boolean) {
        val name = pendingMetro ?: return
        if (!showsLineChoices) return
        val line = metroLines[name]
        if (line != null) chooseFilter(filter.line(line))
        else if (finished) {
            pendingMetro = null
            metroFailed = true
        }
    }

    private fun invalidateArea(keepMap: Boolean = false) {
        areaJob?.cancel()
        areaPoint = null
        if (!keepMap) area = MapArea()
        lastArea = 0L
        refreshArea()
    }

    private fun refreshArea() {
        if (!visible || !welcomed) return
        val radius = mapRadius(zoom)
        val point = center.coarse()
        if (areaJob?.isActive == true) {
            if (radius == fetchingRadius && (fetchingAt?.distance(point) ?: 0.0) < radius * 0.34)
                return
            areaJob?.cancel()
        }
        fetchingAt = point
        fetchingRadius = radius
        val tracks =
            areaPoint?.let { it.distance(point) > radius * 0.34 } != false ||
                requestedRadius != radius
        val prior = area.tracks
        val q =
            transitQuery("area", filter)
                .put("center", point.json())
                .put("radius", radius)
                .put("native", true)
                .put("tracks", tracks)
        lastArea = SystemClock.elapsedRealtime()
        areaJob = scope.launch {
            try {
                val refreshed = transit(q) { MapArea(it, prior) }
                ensureActive()
                if (mapRadius(zoom) != radius || center.distance(point) > radius * 0.4) {
                    lastArea = 0L
                    return@launch
                }
                area = refreshed
                if (tracks) {
                    areaPoint = point
                    requestedRadius = radius
                }
                offline = false
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (isActive) {
                    if (areaPoint == null) area = MapArea()
                    offline = true
                }
            }
        }
    }

    private fun request(error: String, block: suspend () -> Unit) {
        cancelAction()
        busy = true
        action = scope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                problem = error
            } finally {
                if (isActive) busy = false
            }
        }
    }

    fun choose(field: Pick) {
        selection = field
        searchText = ""
        matches = SearchMatches()
        show(Page.SEARCH)
    }

    fun lookup(value: String) {
        searchText = value.take(120)
        cancelAction()
        matches = SearchMatches()
        val input = searchText.trim()
        if (input.isEmpty()) return
        val q =
            transitQuery("search", filter.forSearch(selection))
                .put("query", input)
                .put("near", center.coarse().json())
        val endpoint = selection == Pick.FROM || selection == Pick.TO
        if (endpoint) {
            q.put("stopsOnly", true)
            filter.line?.let { q.put("preferredLine", it.id) }
        }
        val geocode = endpoint && input.length >= 3
        request(tr("Recherche indisponible")) {
            delay(340)
            coroutineScope {
                val addresses = async {
                    if (geocode) runCatching { places(input) }.getOrNull().orEmpty()
                    else emptyList()
                }
                val results =
                    transit(q) {
                        SearchMatches(
                            it.list("stops").map(Place::read),
                            it.list("lines").map(::Line),
                        )
                    }
                matches = results
                val extra = addresses.await()
                ensureActive()
                matches = SearchMatches(results.stops, results.lines, extra)
            }
        }
    }

    fun pick(place: Place) {
        if (page == Page.SEARCH) back()
        when (selection) {
            Pick.FROM -> chooseFrom(place)
            Pick.TO -> chooseTo(place)
            else -> openBoard(place)
        }
    }

    fun chooseFrom(place: Place) {
        useGPS = false
        from = place
        planner()
    }

    fun chooseTo(place: Place) {
        to = place
        if (from == null && fix != null) useGPS = true
        planner()
    }

    fun planner() {
        if (plan != null) {
            showCurrent()
            return
        }
        if (page != Page.PLANNER) show(Page.PLANNER)
    }

    fun fromGPS() {
        if (page == Page.SEARCH) back()
        planner()
        from = null
        useGPS = true
        if (!permissions.gps)
            activity.requestLocation { granted ->
                refreshSession()
                if (!granted) useGPS = false
            }
    }

    fun swap() {
        val first = origin
        if (useGPS && first == null) {
            problem = tr("Recherche du signal GPS…")
            return
        }
        from = to
        to = first
        useGPS = false
    }

    private fun readBoard(id: String) = runCatching {
        prefs.getString("native.board." + id, null)?.let(::JSONObject)
    }
        .getOrNull()

    private fun store(data: Departures) {
        if (
            data.offline ||
                filter != MapFilter() ||
                boardTime != null ||
                stars.none { it.id == data.stop.id }
        )
            return
        val bytes = data.stored(now()).put("language", language).toString()
        prefs.edit { putString("native.board." + data.stop.id, bytes) }
    }

    private fun cachedBoard(place: Place): Departures? = runCatching {
        if (stars.none { it.id == place.id }) return null
        val data = readBoard(place.id) ?: return null
        if (now() - data.getLong("at") !in 0L..86400L || data.optString("language") != language)
            return null
        val rows =
            data.list("departures").map(::Departure).filter {
                filter.supports(it.service.line) && it.time.scheduled >= (boardTime ?: now())
            }
        if (rows.isEmpty()) return null
        Departures(place, rows, offline = true)
    }
        .getOrNull()

    fun star(place: Place) {
        if (place.stopId == null || place.operator == null) return
        val remove = stars.any { it.id == place.id }
        stars = if (remove) stars.filterNot { it.id == place.id } else stars + place
        prefs.edit {
            putString("native.stars", JSONArray(stars.map { it.stored() }).toString())
            if (remove) remove("native.board." + place.id)
        }
        if (!remove && board?.stop?.id == place.id) board?.let(::store)
    }

    fun openBoard(stop: Place) {
        if (plan != null) {
            showCurrent()
            return
        }
        if (stop.stopId == null) return
        if (page != Page.BOARD) boardTime = null
        selectedStop = stop
        board = null
        show(Page.BOARD, Sheet.PARTIAL)
        focus(stop.point, 17.6f)
        reloadBoard(true)
    }

    fun reloadBoard(force: Boolean) {
        val place = selectedStop ?: return
        if (boardJob?.isActive == true && !force) return
        boardJob?.cancel()
        lastBoard = SystemClock.elapsedRealtime()
        val q =
            transitQuery("board", filter)
                .put("stop", place.stopId)
                .put("at", boardTime ?: now())
                .put("traffic", boardTime == null)
        if (force) {
            busy = true
            problem = null
        }
        boardJob = scope.launch {
            try {
                board = transit(q, ::Departures)
                board?.let(::store)
                if (page == Page.BOARD) problem = null
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                board = cachedBoard(place)
                if (board == null && page == Page.BOARD) problem = tr("Horaires indisponibles")
            } finally {
                if (force && isActive && page == Page.BOARD) busy = false
            }
        }
    }

    fun selectLine(value: Line) {
        if (page == Page.SEARCH) {
            back()
            if (selection == Pick.LINE) {
                chooseFilter(filter.line(value))
                if (page == Page.HOME) sheet = Sheet.FULL
                return
            }
        }
        line = null
        show(Page.LINE, Sheet.PARTIAL)
        val q = transitQuery("line").put("line", value.id).put("at", timestamp)
        request(tr("Horaires indisponibles")) {
            line = transit(q) { LineRoute(value, it) }
            branch = 0
            line?.variants?.firstOrNull()?.let { fit(it.path) }
        }
    }

    fun applyLine(value: Line) {
        chooseFilter(filter.line(value))
        if (previous.any { it.page == Page.PLANNER }) {
            while (previous.isNotEmpty() && page != Page.PLANNER) back()
        } else home()
    }

    fun planRoutes() {
        if (pendingMetro != null) return
        val start = origin
        val end = to
        if (start == null || end == null) {
            problem =
                if (useGPS && start == null) tr("Recherche du signal GPS…")
                else tr("Choisis le départ et l’arrivée.")
            return
        }
        val q =
            transitQuery("plan", filter)
                .put("from", start.endpoint())
                .put("to", end.endpoint())
                .put("at", timestamp)
                .put("arriveBy", arriveBy)
                .put("margin", margin)
                .put("speed", speed)
        request(tr("Trajet indisponible")) {
            routes =
                transit(q) {
                    it.list("journeys").map(::Journey).filter { result -> result.legs.isNotEmpty() }
                }
            show(Page.RESULTS)
        }
    }

    fun openRoute(item: Journey, index: Int = 0) {
        show(Page.ROUTE, Sheet.PARTIAL)
        route = item
        routeIndex = index
        pedestrian = null
        fit(item.overview(index, origin, to))
        val links = (index..item.legs.size).mapNotNull { item.link(it, origin, to) }
        if (links.isNotEmpty())
            request(tr("Trajet indisponible")) {
                for (link in links) {
                    currentCoroutineContext().ensureActive()
                    try {
                        val foot =
                            route?.path(link.start, link.end)
                                ?: walking(
                                    link.start.point,
                                    link.end,
                                    pace,
                                    !link.measured && reserveWalk(),
                                    link.next,
                                )
                        currentCoroutineContext().ensureActive()
                        route = route?.let { it.copy(paths = it.paths + (link.index to foot)) }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        problem =
                            tr(
                                "Les temps de marche sont estimés. Vérifie les correspondances sur place.",
                            )
                    }
                }
            }
    }

    fun continueRoute() {
        val journey = route ?: return
        val link = journey.link(routeIndex, origin, to)
        val leg = journey.legs.getOrNull(routeIndex)
        when {
            link != null -> openWalk(link)
            leg != null -> openRun(leg.service.id, leg.start, leg)
            else -> home()
        }
    }

    fun openWalk(link: FootLink? = null) {
        val start = link?.start ?: origin
        val end = link?.end ?: to
        val next = link?.next
        if (start == null || end == null) {
            problem =
                if (useGPS && start == null) tr("Recherche du signal GPS…")
                else tr("Choisis le départ et l’arrivée.")
            return
        }
        request(tr("Trajet indisponible")) {
            val known = route?.takeIf { page == Page.ROUTE }?.path(start, end)
            val path =
                known?.copy(destination = end, next = next)
                    ?: walking(
                        start.point,
                        end,
                        pace,
                        link?.measured != true && reserveWalk(),
                        next,
                    )
            pedestrian =
                if (link == null) path
                else path.copy(plannedStart = route?.walkStart(link.index, path.foot.duration))
            show(Page.WALK, Sheet.PARTIAL)
            fit(path.foot.path.points)
        }
    }

    fun openRun(id: RunKey, start: Int? = null, leg: Leg? = null) {
        if (plan != null) {
            showCurrent()
            return
        }
        tripJob?.cancel()
        run = null
        selected = id
        unfollow()
        val startingGesture = gestures
        show(Page.VEHICLE, Sheet.PARTIAL)
        lastTrip = SystemClock.elapsedRealtime()
        request(tr("Horaires indisponibles")) {
            val result = serviceRun(id)
            if (leg != null && !result.accepts(leg)) {
                problem = tr("Les horaires ont changé. Relance la recherche.")
                return@request
            }
            run = result
            val suggested =
                (result.display?.index ?: 0) - if (result.display?.stopped == true) 0 else 1
            boarding = (leg?.start ?: start ?: suggested).coerceIn(0, result.calls.lastIndex - 1)
            alighting =
                leg?.end
                    ?: result.calls
                        .indexOfLast { it.time.alight && !it.time.cancelled }
                        .coerceAtLeast(boarding + 1)
            // The rider may already have panned while this request was in flight.
            if (startingGesture != gestures) return@request
            if (result.display?.motion != null) followVehicle()
            else if (start != null && start in result.calls.indices)
                focus(result.calls[start].stop.point, 17.8f)
            else fit(result.path.points)
        }
    }

    private fun refreshRun() {
        if (tripJob?.isActive == true || action?.isActive == true) return
        val id = selected ?: return
        val prior = run
        lastTrip = SystemClock.elapsedRealtime()
        tripJob = scope.launch {
            try {
                val result = serviceRun(id, prior)
                if (id == selected && (prior == null || prior.key == result.key)) {
                    if (
                        prior != null &&
                            (result.calls.size != prior.calls.size ||
                                result.calls.indices.any {
                                    result.calls[it].stop.id != prior.calls[it].stop.id
                                })
                    ) {
                        problem = tr("Les horaires ont changé. Relance la recherche.")
                        return@launch
                    }
                    run = result
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                offline = true
            }
        }
    }

    fun followVehicle(compact: Boolean = false) {
        val trip = run ?: return
        val current = trip.display?.motion?.pose(System.currentTimeMillis() / 1000.0)
        if (current == null) return
        awaitingGPS = null
        if (compact) sheet = Sheet.COMPACT
        if (follow == Follow.VEHICLE) return
        follow = Follow.VEHICLE
        target =
            ViewTarget(
                current.point,
                if (compact && zoom >= 15.5f) zoom else 17.8f,
                tilt = if (tilt) 46f else 0f,
                keepView = compact && zoom >= 15.5f,
            )
    }

    fun showCurrent() {
        val current = TripSession.plan ?: return
        val info = current.transit
        selected = info?.let { RunKey(it.ref, it.date.toString(), it.operator) }
        if (run?.key != selected) run = null
        if (page != Page.GUIDANCE) {
            previous.clear()
            show(Page.GUIDANCE, Sheet.PARTIAL)
        }
        follow = Follow.GUIDE
        val active = TripSession.frame
        val ride = RidePresentation.initialPose(current, active)
        val foot =
            if (active?.stage == Stage.WALK && active.ride == null && current.after != null)
                current.after.path
            else current.before?.path
        val position = ride?.point ?: fix?.point ?: foot?.points?.firstOrNull() ?: return
        val pose = ride ?: MapPose(position, foot, 0.0)
        target =
            ViewTarget(
                position,
                18f,
                bearing = pose.heading()?.toFloat() ?: 0f,
                tilt = 57f,
            )
        refreshRun()
    }

    fun startWalk(p: Pedestrian) {
        val next = p.next
        if (next != null) {
            beginRide(
                next.service.id,
                next.start,
                next.end,
                next.from.stop.id,
                next.to.stop.id,
                false,
                p.foot,
            )
        } else {
            activity.begin(
                Plan(emptyList(), before = p.foot, deadline = accessTime.takeIf { arriveBy }),
                false,
            )
        }
    }

    fun startRide(trip: MapRun, aboard: Boolean) {
        if (!trip.canBoard(boarding, alighting, now())) return
        beginRide(
            trip.key,
            boarding,
            alighting,
            trip.calls[boarding].stop.id,
            trip.calls[alighting].stop.id,
            aboard,
        )
    }

    private fun beginRide(
        key: RunKey,
        start: Int,
        end: Int,
        first: String,
        last: String,
        aboard: Boolean,
        walk: Foot? = null,
    ) {
        if (resolving != null || TripSession.plan != null) return
        val query =
            TransitRequest(
                key.operator,
                key.ref,
                java.time.LocalDate.parse(key.day),
                start,
                end,
                first,
                last,
            )
        resolving = query
        busy = true
        activity.repo.resolveRun(query) { ready ->
            if (resolving !== query || disposed) return@resolveRun
            resolving = null
            busy = false
            if (!activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
                return@resolveRun
            if (ready == null || !ready.canStart(now())) {
                problem = tr("Départ indisponible. Vérifie la connexion et les horaires.")
            } else {
                val lastLeg = route?.legs?.lastOrNull()
                val deadline = accessTime.takeIf {
                    arriveBy && (lastLeg == null || lastLeg.service.id == key)
                }
                activity.begin(ready.copy(before = walk, deadline = deadline), aboard)
            }
        }
    }

    fun endJourney() {
        shareNextRide = false
        activity.handle(JSONObject().put("type", "stop"), "")
        refreshSession()
    }
}
