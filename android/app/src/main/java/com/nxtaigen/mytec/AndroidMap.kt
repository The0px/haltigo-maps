package com.nxtaigen.mytec

import android.annotation.SuppressLint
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
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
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
internal fun TransportMap(model: NativeDashboard, top: Int, bottom: Int, modifier: Modifier) {
    AndroidView(
        factory = { NativeMapView(model) },
        modifier = modifier,
        onRelease = NativeMapView::close,
        update = { it.render(top, bottom) },
    )
}

// Created by the Compose factory with its owner. No XML inflation.
@SuppressLint("ViewConstructor")
private class NativeMapView(private val model: NativeDashboard) :
    FrameLayout(model.activity),
    DefaultLifecycleObserver,
    GoogleMap.OnCameraMoveStartedListener,
    SensorEventListener {
    private val dp = context.resources.displayMetrics.density
    private val tiles =
        MapView(
            context,
            GoogleMapOptions()
                .camera(
                    CameraPosition.Builder()
                        .target(model.target.point.location())
                        .zoom(model.target.zoom)
                        .tilt(if (model.tilt) 46f else 0f)
                        .build(),
                )
                .compassEnabled(false)
                .mapToolbarEnabled(false)
                .zoomControlsEnabled(false)
                .minZoomPreference(8.7f)
                .maxZoomPreference(21f),
        )
    private val cars = VehicleLayer(context)
    private var map: GoogleMap? = null
    private var destroyed = false
    private var visible = false
    private var framePending = false
    private var frameTime = 0L
    private var centeredAt = 0L
    private var animating = false
    private var request: ViewTarget? = null
    private var startGesture: CameraPosition? = null
    private var top = 0
    private var bottom = 0
    private var detailed = false
    private var ground: GroundLens? = null
    private var navigating = false
    private var currentTilt = model.tilt
    private var lastBuildings: Boolean? = null
    private var darkTunnel = false

    private fun style(name: String) =
        MapStyleOptions(context.assets.open(name).bufferedReader().use { it.readText() })

    private val streetStyle by lazy { style("maps.json") }
    private val tunnelStyle by lazy { style("tunnel.json") }
    private val sensors by lazy { context.getSystemService(SensorManager::class.java) }
    private var compass = false
    private var heading: Double? = null
    private val matrix = FloatArray(9)
    private val rotated = FloatArray(9)
    private val angles = FloatArray(3)
    private var lines = mutableListOf<Polyline>()
    private val stops = mutableListOf<Marker>()
    private val labels = linkedMapOf<String, Marker>()
    private val styles =
        object : LinkedHashMap<String, BitmapDescriptor>(100, 0.75f, true) {
            override fun removeEldestEntry(
                eldest: MutableMap.MutableEntry<String, BitmapDescriptor>?,
            ) = size > 200
        }
    private var me: Marker? = null
    private var accuracy: Circle? = null
    private var fresh: Fix? = null
    private var lineKey: List<Any?>? = null
    private var stopKey: List<Any?>? = null
    private var fleet: List<MapVehicle> = emptyList()
    private val hits = ArrayList<Hit>(24)
    private val placed = ArrayList<GroundLens.Screen>(60)
    private val keep = HashSet<String>(60)

    private data class Hit(val at: GroundLens.Screen, val key: RunKey)

    private var lastMotion = 0L
    private var centering = false
    private var lastFollowFrame = 0L
    private var lastViewport = 0L
    private val active
        get() = model.page == Page.GUIDANCE

    private val focused
        get() = model.page == Page.VEHICLE || active

    private val driver
        get() = model.follow == Follow.DRIVER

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
        tiles.onCreate(null)
        tiles.getMapAsync { g ->
            if (destroyed) return@getMapAsync
            map = g
            g.setLatLngBoundsForCameraTarget(LatLngBounds(LatLng(49.45, 2.45), LatLng(51.55, 6.45)))
            g.isIndoorEnabled = false
            g.setMapStyle(streetStyle)
            g.setOnCameraMoveStartedListener(this)
            g.setOnCameraMoveListener {
                ground = null
                if (!centering) drawVehicles()
            }
            g.setOnCameraIdleListener {
                val current = g.cameraPosition
                val initial = startGesture
                startGesture = null
                if (initial != null) {
                    if (
                        abs(current.zoom - initial.zoom) < 0.04 &&
                            initial.target.point().distance(current.target.point()) > 1
                    )
                        model.unfollow()
                    else centeredAt = SystemClock.elapsedRealtime()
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
                drawVehicles()
            }
            g.setOnMarkerClickListener { item ->
                when (val target = item.tag) {
                    is Place -> model.openBoard(target)
                    is RunKey -> model.openRun(target)
                }
                true
            }
            g.setOnMapClickListener { geo ->
                val p = g.projection.toScreenLocation(geo)
                val nearest = hits.minByOrNull { (a, _) -> hypot(a.x - p.x, a.y - p.y) }
                if (nearest != null && hypot(nearest.at.x - p.x, nearest.at.y - p.y) <= 27 * dp)
                    model.openRun(nearest.key)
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
        activateCompass()
        schedule()
    }

    override fun onPause(owner: LifecycleOwner) {
        visible = false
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
        styles.clear()
        labels.clear()
        stops.clear()
        lines.clear()
        tiles.onDestroy()
    }

    override fun onCameraMoveStarted(reason: Int) {
        if (reason == GoogleMap.OnCameraMoveStartedListener.REASON_GESTURE) {
            startGesture = map?.cameraPosition
            animating = false
        }
    }

    private fun activateCompass() {
        val enable = visible && onFoot && model.follow == Follow.GUIDE
        if (enable == compass) return
        if (enable)
            compass =
                sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)?.let {
                    sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_UI)
                } == true
        else {
            sensors.unregisterListener(this)
            heading = null
            compass = false
        }
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.accuracy == SensorManager.SENSOR_STATUS_UNRELIABLE || !compass) return
        SensorManager.getRotationMatrixFromVector(matrix, event.values)
        val axes =
            when (display?.rotation) {
                Surface.ROTATION_90 -> SensorManager.AXIS_Y to SensorManager.AXIS_MINUS_X
                Surface.ROTATION_180 -> SensorManager.AXIS_MINUS_X to SensorManager.AXIS_MINUS_Y
                Surface.ROTATION_270 -> SensorManager.AXIS_MINUS_Y to SensorManager.AXIS_X
                else -> SensorManager.AXIS_X to SensorManager.AXIS_Y
            }
        SensorManager.remapCoordinateSystem(matrix, axes.first, axes.second, rotated)
        SensorManager.getOrientation(rotated, angles)
        val raw = Math.toDegrees(angles[0].toDouble())
        if (!raw.isFinite()) return
        val old = heading
        heading = if (old == null) raw else old + turnDelta(old, raw) * 0.28
        schedule()
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun padding() {
        val inset = min(bottom, (height - top - (dp * 130).toInt()).coerceAtLeast(0))
        map?.setPadding(0, top, 0, inset)
        ground = null
    }

    override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) {
        super.onSizeChanged(w, h, oldW, oldH)
        if (h > 0)
            post {
                padding()
                if (!destroyed) render(top, bottom)
            }
    }

    fun render(above: Int, below: Int) {
        val destination = model.target
        val buildings = model.buildings
        val tilt = model.tilt
        // Reads here are deliberate. The UI refreshes a native view only
        // after new data, not for every display or orientation frame.
        val next = model.run?.display?.motion
        val page = model.page
        val watch = model.follow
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
        fleet =
            when {
                focused -> listOfNotNull(next)
                page == Page.WALK || page == Page.ROUTE -> emptyList()
                page == Page.LINE ->
                    area.vehicles.filter { it.service.line.id == model.line?.line?.id }
                else -> area.vehicles
            }
        top = above
        bottom = below
        val g = map ?: return
        if (width == 0 || height == 0 || destroyed) return
        if (underground != darkTunnel) {
            darkTunnel = underground
            g.setMapStyle(if (underground) tunnelStyle else streetStyle)
        }
        if (lastBuildings != (buildings && !underground)) {
            g.isBuildingsEnabled = buildings && !underground
            lastBuildings = g.isBuildingsEnabled
        }
        val pad = min(bottom, (height - top - (dp * 130).toInt()).coerceAtLeast(0))
        if (insetTop != top || insetBottom != pad) {
            // Remember insets separately from actual view padding. Tiles fill the window.
            insetTop = top
            insetBottom = pad
            padding()
        }
        if (request !== destination) {
            request = destination
            val change =
                if (
                    destination.bounds.size > 1 &&
                        destination.bounds.first().let { a -> destination.bounds.any { it != a } }
                ) {
                    val builder = LatLngBounds.builder()
                    destination.bounds.forEach { builder.include(it.location()) }
                    CameraUpdateFactory.newLatLngBounds(builder.build(), (32 * dp).roundToInt())
                } else
                    CameraUpdateFactory.newCameraPosition(
                        CameraPosition.Builder()
                            .target(destination.point.location())
                            .zoom(destination.zoom)
                            .bearing(destination.bearing)
                            .tilt(destination.tilt ?: if (tilt) 46f else 0f)
                            .build(),
                    )
            animate(change)
        } else if (currentTilt != tilt || navigating && watch == Follow.NONE) {
            val camera =
                CameraPosition.builder(g.cameraPosition).tilt(if (tilt) 46f else 0f).build()
            animate(CameraUpdateFactory.newCameraPosition(camera))
        }
        currentTilt = tilt
        navigating = watch in listOf(Follow.DRIVER, Follow.GUIDE)
        updateLines()
        updatePins(false)
        updateUser(fix)
        activateCompass()
        drawVehicles()
        schedule()
    }

    private var insetTop = -1
    private var insetBottom = -1

    private fun animate(change: CameraUpdate) {
        val g = map ?: return
        animating = true
        g.animateCamera(
            change,
            420,
            object : GoogleMap.CancelableCallback {
                override fun onFinish() {
                    animating = false
                    schedule()
                }

                override fun onCancel() {
                    animating = false
                    schedule()
                }
            },
        )
    }

    private fun bitmap(name: String, background: Int, dot: Int = 0): BitmapDescriptor {
        val key = "$name|$background|$dot"
        return styles.getOrPut(key) {
            val paint =
                Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                    textSize = 12f * dp
                    textAlign = Paint.Align.CENTER
                }
            val label = name.take(25)
            val h = ((if (dot > 0) dot.toFloat() else 28f) * dp).roundToInt().coerceAtLeast(1)
            val w = if (dot > 0) h else max(h, (paint.measureText(label) + 18 * dp).roundToInt())
            val image = createBitmap(w, h)
            val canvas = Canvas(image)
            paint.color = Color.WHITE
            canvas.drawRoundRect(0f, 0f, w.toFloat(), h.toFloat(), h / 2f, h / 2f, paint)
            if (background != Color.WHITE) {
                val pad = 2 * dp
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
            BitmapDescriptorFactory.fromBitmap(image)
        }
    }

    private fun updateUser(fix: Fix?) {
        val g = map ?: return
        if (fix == fresh) return
        fresh = fix
        if (fix == null) {
            me?.remove()
            me = null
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
        me?.position = fix.point.location()
        accuracy?.center = fix.point.location()
        accuracy?.radius = fix.accuracy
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
        val key = listOf(tracks, detailed, run?.path, route, selected, walking, model.page)
        if (key == lineKey) return
        lineKey = key
        lines.forEach { it.remove() }
        lines.clear()
        fun paint(path: List<Point>, color: Int, w: Float, z: Float, dashed: Boolean = false) {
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
            if (dashed) poly.pattern(listOf(Dash(dp * 5f), Gap(dp * 6f)))
            lines += g.addPolyline(poly)
        }
        fun foreground(path: List<Point>, color: String, dashed: Boolean = false) {
            paint(path, Color.WHITE, 8f, 10f)
            paint(path, tint(color), 5f, 11f, dashed)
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
        if (run != null && !onFoot) {
            val path = run.path.points
            if (run.gaps.isEmpty()) foreground(path, run.service.line.color, run.schematic)
            else {
                var i = 0
                for (gap in run.gaps) {
                    if (gap.first !in i..path.lastIndex || gap.last !in gap.first..path.lastIndex)
                        continue
                    foreground(path.subList(i, gap.first + 1), run.service.line.color)
                    foreground(path.subList(gap.first, gap.last + 1), run.service.line.color, true)
                    i = gap.last
                }
                foreground(path.subList(i, path.size), run.service.line.color)
            }
        }
        selected?.let { foreground(it.path, model.line!!.line.color) }
        route?.legs?.forEach { foreground(it.path, it.service.line.color, it.schematic) }
        route?.paths?.values?.forEach { foreground(it.foot.path.points, "#205eff", true) }
        walking?.let { foreground(it.path.points, "#205eff") }
    }

    private fun updatePins(force: Boolean) {
        val g = map ?: return
        val calls = model.run?.takeIf { focused }
        val key =
            listOf(
                model.area.stops,
                calls?.path,
                model.page,
                model.selectedStop,
                driver,
                model.branch,
                model.line,
            )
        if (!force && stopKey == key) return
        stopKey = key
        stops.forEach { it.remove() }
        stops.clear()
        val camera = g.cameraPosition
        if (driver || onFoot || camera.zoom < 12f) return
        val pt = g.projection
        val now = System.currentTimeMillis() / 1000.0
        val used = ArrayList<android.graphics.RectF>()
        fun visible(x: Float, y: Float) =
            x in 0f..width.toFloat() && y in top.toFloat()..(height - insetBottom).toFloat()
        for (vehicle in fleet.take(36)) {
            val p = pt.toScreenLocation(vehicle.pose(now)?.point?.location() ?: continue)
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
                    candidates.sortedBy { it.point.distance(camera.target.point()) })
                .distinctBy { it.id }
        var names = 0
        for (stop in ranked) {
            if (stops.size >= 45) break
            val pixel = pt.toScreenLocation(stop.point.location())
            val x = pixel.x.toFloat()
            val y = pixel.y.toFloat()
            if (!visible(x, y)) continue
            val half = (min(25, stop.pin.length) * 3.9f + 10) * dp
            val rect = android.graphics.RectF(x - half, y - 34 * dp, x + half, y + 4 * dp)
            val named =
                important?.id == stop.id ||
                    (camera.zoom >= 13.5f &&
                        names < 10 &&
                        used.none { android.graphics.RectF.intersects(it, rect) })
            if (!named && (camera.zoom < 14 || used.any { it.contains(x, y) })) continue
            if (named) {
                used += rect
                names++
            } else used.add(android.graphics.RectF(x - 8 * dp, y - 8 * dp, x + 8 * dp, y + 8 * dp))
            val icon =
                if (named) bitmap(stop.pin, Color.WHITE) else bitmap("", 0xff192231.toInt(), 11)
            val marker =
                g.addMarker(
                    MarkerOptions()
                        .position(stop.point.location())
                        .title(stop.name)
                        .icon(icon)
                        .anchor(0.5f, if (named) 1f else 0.5f)
                        .zIndex(if (named) 43f else 41f),
                ) ?: continue
            marker.tag = stop
            stops.add(marker)
        }
    }

    private fun schedule() {
        if (framePending || !visible || destroyed || map == null) return
        if (fleet.isEmpty() && model.follow == Follow.NONE && labels.isEmpty()) return
        framePending = true
        val ms = if (model.follow == Follow.NONE) 54L else 25L
        postOnAnimationDelayed(ticker, max(0L, ms - (SystemClock.uptimeMillis() - frameTime)))
    }

    private val ticker = Runnable {
        framePending = false
        if (visible && !destroyed) {
            frameTime = SystemClock.uptimeMillis()
            followTarget()
            drawVehicles()
            if (lastMotion > frameTime - 1000L || model.follow != Follow.NONE) schedule()
            else if (fleet.isNotEmpty()) {
                framePending = true
                postDelayed(thisTick, 850)
            }
        }
    }
    private val thisTick: Runnable
        get() = ticker

    private fun guiding(): MapPose? {
        val frame = model.frame ?: return null
        val path = frame.ride?.pattern?.path
        val snap = frame.tracking
        if (snap != null && path != null && !snap.away) {
            val offset =
                if (
                    frame.source == Source.PEERS &&
                        frame.assistedStep != null &&
                        frame.assistedAt != null
                )
                    RideSignal(frame.assistedStep, frame.assistedAt).offset(frame.ride)
                        ?: snap.offset
                else snap.offset
            return MapPose(path.at(offset), path, offset)
        }
        val fix = model.fix ?: return null
        val foot = walk?.path.takeIf { onFoot } ?: return MapPose(fix.point, null, 0.0)
        val offset = foot.total * frame.progress / 1000.0
        return MapPose(fix.point, foot, offset)
    }

    private fun followTarget() {
        val g = map ?: return
        val follow = model.follow
        if (animating || startGesture != null || follow == Follow.NONE) return
        val pose =
            when (follow) {
                Follow.USER -> model.fix?.let { MapPose(it.point, null, 0.0) }
                Follow.GUIDE -> guiding()
                else -> fleet.firstOrNull()?.pose(System.currentTimeMillis() / 1000.0)
            } ?: return
        val camera = g.cameraPosition
        val from = camera.target.point()
        val difference = from.distance(pose.point)
        val desired =
            if (driver || follow == Follow.GUIDE)
                (if (onFoot) heading else null) ?: pose.heading(span = 9.0)
            else null
        val yaw = desired?.let { turnDelta(camera.bearing.toDouble(), it) } ?: 0.0
        if (difference < 0.12 && abs(yaw) < 0.65) return
        val easing = if (SystemClock.elapsedRealtime() - centeredAt < 500) 0.15 else 0.42
        val next = from.mix(pose.point, if (difference < 0.5) 1.0 else easing)
        val position =
            CameraPosition.builder(camera)
                .target(next.location())
                .bearing((camera.bearing + yaw.coerceIn(-28.0, 28.0) * 0.27).toFloat())
                .build()
        lastFollowFrame = SystemClock.elapsedRealtime()
        centering = true
        try {
            g.moveCamera(CameraUpdateFactory.newCameraPosition(position))
        } finally {
            centering = false
        }
        ground = null
    }

    private fun lens(g: GoogleMap): GroundLens? {
        ground?.let {
            return it
        }
        val cx = width / 2
        val cy = (height + insetTop - insetBottom) / 2
        val d = minOf(width / 4, cy / 2, (height - cy) / 2, (90 * dp).roundToInt())
        val projection = g.projection
        ground =
            GroundLens.read(cx, cy, d, height) { x, y ->
                projection.fromScreenLocation(android.graphics.Point(x, y))?.point()
            }
        return ground
    }

    private fun drawVehicles() {
        val g = map ?: return
        if (!visible || width < 4 || height < 4 || destroyed) return
        val camera = g.cameraPosition
        val view = if (camera.zoom >= 11 && model.vehicles3d && !driver) lens(g) else null
        val list = ArrayList<DrawCar>(min(24, fleet.size))
        keep.clear()
        hits.clear()
        placed.clear()
        val stamp = System.currentTimeMillis() / 1000.0
        val projection by lazy { g.projection }
        if (camera.zoom >= 11 && !driver && !onFoot)
            for (item in fleet) {
                val pose =
                    (if (active && model.frame?.tracking != null) guiding() else null)
                        ?: item.pose(stamp)
                        ?: continue
                val at =
                    view?.project(pose.point)
                        ?: projection.toScreenLocation(pose.point.location()).let {
                            GroundLens.Screen(it.x.toFloat(), it.y.toFloat(), 0.0)
                        }
                if (
                    at.x < -72 * dp ||
                        at.x > width + 72 * dp ||
                        at.y < -64 * dp ||
                        at.y > height - insetBottom + 64 * dp
                )
                    continue
                if (
                    camera.zoom < 16.75 &&
                        placed.any { abs(it.x - at.x) < 38 * dp && abs(it.y - at.y) < 34 * dp }
                )
                    continue
                val id = item.key.id
                if (!keep.add(id)) continue
                placed.add(at)
                val shape = cars.models[item.family]
                var lift = 0.5f
                if (
                    view != null &&
                        shape != null &&
                        at.ppm > 0 &&
                        list.size < 24 &&
                        camera.zoom >= 13
                ) {
                    val minDp = if (item.service.line.mode == "train") 66 else 40
                    val desired =
                        max(
                            at.ppm * shape.length,
                            minDp * dp * min(1.3, max(0.6, (camera.zoom - 10) / 5.0)),
                        )
                    val scale = min(320 * dp.toDouble(), desired) / shape.length
                    val parts = shape.poses(pose, view.bearing, scale / at.ppm)
                    if (parts != null) {
                        list.add(DrawCar(shape, at.x, at.y, scale.toFloat(), parts))
                        hits.add(Hit(at, item.key))
                        lift = 1.18f + min(1.6f, (shape.height * scale / (28 * dp)).toFloat())
                    }
                }
                val label =
                    labels[id]
                        ?: g.addMarker(
                                MarkerOptions()
                                    .position(pose.point.location())
                                    .icon(
                                        bitmap(
                                            item.service.line.name,
                                            tint(item.service.line.color),
                                        ),
                                    )
                                    .title(item.service.label + " · " + item.service.destination)
                                    .zIndex(90f),
                            )
                            ?.also {
                                it.tag = item.key
                                labels[id] = it
                            }
                        ?: continue
                if (label.position != pose.point.location()) {
                    lastMotion = SystemClock.uptimeMillis()
                    label.position = pose.point.location()
                }
                label.setAnchor(0.5f, lift)
                if (keep.size >= 58) break
            }
        val stale = labels.keys.filterNot(keep::contains)
        for (id in stale) labels.remove(id)?.remove()
        cars.display(list, view)
    }
}
