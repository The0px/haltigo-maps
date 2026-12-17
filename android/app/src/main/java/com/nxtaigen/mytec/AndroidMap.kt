package com.nxtaigen.mytec

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import android.view.Surface
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.graphics.createBitmap
import androidx.core.graphics.toColorInt
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.google.android.gms.maps.*
import com.google.android.gms.maps.model.*
import kotlin.math.*

private fun Point.location() = LatLng(lat, lon)

private fun LatLng.point() = Point(longitude, latitude)

private fun tint(color: String) = runCatching {
    color.toColorInt()
}
    .getOrDefault(0xff1962c8.toInt())

@Composable
internal fun TransportMap(
    model: NativeDashboard,
    top: Int,
    bottom: Int,
    modifier: Modifier,
    tools: () -> Rect?,
) {
    val night = usesNightPalette()
    val camera = remember(model) { MapCamera() }
    // The Maps renderer retains the density used to convert padding to
    // pixels. Rebuild only this view if the inner and outer screens differ.
    // Zoom, theme, sheet changes and ordinary folds reuse the same renderer.
    key(LocalDensity.current.density) {
        AndroidView(
            factory = { NativeMapView(model, camera) },
            modifier = modifier,
            onRelease = NativeMapView::close,
            update = { it.render(top, bottom, night, tools()) },
        )
    }
}

private const val BROWSING_ZOOM = 8.7f

private class MapCamera {
    var position: CameraPosition? = null
    var request: ViewTarget? = null
}

// Created by the Compose factory with its owner. No XML inflation.
@SuppressLint("ViewConstructor")
private class NativeMapView(private val model: NativeDashboard, private val saved: MapCamera) :
    FrameLayout(model.activity),
    DefaultLifecycleObserver,
    GoogleMap.OnCameraMoveStartedListener,
    SensorEventListener {
    private val dp = context.resources.displayMetrics.density
    private var restored = saved.position?.takeIf { saved.request === model.target }
    private var zoomFloor = min(BROWSING_ZOOM, restored?.zoom ?: BROWSING_ZOOM)
    private val tiles =
        MapView(
            context,
            GoogleMapOptions()
                .camera(
                    restored
                        ?: CameraPosition.Builder()
                            .target(model.target.point.location())
                            .zoom(model.target.zoom)
                            .tilt(if (model.tilt) 46f else 0f)
                            .build(),
                )
                .compassEnabled(false)
                .mapToolbarEnabled(false)
                .zoomControlsEnabled(false)
                .minZoomPreference(zoomFloor)
                .maxZoomPreference(21f),
        )
    private val cars = VehicleLayer(context)
    // SDK markers and the 3D surface can be one camera frame apart. The
    // single followed vehicle gets a badge in the same screen coordinates
    // as its model. Keep normal map markers for groups and the flat view.
    private val focusBadge =
        ImageView(context).apply {
            visibility = INVISIBLE
            setOnClickListener { (tag as? Hit)?.let { model.chooseVehicle(it.services) } }
        }
    private var focusKey: String? = null
    private var focusImage: Bitmap? = null
    private var map: GoogleMap? = null
    private var destroyed = false
    private var visible = false
    private var framePending = false
    private var frameTime = 0L
    private val pan = FollowMotion()
    private var animationSequence = 0
    private var touching = false
    private var animating = false
    private var request: ViewTarget? = restored?.let { model.target }
    private var automaticOverview = false
    private var pendingBounds: ViewTarget? = null
    private var startGesture: CameraPosition? = null
    private var top = 0
    private var bottom = 0
    private var detailed = false
    private var ground: GroundLens? = null
    private var currentTilt = model.tilt
    private var lastBuildings: Boolean? = null
    private var systemNight = false
    private var appliedStyle: MapStyleOptions? = null

    private fun style(name: String) =
        MapStyleOptions(context.assets.open(name).bufferedReader().use { it.readText() })

    private val streetStyle by lazy { style("maps.json") }
    private val nightStyle by lazy { style("night.json") }
    private val tunnelStyle by lazy { style("tunnel.json") }
    private val sensors by lazy { context.getSystemService(SensorManager::class.java) }
    private val instruments by lazy { RideInstruments(sensors) }
    private var compass = false
    private var heading: Double? = null
    private var compassAt = 0L
    private var byCourse = false
    private var declination = 0.0
    private var lastField: Point? = null
    private val compassSensor by lazy {
        sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
            ?: sensors.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR)
    }
    private val matrix = FloatArray(9)
    private val rotated = FloatArray(9)
    private val rotation = BearingMotion()
    private var axesRotation = -1
    private var axisX = SensorManager.AXIS_X
    private var axisY = SensorManager.AXIS_Y
    private val lines = mutableListOf<Polyline>()
    private val footPins = mutableListOf<Marker>()

    private data class Pin(
        val marker: Marker,
        val stop: Place,
        val named: Boolean,
        var anchor: Float,
    )

    private class Badge(
        val marker: Marker,
        var point: Point,
        var text: String,
        var lift: Float,
        var anchor: Float,
        var services: List<PublicService>,
    )

    private val stops = mutableMapOf<String, Pin>()
    private val labels = linkedMapOf<RunKey, Badge>()
    private val animation = VehiclePresentation()
    private val rideMotion = RidePresentation()
    private var aboardSymbol: RideModel? = null
    private var presented: List<MapVehicle>? = null
    private var lastCameraDraw = 0L
    private var delayed = false
    private val previousLeads = HashSet<RunKey>()
    private val styles =
        object : LinkedHashMap<String, BitmapDescriptor>(100, 0.75f, true) {
            override fun removeEldestEntry(
                eldest: MutableMap.MutableEntry<String, BitmapDescriptor>?,
            ) = size > 200
        }
    private var me: Marker? = null
    private var accuracy: Circle? = null
    private var fresh: Fix? = null
    private val location = LocationPresentation()
    private var shownLocation: Point? = null
    private var lineKey: List<Any?>? = null
    private var stopKey: List<Any?>? = null
    private var toolFrame: Rect? = null
    private var localTools: Rect? = null
    private val mapOrigin = IntArray(2)
    private var fleet: List<MapVehicle> = emptyList()
    private val hits = ArrayList<Hit>(24)
    private val placed = ArrayList<Group>(60)
    private val keep = HashSet<RunKey>(60)

    private data class Hit(val area: VehicleFootprint, val services: List<PublicService>)

    private class Group(
        val item: RideModel,
        val pose: MapPose,
        val footprint: VehicleFootprint,
        val lift: Float,
        val body: DrawCar?,
        val observation: MapVehicle?,
    ) {
        val members = mutableListOf(item.service)
        var text = ""
    }

    private var lastMotion = 0L
    private var centering = false
    private var lastFollowFrame = 0L
    private var lastViewport = 0L
    private val active
        get() = model.page == Page.GUIDANCE

    private val focused
        get() = model.page == Page.VEHICLE || active

    private val onFoot
        get() = active && model.frame?.stage == Stage.WALK

    private val walk
        get() =
            if (onFoot) {
                val plan = model.plan
                if (model.frame?.ride == null && plan?.after != null) plan.after else plan?.before
            } else model.pedestrian?.foot

    init {
        addView(tiles, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        addView(cars, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        addView(
            focusBadge,
            LayoutParams(
                LayoutParams.WRAP_CONTENT,
                LayoutParams.WRAP_CONTENT,
                android.view.Gravity.TOP or android.view.Gravity.START,
            ),
        )
        tiles.onCreate(null)
        tiles.getMapAsync { g ->
            if (destroyed) return@getMapAsync
            map = g
            g.setLatLngBoundsForCameraTarget(LatLngBounds(LatLng(49.45, 2.45), LatLng(51.55, 6.45)))
            g.isIndoorEnabled = false
            g.setOnCameraMoveStartedListener(this)
            g.setOnCameraMoveListener {
                ground = null
                if (!centering && !destroyed) {
                    // Coalesce the SDK's burst of move callbacks into one draw per display frame.
                    lastCameraDraw = SystemClock.uptimeMillis()
                    schedule(true)
                }
            }
            g.setOnCameraIdleListener {
                if (destroyed) return@setOnCameraIdleListener
                val current = g.cameraPosition
                // Keep only the extra range needed by the last overview.
                // Raising the floor to the current zoom never moves the map.
                val floor = min(current.zoom, BROWSING_ZOOM)
                if (floor > zoomFloor + 0.001f) {
                    zoomFloor = floor
                    g.setMinZoomPreference(floor)
                }
                // A manual pan survives the screen change. An untouched
                // itinerary is instead fitted to its new viewport.
                if (request === model.target) {
                    saved.request = request.takeUnless { automaticOverview }
                    saved.position = current
                }
                val initial = startGesture
                startGesture = null
                if (initial != null) {
                    val changed = initial.target.point().distance(current.target.point())
                    val delta = current.zoom - initial.zoom
                    val centredZoom =
                        abs(delta) >= 0.04f &&
                            changed <
                                max(
                                    3.0,
                                    5 * 156543.03 * cos(Math.toRadians(current.target.latitude)) /
                                        2.0.pow(current.zoom.toDouble()),
                                )
                    val rotated =
                        abs(turnDelta(initial.bearing.toDouble(), current.bearing.toDouble())) >
                            2 || abs(current.tilt - initial.tilt) > 2
                    val dragged =
                        if (model.follow == Follow.VEHICLE) FollowMotion.draggedAway(changed, delta)
                        else !centredZoom && (changed > 1 || rotated)
                    if (dragged) model.unfollow()
                    pan.reset()
                }
                // Some renderers report an idle event for every moveCamera
                // in the follow loop. Stop markers move with the base map.
                val now = SystemClock.elapsedRealtime()
                val isFollowFrame =
                    initial == null &&
                        (centering || model.follow != Follow.NONE && now - lastFollowFrame < 150L)
                if (isFollowFrame && now - lastViewport < 1000L) return@setOnCameraIdleListener
                lastViewport = now
                model.viewport(current.target.point(), current.zoom)
                ground = null
                if ((current.zoom >= 16.5f) != detailed) updateLines()
                updatePins(true)
                schedule(true)
            }
            g.setOnMarkerClickListener { item ->
                when (val target = item.tag) {
                    is Place -> model.openBoard(target)
                    is Hit -> model.chooseVehicle(target.services)
                }
                true
            }
            g.setOnMapClickListener { geo ->
                val p = g.projection.toScreenLocation(geo)
                val nearest = hits.minByOrNull { it.area.distanceToBody(p.x, p.y) }
                if (nearest != null && nearest.area.distanceToBody(p.x, p.y) <= 27)
                    model.chooseVehicle(nearest.services)
                else model.sheet = Sheet.COMPACT
            }
            g.setOnMapLongClickListener { geo ->
                if (geo.point().inBelgium() && model.plan == null)
                    model.chooseTo(Place(tr("Point sur la carte"), geo.point()))
            }
            post { if (!destroyed) render(top, bottom) }
        }
        model.activity.lifecycle.addObserver(this)
    }

    override fun onStart(owner: LifecycleOwner) = tiles.onStart()

    override fun onStop(owner: LifecycleOwner) = tiles.onStop()

    override fun onResume(owner: LifecycleOwner) {
        visible = true
        tiles.onResume()
        cars.onResume()
        updateRoadLayer()
        activateCompass()
        schedule()
    }

    override fun onPause(owner: LifecycleOwner) {
        visible = false
        rideMotion.reset()
        updateRoadLayer()
        activateCompass()
        tiles.onPause()
        cars.onPause()
        removeCallbacks(ticker)
        framePending = false
    }

    override fun onDestroy(owner: LifecycleOwner) = close()

    fun close() {
        if (destroyed) return
        destroyed = true
        if (visible) {
            onPause(model.activity)
            tiles.onStop()
        }
        model.activity.lifecycle.removeObserver(this)
        map?.apply {
            setOnCameraMoveStartedListener(null)
            setOnCameraMoveListener(null)
            setOnCameraIdleListener(null)
            setOnMarkerClickListener(null)
            setOnMapClickListener(null)
            setOnMapLongClickListener(null)
        }
        map = null
        focusBadge.setImageDrawable(null)
        focusBadge.tag = null
        focusImage = null
        styles.clear()
        labels.clear()
        stops.clear()
        lines.clear()
        footPins.clear()
        tiles.onDestroy()
    }

    override fun dispatchTouchEvent(event: android.view.MotionEvent): Boolean {
        when (event.actionMasked) {
            android.view.MotionEvent.ACTION_DOWN -> touching = true
            android.view.MotionEvent.ACTION_UP,
            android.view.MotionEvent.ACTION_CANCEL -> {
                touching = false
                schedule(true)
            }
        }
        return super.dispatchTouchEvent(event)
    }

    override fun onCameraMoveStarted(reason: Int) {
        if (reason == GoogleMap.OnCameraMoveStartedListener.REASON_GESTURE) {
            pendingBounds = null
            automaticOverview = false
            rotation.reset()
            pan.reset()
            animationSequence++
            if (startGesture == null) {
                model.mapGesture()
                startGesture = map?.cameraPosition
            }
            animating = false
        }
    }

    private fun activateCompass() {
        instruments.listen(
            visible &&
                active &&
                model.sensors &&
                model.frame?.stage == Stage.RIDE &&
                android.animation.ValueAnimator.areAnimatorsEnabled(),
        )
        val enable =
            visible &&
                model.sensors &&
                compassSensor != null &&
                (onFoot && model.follow == Follow.GUIDE ||
                    model.follow == Follow.HEADING && model.fix != null)
        if (enable == compass) return
        if (enable)
            compass =
                compassSensor?.let {
                    sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME)
                } == true
        else {
            sensors.unregisterListener(this)
            rotation.reset()
            heading = null
            compassAt = 0L
            compass = false
        }
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.accuracy == SensorManager.SENSOR_STATUS_UNRELIABLE || !compass) return
        SensorManager.getRotationMatrixFromVector(matrix, event.values)
        val displayRotation = display?.rotation ?: Surface.ROTATION_0
        if (axesRotation != displayRotation) {
            axesRotation = displayRotation
            val axes =
                when (displayRotation) {
                    Surface.ROTATION_90 -> SensorManager.AXIS_Y to SensorManager.AXIS_MINUS_X
                    Surface.ROTATION_180 -> SensorManager.AXIS_MINUS_X to SensorManager.AXIS_MINUS_Y
                    Surface.ROTATION_270 -> SensorManager.AXIS_MINUS_Y to SensorManager.AXIS_X
                    else -> SensorManager.AXIS_X to SensorManager.AXIS_Y
                }
            axisX = axes.first
            axisY = axes.second
        }
        if (!SensorManager.remapCoordinateSystem(matrix, axisX, axisY, rotated)) return
        val raw = (screenAzimuth(rotated) ?: return) + declination
        val sample = event.timestamp / 1_000_000L
        if (sample < compassAt || SystemClock.elapsedRealtime() - sample > 500L) return
        val resumed = heading == null || sample - compassAt > 1500L
        compassAt = sample
        if (!resumed && abs(turnDelta(heading ?: raw, raw)) < 0.16) return
        heading = raw
        schedule(true)
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun updateRoadLayer() {
        val surface = map ?: return
        val show =
            model.roadTraffic &&
                visible &&
                model.page == Page.VEHICLE &&
                model.run?.service?.line?.mode == "bus" &&
                !model.inTunnel
        if (surface.isTrafficEnabled != show) surface.isTrafficEnabled = show
    }

    private fun bottomInset(): Int {
        // The small outer display can have less than 130dp of map visible.
        // Leave its attribution above the panel even on those screens.
        val minimum = if (height < 410 * dp) 48 else 130
        return min(bottom, (height - top - (dp * minimum).toInt()).coerceAtLeast(0))
    }

    private fun padding() {
        map?.setPadding(0, top, 0, bottomInset())
        ground = null
    }

    override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) {
        super.onSizeChanged(w, h, oldW, oldH)
        if (w > 0 && h > 0)
            post {
                if (destroyed || width != w || height != h) return@post
                padding()
                // Refit an untouched overview when a fold changes the map's
                // physical size. A sheet drag, a manual pan or a follow never
                // replays the original camera request.
                if (
                    oldW > 0 &&
                        oldH > 0 &&
                        automaticOverview &&
                        pendingBounds == null &&
                        !touching &&
                        model.follow == Follow.NONE &&
                        model.page in setOf(Page.ROUTE, Page.LINE, Page.VEHICLE, Page.WALK)
                ) {
                    request = null
                }
                render(top, bottom)
            }
    }

    fun render(above: Int, below: Int, night: Boolean = systemNight, tools: Rect? = toolFrame) {
        toolFrame = tools
        // A book layout can start the map halfway across the window. Convert
        // the measured controls once, outside the vehicle animation loop.
        localTools = tools?.let {
            getLocationInWindow(mapOrigin)
            it.inflate(5 * dp).translate(-mapOrigin[0].toFloat(), -mapOrigin[1].toFloat())
        }
        systemNight = night
        val destination = model.target
        val buildings = model.buildings
        val tilt = model.tilt
        // Reads here are deliberate. The UI refreshes a native view only
        // after new data, not for every display or orientation frame.
        val next = model.run?.display?.motion
        val page = model.page
        model.follow
        model.travelCourse
        model.sensors
        val fix = model.fix
        val area = model.area
        val underground = model.inTunnel
        model.branch
        model.line
        model.plan
        model.pedestrian
        model.route
        model.selectedStop
        model.vehicles3d
        aboardSymbol =
            if (active) RidePresentation.symbol(model.frame, model.plan, model.selected) else null
        val requested =
            when {
                focused -> listOfNotNull(next)
                page == Page.WALK || page == Page.ROUTE -> emptyList()
                page == Page.LINE ->
                    area.vehicles.filter { it.service.line.id == model.line?.line?.id }
                else -> area.vehicles
            }
        if (presented !== requested && presented != requested) {
            presented = requested
            fleet = requested.filter { it.liveEligible }
            animation.update(
                fleet,
                System.currentTimeMillis() / 1000.0,
                android.animation.ValueAnimator.areAnimatorsEnabled(),
            )
        }
        top = above
        bottom = below
        val g = map ?: return
        if (width == 0 || height == 0 || destroyed) return
        updateRoadLayer()
        // While locked, let Maps rotate and zoom around the vehicle. An
        // ordinary one-finger drag remains available to leave follow mode.
        val freeZoom = model.follow != Follow.VEHICLE
        if (g.uiSettings.isScrollGesturesEnabledDuringRotateOrZoom != freeZoom) {
            g.uiSettings.isScrollGesturesEnabledDuringRotateOrZoom = freeZoom
        }
        val palette = if (underground) tunnelStyle else if (systemNight) nightStyle else streetStyle
        if (appliedStyle !== palette) {
            if (!g.setMapStyle(palette)) g.setMapStyle(streetStyle)
            appliedStyle = palette
            stops.values.forEach { it.marker.remove() }
            stops.clear()
            stopKey = null
        }
        if (lastBuildings != (buildings && !underground)) {
            g.isBuildingsEnabled = buildings && !underground
            lastBuildings = g.isBuildingsEnabled
        }
        val pad = bottomInset()
        if (insetTop != top || insetBottom != pad) {
            // Remember insets separately from actual view padding. Tiles fill the window.
            insetTop = top
            insetBottom = pad
            padding()
        }
        // The constructor centres on the full view. Once the new density
        // and insets have been applied, centre on the visible map exactly once.
        restored?.let { previous ->
            restored = null
            if (request === destination && !touching) {
                pendingBounds = destination
                postOnAnimation {
                    if (destroyed || pendingBounds !== destination || request !== model.target)
                        return@postOnAnimation
                    pendingBounds = null
                    g.moveCamera(CameraUpdateFactory.newCameraPosition(previous))
                }
            }
        }
        if (request !== destination) {
            request = destination
            pendingBounds = null
            val points = destination.bounds
            automaticOverview = points.size > 1 && points.any { it != points.first() }
            if (automaticOverview) {
                // A new sheet and its bounds can arrive in the same frame.
                // Let Maps apply its new padding before computing the fit.
                pendingBounds = destination
                postOnAnimation {
                    if (destroyed || pendingBounds !== destination || request !== model.target)
                        return@postOnAnimation
                    pendingBounds = null
                    val builder = LatLngBounds.builder()
                    points.forEach { builder.include(it.location()) }
                    val space = minOf(width, height - insetTop - insetBottom)
                    if (space <= 1) return@postOnAnimation
                    val edge = min((dp * 44).roundToInt(), (space / 4).coerceAtLeast(0))
                    // Fit long train journeys even on a narrow cover display.
                    zoomFloor = 5f
                    g.setMinZoomPreference(zoomFloor)
                    animate(CameraUpdateFactory.newLatLngBounds(builder.build(), edge))
                }
            } else {
                animate(
                    CameraUpdateFactory.newCameraPosition(
                        CameraPosition.Builder()
                            .target(destination.point.location())
                            .zoom(destination.zoom)
                            .bearing(
                                if (destination.keepView) g.cameraPosition.bearing
                                else destination.bearing,
                            )
                            .tilt(
                                if (destination.keepView) g.cameraPosition.tilt
                                else destination.tilt ?: if (tilt) 46f else 0f,
                            )
                            .build(),
                    ),
                )
            }
        } else if (currentTilt != tilt) {
            val camera =
                CameraPosition.builder(g.cameraPosition).tilt(if (tilt) 46f else 0f).build()
            animate(CameraUpdateFactory.newCameraPosition(camera))
        }
        currentTilt = tilt
        updateLines()
        updatePins(false)
        updateUser(fix)
        activateCompass()
        schedule(true)
    }

    private var insetTop = -1
    private var insetBottom = -1

    private fun animate(change: CameraUpdate) {
        val g = map ?: return
        rotation.reset()
        pan.reset()
        val sequence = ++animationSequence
        animating = true
        g.animateCamera(
            change,
            420,
            object : GoogleMap.CancelableCallback {
                override fun onFinish() {
                    if (animationSequence != sequence) return
                    animating = false
                    schedule()
                }

                override fun onCancel() {
                    if (animationSequence != sequence) return
                    animating = false
                    schedule()
                }
            },
        )
    }

    private val labelPaint by lazy {
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
            textSize = 12f * dp
            textAlign = Paint.Align.CENTER
        }
    }

    private val labelSizes =
        object : LinkedHashMap<String, Int>(128, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Int>?) =
                size > 200
        }

    private fun shortLabel(name: String): String =
        if (name.length <= 25) name else name.take(24) + "…"

    private fun labelWidth(text: String): Int =
        labelSizes.getOrPut(text) {
            max(
                (28 * dp).roundToInt(),
                (labelPaint.measureText(shortLabel(text)) + 18 * dp).roundToInt(),
            )
        }

    private fun bitmap(
        name: String,
        background: Int,
        dot: Int = 0,
        rim: Int = Color.WHITE,
        rows: Int = 1,
    ): BitmapDescriptor {
        val key = "$name|$background|$dot|$rim|$rows"
        return styles.getOrPut(key) {
            BitmapDescriptorFactory.fromBitmap(badgeImage(name, background, dot, rim, rows))
        }
    }

    private fun badgeImage(
        name: String,
        background: Int,
        dot: Int = 0,
        rim: Int = Color.WHITE,
        rows: Int = 1,
    ): Bitmap {
        val paint = labelPaint
        val label = shortLabel(name)
        val h = ((if (dot > 0) dot.toFloat() else 28f) * dp).roundToInt().coerceAtLeast(1)
        val w = if (dot > 0) h else labelWidth(label)
        val image = createBitmap(w, h * rows)
        val canvas = Canvas(image)
        paint.color = rim
        canvas.drawRoundRect(0f, 0f, w.toFloat(), h.toFloat(), h / 2f, h / 2f, paint)
        if (background != rim) {
            val pad = (if (rim == Color.WHITE) 2f else 1f) * dp
            paint.color = background
            canvas.drawRoundRect(pad, pad, w - pad, h - pad, h / 2f, h / 2f, paint)
        }
        if (dot == 0) {
            paint.color =
                if (Color.luminance(background) > 0.34f) 0xff172232.toInt() else Color.WHITE
            canvas.drawText(
                label,
                w / 2f,
                h / 2f - (paint.ascent() + paint.descent()) * 0.5f,
                paint,
            )
        }
        return image
    }

    private fun showFocusBadge(group: Group, body: DrawCar, title: String, hit: Hit) {
        val key = group.text + "|" + group.item.service.line.color
        val image =
            focusImage?.takeIf { key == focusKey }
                ?: badgeImage(group.text, tint(group.item.service.line.color)).also {
                    focusKey = key
                    focusImage = it
                    focusBadge.setImageBitmap(it)
                }
        focusBadge.tag = hit
        if (focusBadge.contentDescription != title) focusBadge.contentDescription = title
        focusBadge.x = body.x - group.footprint.anchorX * image.width
        focusBadge.y = body.y - group.lift * image.height
        focusBadge.visibility = VISIBLE
    }

    private fun updateUser(fix: Fix?) {
        val g = map ?: return
        if (fix == fresh) return
        fresh = fix
        byCourse = useTravelCourse(byCourse, fix?.speed)
        if (fix != null && (lastField?.distance(fix.point) ?: Double.MAX_VALUE) > 5000) {
            lastField = fix.point
            declination =
                android.hardware
                    .GeomagneticField(
                        fix.point.lat.toFloat(),
                        fix.point.lon.toFloat(),
                        0f,
                        System.currentTimeMillis(),
                    )
                    .declination
                    .toDouble()
        }
        val elapsed = SystemClock.elapsedRealtime()
        location.update(fix, elapsed, android.animation.ValueAnimator.areAnimatorsEnabled())
        if (fix == null) {
            me?.remove()
            me = null
            shownLocation = null
            accuracy?.remove()
            accuracy = null
            return
        }
        if (me == null)
            me =
                g.addMarker(
                    MarkerOptions()
                        .position(fix.point.location())
                        .icon(bitmap("", 0xff1166ee.toInt(), 18))
                        .anchor(0.5f, 0.5f)
                        .zIndex(140f),
                )
        if (accuracy == null)
            accuracy =
                g.addCircle(
                    CircleOptions()
                        .center(fix.point.location())
                        .strokeWidth(dp)
                        .strokeColor(0x441166ee)
                        .fillColor(0x131166ee)
                        .radius(fix.accuracy),
                )
        accuracy?.radius = fix.accuracy
        drawLocation(elapsed)
    }

    private fun drawLocation(elapsed: Long) {
        val point = location.point(elapsed) ?: return
        if (point == shownLocation) return
        val geo = point.location()
        me?.position = geo
        accuracy?.center = geo
        shownLocation = point
    }

    private fun updateLines() {
        val g = map ?: return
        val run = model.run.takeIf { focused }
        val onRoute = model.page == Page.ROUTE
        val single = model.page == Page.LINE
        val route = model.route.takeIf { onRoute }
        val selected = if (single) model.line?.variants?.getOrNull(model.branch) else null
        val walking = walk.takeIf { onFoot || model.page == Page.WALK }
        detailed = g.cameraPosition.zoom >= 16.5f
        val tracks = model.area.tracks
        val onboard = aboardSymbol.takeUnless { onFoot }
        val ridePath = if (onboard != null) model.frame?.ride?.pattern?.path else null
        val trackPath = ridePath ?: run?.path
        val line = onboard?.service?.line ?: run?.service?.line
        val gaps = onboard?.gaps ?: run?.gaps.orEmpty()
        val dashed = onboard?.schematic ?: run?.schematic ?: false
        val key =
            listOf(
                tracks,
                detailed,
                trackPath,
                line?.color,
                gaps,
                dashed,
                route,
                selected,
                walking,
                model.page,
            )
        if (key == lineKey) return
        lineKey = key
        lines.forEach { it.remove() }
        lines.clear()
        footPins.forEach { it.remove() }
        footPins.clear()
        fun paint(
            path: List<Point>,
            color: Int,
            w: Float,
            z: Float,
            dashed: Boolean = false,
            dotted: Boolean = false,
        ) {
            if (path.size < 2) return
            val poly =
                PolylineOptions()
                    .addAll(path.map { it.location() })
                    .width(dp * w)
                    .color(color)
                    .startCap(RoundCap())
                    .endCap(RoundCap())
                    .jointType(JointType.ROUND)
                    .zIndex(z)
            if (dotted) poly.pattern(listOf(Dot(), Gap(dp * 11f)))
            else if (dashed) poly.pattern(listOf(Dash(dp * 5f), Gap(dp * 6f)))
            lines += g.addPolyline(poly)
        }
        fun foreground(path: List<Point>, color: String, dashed: Boolean = false) {
            paint(path, Color.WHITE, 8f, 10f)
            paint(path, tint(color), 5f, 11f, dashed)
        }
        fun footpath(path: List<Point>) {
            paint(path, Color.WHITE, 8.5f, 12f, dotted = true)
            paint(path, tint("#2463EB"), 5.5f, 13f, dotted = true)
            if (path.size < 2) return
            fun pin(at: Point, color: Int, size: Int) {
                val marker =
                    g.addMarker(
                        MarkerOptions()
                            .position(at.location())
                            .icon(bitmap("", color, size))
                            .anchor(0.5f, 0.5f)
                            .zIndex(51f),
                    ) ?: return
                footPins.add(marker)
            }
            if (!onFoot) pin(path.first(), tint("#2463EB"), 13)
            pin(path.last(), tint("#182131"), 17)
        }
        for (track in tracks) {
            if (track.kind.isNotEmpty()) {
                if (detailed)
                    paint(
                        track.path,
                        tint(track.color),
                        if (track.kind == "rail") 1.35f else 5f,
                        1f,
                    )
            } else if (!focused && !onRoute && !single && walking == null)
                paint(track.path, tint(track.color), 3.2f, 3f)
        }
        if (trackPath != null && line != null && !onFoot) {
            val path = trackPath.points
            if (gaps.isEmpty()) foreground(path, line.color, dashed)
            else {
                var i = 0
                for (gap in gaps) {
                    if (gap.first !in i..path.lastIndex || gap.last !in gap.first..path.lastIndex)
                        continue
                    foreground(path.subList(i, gap.first + 1), line.color)
                    foreground(path.subList(gap.first, gap.last + 1), line.color, true)
                    i = gap.last
                }
                foreground(path.subList(i, path.size), line.color)
            }
        }
        selected?.let { foreground(it.path, model.line!!.line.color) }
        route?.legs?.forEach { foreground(it.path, it.service.line.color, it.schematic) }
        route?.paths?.values?.forEach { footpath(it.foot.path.points) }
        walking?.let { footpath(it.path.points) }
    }

    private fun updatePins(force: Boolean) {
        val g = map ?: return
        val calls = model.run?.takeIf { focused }
        val key =
            listOf(
                localTools,
                width,
                height,
                insetTop,
                insetBottom,
                if (calls == null) model.area.stops else null,
                calls?.path,
                model.route.takeIf { model.page == Page.ROUTE },
                model.page,
                model.selectedStop,
                model.branch,
                model.line,
            )
        if (!force && stopKey == key) return
        stopKey = key
        val camera = g.cameraPosition
        val journey = model.page == Page.ROUTE
        val showEnds = journey || focused || model.page == Page.LINE
        if (onFoot || model.page == Page.WALK || (camera.zoom < 12f && !showEnds)) {
            stops.values.forEach { it.marker.remove() }
            stops.clear()
            return
        }
        val visibleIds = HashSet<String>(45)
        val pt = g.projection
        val now = System.currentTimeMillis() / 1000.0
        val used = ArrayList<android.graphics.RectF>()
        val safeBottom = (height - insetBottom).toFloat()
        used.add(android.graphics.RectF(0f, safeBottom - 39 * dp, 128 * dp, safeBottom))
        localTools?.let { bounds ->
            used.add(android.graphics.RectF(bounds.left, bounds.top, bounds.right, bounds.bottom))
        }
        val maxLabels =
            (width / dp * ((safeBottom - top) / dp) / 17000f).roundToInt().coerceIn(3, 10)
        shownLocation?.let { point ->
            val pos = pt.toScreenLocation(point.location())
            used.add(
                android.graphics.RectF(
                    pos.x - 19 * dp,
                    pos.y - 19 * dp,
                    pos.x + 19 * dp,
                    pos.y + 19 * dp,
                ),
            )
        }
        fun visible(x: Float, y: Float) =
            x in 0f..width.toFloat() && y in top.toFloat()..(height - insetBottom).toFloat()
        fun reserve(point: Point) {
            val p = pt.toScreenLocation(point.location())
            if (visible(p.x.toFloat(), p.y.toFloat()))
                used.add(
                    android.graphics.RectF(
                        p.x - 35 * dp,
                        p.y - 70 * dp,
                        p.x + 35 * dp,
                        p.y + 13 * dp,
                    ),
                )
        }
        val trackedOffset =
            if (aboardSymbol != null) RidePresentation.targetOffset(model.frame) else null
        if (trackedOffset != null) {
            model.frame?.ride?.pattern?.path?.at(trackedOffset)?.let(::reserve)
        } else {
            for (vehicle in fleet.take(36)) animation.pose(vehicle, now)?.point?.let(::reserve)
        }
        val candidates =
            when {
                calls != null -> calls.calls.map { it.stop }
                model.page == Page.LINE ->
                    model.line?.variants?.getOrNull(model.branch)?.stops.orEmpty()
                model.page == Page.ROUTE ->
                    model.route?.legs.orEmpty().flatMap { listOf(it.from.stop, it.to.stop) }
                else -> model.area.stops
            }
        val important = model.selectedStop.takeIf { model.page == Page.BOARD }
        val ranked =
            (listOfNotNull(important) +
                    (if (showEnds) listOfNotNull(candidates.firstOrNull(), candidates.lastOrNull())
                    else emptyList()) +
                    candidates.sortedBy { it.point.distance(camera.target.point()) })
                .distinctBy { it.id }
        var names = 0
        for (stop in ranked) {
            if (visibleIds.size >= 45) break
            val pixel = pt.toScreenLocation(stop.point.location())
            val x = pixel.x.toFloat()
            val y = pixel.y.toFloat()
            if (!visible(x, y)) continue
            val endpoint =
                showEnds && (stop == candidates.firstOrNull() || stop == candidates.lastOrNull())
            val priority = journey || endpoint || important?.id == stop.id
            if (!priority && camera.zoom < 13.5f) continue
            val span = labelWidth(stop.pin).toFloat()
            val margin = 5 * dp
            val left = (x - span / 2).coerceIn(margin, maxOf(margin, width - span - margin))
            val rect =
                android.graphics.RectF(left - 2 * dp, y - 34 * dp, left + span + 2 * dp, y + 4 * dp)
            val named =
                (priority || names < maxLabels) &&
                    rect.top >= top &&
                    rect.right < width &&
                    used.none { android.graphics.RectF.intersects(it, rect) }
            if (!named && (!priority && camera.zoom < 14 || used.any { it.contains(x, y) }))
                continue
            val anchor = if (named) ((x - left) / span).coerceIn(0f, 1f) else .5f
            if (named) {
                used += rect
                names++
            } else used.add(android.graphics.RectF(x - 8 * dp, y - 8 * dp, x + 8 * dp, y + 8 * dp))
            visibleIds += stop.id
            val old = stops[stop.id]
            if (old?.stop == stop && old.named == named) {
                if (old.anchor != anchor) {
                    old.marker.setAnchor(anchor, if (named) 1f else .5f)
                    old.anchor = anchor
                }
                continue
            }
            old?.marker?.remove()
            val icon =
                when {
                    !named -> bitmap("", 0xff192231.toInt(), 11)
                    systemNight || model.inTunnel ->
                        bitmap(stop.pin, 0xff303c54.toInt(), rim = 0xff697c9c.toInt())
                    else -> bitmap(stop.pin, Color.WHITE)
                }
            val marker =
                g.addMarker(
                    MarkerOptions()
                        .position(stop.point.location())
                        .title(stop.name)
                        .icon(icon)
                        .anchor(anchor, if (named) 1f else 0.5f)
                        .zIndex(if (named) 43f else 41f),
                ) ?: continue
            marker.tag = stop
            stops[stop.id] = Pin(marker, stop, named, anchor)
        }
        for (id in stops.keys.filterNot(visibleIds::contains)) stops.remove(id)?.marker?.remove()
    }

    private fun schedule(immediate: Boolean = false) {
        if (!visible || destroyed || map == null) return
        if (
            fleet.isEmpty() &&
                aboardSymbol == null &&
                model.follow == Follow.NONE &&
                labels.isEmpty() &&
                focusBadge.visibility != VISIBLE &&
                !location.moving(SystemClock.elapsedRealtime()) &&
                shownLocation == location.point(SystemClock.elapsedRealtime())
        )
            return
        if (framePending) {
            if (!immediate || !delayed) return
            removeCallbacks(ticker)
        }
        framePending = true
        val ms =
            if (
                immediate ||
                    model.follow != Follow.NONE ||
                    SystemClock.uptimeMillis() - lastCameraDraw < 100
            )
                0L
            else 32L
        val delay = max(0L, ms - (SystemClock.uptimeMillis() - frameTime))
        delayed = delay > 0
        if (delayed) postOnAnimationDelayed(ticker, delay) else postOnAnimation(ticker)
    }

    private val ticker = Runnable {
        framePending = false
        if (visible && !destroyed) {
            frameTime = SystemClock.uptimeMillis()
            val elapsed = SystemClock.elapsedRealtime()
            drawLocation(elapsed)
            val stamp = System.currentTimeMillis() / 1000.0
            val selected =
                if (focused) fleet.singleOrNull()?.takeIf { it.key == model.selected } else null
            val tracked =
                rideMotion.pose(
                    if (active) model.frame else null,
                    elapsed,
                    android.animation.ValueAnimator.areAnimatorsEnabled(),
                    stamp,
                    selected,
                    if (active && model.sensors)
                        instruments.reading(TripSession.active?.stepping(stamp.toLong()) == true)
                    else null,
                )
            // Aboard, both camera and mesh always use the same full-route
            // pose, including when a fresh operator observation takes over.
            val shown = tracked ?: selected?.let { animation.pose(it, stamp) }
            followTarget(shown)
            drawVehicles(stamp, shown, if (tracked != null) aboardSymbol else null)
            if (
                pan.moving ||
                    rideMotion.moving(elapsed) ||
                    animation.correctingUntil > stamp ||
                    location.moving(elapsed) ||
                    lastMotion > frameTime - 550L ||
                    SystemClock.elapsedRealtime() - lastFollowFrame < 160L ||
                    (model.follow == Follow.GUIDE &&
                        (onFoot ||
                            model.frame?.displayEstimate != null && model.frame?.current == null))
            )
                schedule()
            else if (fleet.isNotEmpty() || model.follow != Follow.NONE) {
                framePending = true
                delayed = true
                postDelayed(thisTick, 850)
            }
        }
    }
    private val thisTick: Runnable
        get() = ticker

    private fun guiding(): MapPose? {
        val frame = model.frame ?: return null
        val point = shownLocation ?: return null
        val foot = walk?.path.takeIf { onFoot } ?: return MapPose(point, null, 0.0)
        val offset = foot.total * frame.progress / 1000.0
        return MapPose(point, foot, offset)
    }

    private fun followTarget(shown: MapPose?) {
        val g = map ?: return
        val follow = model.follow
        if (animating || startGesture != null || follow == Follow.NONE || pendingBounds != null) {
            rotation.reset()
            pan.reset()
            return
        }
        if (touching) return
        val pose =
            when (follow) {
                Follow.USER,
                Follow.HEADING -> shownLocation?.let { MapPose(it, null, 0.0) }
                Follow.GUIDE -> if (onFoot) guiding() else shown ?: guiding()
                Follow.VEHICLE -> shown
                Follow.NONE -> null
            } ?: return
        val camera = g.cameraPosition
        val from = camera.target.point()
        val onBoard = follow == Follow.GUIDE && !onFoot && shown?.path != null
        val desired =
            when {
                follow == Follow.USER -> 0.0
                onBoard -> pose.heading(span = 22.0)
                follow == Follow.HEADING ->
                    compassBearing(
                        model.travelCourse,
                        System.currentTimeMillis() / 1000,
                        heading,
                        compass && SystemClock.elapsedRealtime() - compassAt < 2000,
                        preferCourse = byCourse,
                    )
                follow == Follow.GUIDE ->
                    (if (onFoot && compass && SystemClock.elapsedRealtime() - compassAt < 2000L)
                        heading
                    else null) ?: pose.heading(span = 9.0)
                else -> null
            }
        val now = SystemClock.elapsedRealtime()
        val current = camera.bearing.toDouble()
        val bearing =
            rotation.sample(
                current,
                desired,
                now,
                android.animation.ValueAnimator.areAnimatorsEnabled(),
                onBoard = onBoard,
            )
        val next =
            pan.sample(
                from,
                pose.point,
                now,
                android.animation.ValueAnimator.areAnimatorsEnabled(),
                onRoute =
                    pose.path != null &&
                        (follow == Follow.VEHICLE || follow == Follow.GUIDE && !onFoot),
            )
        if (from.distance(next) < 0.06 && abs(turnDelta(current, bearing)) < 0.045) return
        val position =
            CameraPosition.builder(camera)
                .target(next.location())
                .bearing(bearing.toFloat())
                .build()
        lastFollowFrame = SystemClock.elapsedRealtime()
        centering = true
        try {
            ground = null
            g.moveCamera(CameraUpdateFactory.newCameraPosition(position))
        } finally {
            centering = false
        }
        ground = null
    }

    private fun lens(projection: com.google.android.gms.maps.Projection): GroundLens? {
        ground?.let {
            return it
        }
        val cx = width / 2
        val cy = (height + insetTop - insetBottom) / 2
        val d = minOf(width / 4, cy / 2, (height - cy) / 2, (90 * dp).roundToInt())
        ground =
            GroundLens.read(cx, cy, d, height) { x, y ->
                projection.fromScreenLocation(android.graphics.Point(x, y))?.point()
            }
        return ground
    }

    private fun groupLabel(group: Group, stamp: Double) {
        val item = group.observation
        val prefix =
            when {
                item == null -> if (model.frame?.source?.estimated == false) "" else "≈ "
                item.measured && stamp - item.time >= 20 -> "◷ "
                item.estimated(stamp) -> "≈ "
                else -> ""
            }
        group.text = prefix + fleetName(group.members)
        group.footprint.placeLabel(labelWidth(group.text).toFloat(), width, localTools)
    }

    // Merging two lines changes the width of the chip. Retest its neighbours
    // with the final bitmap size before handing models to the renderer.
    private fun resolveGroups(stamp: Double) {
        var index = 0
        while (index < placed.size) {
            val group = placed[index]
            val previous =
                (0 until index).firstOrNull {
                    placed[it].footprint.overlaps(group.footprint)
                }
            if (previous == null) {
                index++
                continue
            }
            placed.removeAt(index)
            val leader = placed[previous]
            leader.members.addAll(group.members)
            groupLabel(leader, stamp)
            index = previous
        }
    }

    private fun drawVehicles(stamp: Double, shown: MapPose?, aboard: RideModel?) {
        val g = map ?: return
        if (!visible || width < 4 || height < 4 || destroyed) return
        val camera = g.cameraPosition
        val projection = g.projection
        val view = if (camera.zoom >= 13 && model.vehicles3d) lens(projection) else null
        val list = ArrayList<DrawCar>(min(24, fleet.size))
        keep.clear()
        hits.clear()
        placed.clear()
        if (camera.zoom >= 11 && !onFoot) {
            fun place(item: RideModel, pose: MapPose, observation: MapVehicle?) {
                val estimate = view?.project(pose.point)
                // A stale camera transform must not be used for culling.
                // Recheck the anchor with the same SDK projection used by the labels.
                val pixel = projection.toScreenLocation(pose.point.location())
                val at =
                    GroundLens.Screen(pixel.x.toFloat(), pixel.y.toFloat(), estimate?.ppm ?: 0.0)
                if (
                    at.x < -72 * dp ||
                        at.x > width + 72 * dp ||
                        at.y < -64 * dp ||
                        at.y > height - insetBottom + 64 * dp
                )
                    return
                if (!keep.add(item.key)) return
                val shape = cars.models[item.family]
                var lift = 0.5f
                var size = 0.0
                var body: DrawCar? = null
                if (view != null && shape != null && at.ppm > 0 && list.size < 24) {
                    val minDp = if (item.service.line.mode == "train") 66 else 40
                    val desired =
                        max(
                            at.ppm * shape.length,
                            minDp * dp * min(1.3, max(0.6, (camera.zoom - 10) / 5.0)),
                        )
                    val scale = min(320 * dp.toDouble(), desired) / shape.length
                    val parts = shape.poses(pose, view.bearing, scale / at.ppm)
                    if (parts != null) {
                        size = scale * shape.length
                        body = DrawCar(shape, at.x, at.y, scale.toFloat(), parts)
                        val top =
                            shape.clearance(parts, scale, Math.toRadians(view.tilt.toDouble()))
                        lift = 1f + min(7f, ((top + 5 * dp) / (28 * dp)).toFloat())
                    }
                }
                val footprint =
                    VehicleFootprint(
                        at.x,
                        at.y,
                        size,
                        (pose.heading() ?: 0.0) - camera.bearing,
                        camera.tilt.toDouble(),
                        dp,
                        28 * dp,
                        lift,
                    )
                val candidate = Group(item, pose, footprint, lift, body, observation)
                groupLabel(candidate, stamp)
                val entry = placed.firstOrNull { it.footprint.overlaps(footprint) }
                if (entry != null) {
                    entry.members += item.service
                    groupLabel(entry, stamp)
                } else if (placed.size < 58) {
                    placed += candidate
                    if (body != null) list.add(body)
                }
            }
            if (aboard != null && shown != null) {
                place(aboard, shown, null)
            } else {
                // Previously visible leaders win ties. Poll ordering and small
                // changes of zoom must not swap the two models each frame.
                for (pass in 0..1) for (item in fleet) {
                    if ((item.key in previousLeads) != (pass == 0)) continue
                    val pose = (if (focused) shown else animation.pose(item, stamp)) ?: continue
                    place(item.symbol, pose, item)
                }
            }
        }
        resolveGroups(stamp)
        list.clear()
        previousLeads.clear()
        var badgeShown = false
        for (group in placed) {
            group.body?.let(list::add)
            val item = group.item
            val id = item.key
            previousLeads.add(id)
            val text = group.text
            val anchor = group.footprint.anchorX
            // Reserve transparent rows beneath the badge so the Maps anchor
            // stays in [0,1] and the coordinate still points to the vehicle.
            val rows = ceil(group.lift).toInt()
            val vertical = group.lift / rows
            val title =
                if (group.members.size == 1) item.service.label + " · " + item.service.destination
                else tr("{0} véhicules au même endroit", group.members.size)
            val hit = Hit(group.footprint, group.members)
            if (
                !focused && !group.footprint.labelFits(width, top, height - insetBottom, localTools)
            ) {
                if (group.body != null) hits.add(hit)
                labels.remove(id)?.marker?.remove()
                continue
            }
            hits.add(hit)
            if (
                focused &&
                    group.body != null &&
                    placed.size == 1 &&
                    (model.follow == Follow.GUIDE || model.follow == Follow.VEHICLE)
            ) {
                labels.remove(id)?.marker?.remove()
                showFocusBadge(group, group.body, title, hit)
                badgeShown = true
                continue
            }
            val current = labels[id]
            val point = group.pose.point
            if (current == null) {
                val marker =
                    g.addMarker(
                        MarkerOptions()
                            .position(point.location())
                            .icon(bitmap(text, tint(item.service.line.color), rows = rows))
                            .anchor(anchor, vertical)
                            .title(title)
                            .zIndex(90f),
                    ) ?: continue
                marker.tag = hit
                labels[id] = Badge(marker, point, text, group.lift, anchor, hit.services)
            } else {
                if (current.point != point) {
                    lastMotion = SystemClock.uptimeMillis()
                    current.marker.position = point.location()
                    current.point = point
                }
                val sizeChanged = ceil(current.lift).toInt() != rows
                if (
                    sizeChanged ||
                        abs(current.lift - group.lift) > 0.02f ||
                        abs(current.anchor - anchor) > 0.01f
                ) {
                    current.marker.setAnchor(anchor, vertical)
                    current.anchor = anchor
                    current.lift = group.lift
                }
                if (current.text != text || sizeChanged) {
                    current.marker.setIcon(bitmap(text, tint(item.service.line.color), rows = rows))
                    current.marker.title = title
                    current.text = text
                }
                if (current.services != hit.services) {
                    current.marker.tag = hit
                    current.services = hit.services
                }
            }
        }
        for (id in labels.keys.filterNot(previousLeads::contains)) labels
            .remove(id)
            ?.marker
            ?.remove()
        if (!badgeShown && focusBadge.visibility == VISIBLE) {
            focusBadge.visibility = INVISIBLE
            focusBadge.tag = null
        }
        cars.display(list, view)
    }
}
