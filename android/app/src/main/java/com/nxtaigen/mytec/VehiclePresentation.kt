package com.nxtaigen.mytec

import androidx.compose.ui.geometry.Rect
import kotlin.math.*

// Use the measured course while moving. Never turn on stationary GPS noise.
internal fun travelBearing(from: Fix?, to: Fix): Double? {
    if (to.accuracy > 30 || (to.speed != null && to.speed < 0.8)) return null
    if (to.course != null && (to.speed ?: 0.0) >= 1.15 && to.course.isFinite()) return to.course
    if (from == null || to.time - from.time !in 1..10 || from.accuracy > 30) return null
    val d = from.point.distance(to.point)
    if (d < max(5.0, 0.65 * (from.accuracy + to.accuracy)) || d > 65 * (to.time - from.time) + 20)
        return null
    return from.point.bearing(to.point)
}

internal fun compassBearing(
    course: Pair<Double, Long>?,
    now: Long,
    compass: Double?,
    compassRecent: Boolean,
    preferCourse: Boolean = true,
): Double? {
    if (!preferCourse && compassRecent && compass != null && compass.isFinite()) return compass
    if (course != null && now - course.second in 0..5 && course.first.isFinite())
        return course.first
    return compass?.takeIf { compassRecent && it.isFinite() }
}

// Hysteresis keeps a brisk walk from switching north references at each fix.
internal fun useTravelCourse(wasDriving: Boolean, speed: Double?): Boolean =
    speed != null && speed.isFinite() && speed >= if (wasDriving) 2.0 else 3.0

// When the device stands upright its top edge points into the sky. Blend
// toward the back camera axis before that projection becomes singular.
// The input has already been remapped to the current display orientation.
internal fun screenAzimuth(matrix: FloatArray): Double? {
    val tilt = matrix[7].toDouble()
    val mix = ((abs(tilt) - 0.58) / 0.32).coerceIn(0.0, 1.0)
    val weight = mix * mix * (3 - 2 * mix)
    val east = (1 - weight) * matrix[1] - sign(tilt) * weight * matrix[2]
    val north = (1 - weight) * matrix[4] - sign(tilt) * weight * matrix[5]
    if (!east.isFinite() || !north.isFinite() || hypot(east, north) < 0.2) return null
    return Math.toDegrees(atan2(east, north))
}

// Ease the most recent absolute heading once, on the display clock. Reading
// the last submitted angle avoids feeding an older asynchronous SDK frame
// back into the filter, which otherwise produces a visible step backwards.
internal class BearingMotion {
    private var last: Double? = null
    private var frame = 0L

    fun reset() {
        last = null
    }

    fun sample(
        current: Double,
        goal: Double?,
        ms: Long,
        animate: Boolean,
        onBoard: Boolean = false,
    ): Double {
        if (goal == null || !goal.isFinite()) {
            reset()
            return current
        }
        val dt = ms - frame
        val previous = last?.takeIf { dt in 0..180 && abs(turnDelta(current, it)) < 32 }
        val start = previous ?: current
        val step = if (previous == null) 16.0 else dt.coerceIn(0, 42).toDouble()
        val turn = turnDelta(start, goal)
        val amount = abs(turn)
        // The map and the 3D vehicles are drawn on separate surfaces. During
        // a catch-up on a bend, limit camera yaw to four degrees per frame
        // without changing the speed of the vehicle or the walking compass.
        val tau =
            when {
                onBoard -> 145.0
                amount < 2 -> 95.0
                amount < 15 -> 70.0
                else -> 58.0
            }
        val maxStep = (if (onBoard) 0.095 else 0.52) * step
        val angle =
            when {
                !animate -> goal
                amount <= 0.12 -> start
                else -> start + (turn * (1 - exp(-step / tau))).coerceIn(-maxStep, maxStep)
            }
        frame = ms
        last = angle
        return angle
    }
}

// Presentation only. The dot and its camera sample the same point on the
// monotonic clock. Neither that point nor its velocity leaves this view.
internal class LocationPresentation {
    private var fix: Fix? = null
    private var from: Point? = null
    private var to: Point? = null
    private var epoch = 0L
    private var horizon = 0L
    private var correction = 0L

    fun update(next: Fix?, ms: Long, animate: Boolean) {
        if (next == fix) return
        val old = fix
        val current = point(ms)
        fix = next
        from = next?.point
        to = next?.point
        epoch = ms
        correction = 0
        horizon = 0
        if (!animate || next == null || next.accuracy > 35) return
        val sample = next.measuredAtMs ?: ms
        val age = ms - sample
        if (age !in 0L..1500L) return
        val period = if (old?.measuredAtMs != null) sample - old.measuredAtMs else 1000L
        if (old != null && current != null && period in 1L..5000L && old.accuracy <= 35) {
            val gap = current.distance(next.point)
            if (gap > 65 * (period / 1000.0) + max(old.accuracy, next.accuracy)) return
            if (gap > 0.1) {
                from = current
                correction = (period * 0.75).toLong().coerceIn(260L, 1000L)
            }
        }
        // Extrapolate at most one short interval from a reliable course.
        // Tight bounds limit overshoot at corners and on loss of reception.
        val speed = next.speed ?: return
        val heading = next.course ?: return
        if (!heading.isFinite() || speed !in 1.15..60.0 || next.accuracy > 20 || age > 700) return
        horizon = minOf(1250L - age, (16000 / speed).toLong())
        val metres = horizon * 0.001 * speed
        val angle = Math.toRadians(heading)
        to =
            Point(
                next.point.lon +
                    sin(angle) * metres / (111195 * cos(Math.toRadians(next.point.lat))),
                next.point.lat + cos(angle) * metres / 111195,
            )
    }

    fun moving(ms: Long) = ms - epoch < max(correction, horizon)

    fun point(ms: Long): Point? {
        val sample = fix?.point ?: return null
        val elapsed = (ms - epoch).coerceAtLeast(0)
        val start = from ?: return sample
        val end = to ?: return sample
        if (elapsed >= max(correction, horizon)) return end
        val weight = if (correction == 0L) 1.0 else min(1.0, elapsed.toDouble() / correction)
        val basis = start.mix(sample, weight)
        if (horizon == 0L) return basis
        val advance = min(1.0, elapsed.toDouble() / horizon)
        return Point(
            basis.lon + (end.lon - sample.lon) * advance,
            basis.lat + (end.lat - sample.lat) * advance,
        )
    }
}

internal fun correctionSeconds(metres: Double, rate: Double): Double {
    val ordinary = 0.35 + abs(metres) / rate
    return (ordinary - max(0.0, ordinary - 5.2) * 0.55).coerceIn(0.6, 14.0)
}

// Match vehicleCorrection.ts. Ease the error, not the distance the vehicle
// travels during catch-up. Equal incoming and outgoing speeds stay linear.
internal data class RouteCorrection(
    val from: Double,
    val target: Double,
    val start: Double,
    val duration: Double,
    val speed: Double,
    val catchUp: Boolean = false,
) {
    fun offset(current: Double, now: Double): Double {
        val t = ((now - start) / duration).coerceIn(0.0, 1.0)
        if (t >= 1) return current
        val blend = t * t * (3 - 2 * t)
        val travel = (current - target) * t * (2 - t)
        val inertia = speed * duration * t * (1 - t) * (1 - t)
        val shown = from + (target - from) * blend + travel + inertia
        return if (catchUp) max(from, shown)
        else shown.coerceIn(min(from, current), max(from, current))
    }
}

// One short correction per new observation, always along its actual path.
// Camera frames, fetch retries and unchanged reports never restart the clock.
internal class VehiclePresentation {
    private var corrections = mutableMapOf<RunKey, RouteCorrection>()
    var correctingUntil = 0.0
        private set

    private var known = emptyMap<RunKey, MapVehicle>()

    fun update(fleet: List<MapVehicle>, now: Double, animate: Boolean) {
        val next = mutableMapOf<RunKey, RouteCorrection>()
        if (animate)
            for (vehicle in fleet) {
                val old = known[vehicle.key] ?: continue
                if (
                    old.source != vehicle.source ||
                        old.time > vehicle.time ||
                        vehicle.time - old.time >= (if (vehicle.source == "network") 90 else 46)
                )
                    continue
                if (
                    old.time == vehicle.time &&
                        old.point == vehicle.point &&
                        old.origin == vehicle.origin
                ) {
                    corrections[vehicle.key]?.let { next[vehicle.key] = it }
                    continue
                }
                if (old.time == vehicle.time) continue
                val earlier = pose(old, now - 0.1)
                val from = pose(old, now) ?: continue
                val target = vehicle.pose(now) ?: continue
                val path = target.path ?: continue
                // A clipped trace slides at each update. Its origin keeps us on
                // the same branch even at a crossing or a U-turn.
                val start =
                    if (old.origin != null && vehicle.origin != null && from.path != null)
                        old.origin + from.offset - vehicle.origin
                    else path.project(from.point).offset
                val delta = target.offset - start
                if (
                    start !in 0.0..path.total ||
                        abs(delta) < 0.2 ||
                        path.at(start).distance(from.point) > 3 ||
                        target.point.distance(path.at(target.offset)) > 2
                )
                    continue
                val rate =
                    when (vehicle.service.line.mode) {
                        "train" -> 52.0
                        "bus" -> 19.0
                        else -> 25.0
                    }
                val duration = correctionSeconds(delta, rate)
                val forward =
                    if (delta < 0) vehicle.advance(now + 1) - vehicle.advance(now) else 0.0
                val wait =
                    if (forward > 0) max(duration, -1.7 * delta / forward).coerceAtMost(14.0)
                    else duration
                val catchUp =
                    forward > 0 && vehicle.advance(now + wait) - vehicle.advance(now) >= -delta
                val speed =
                    ((from.offset - (earlier?.offset ?: from.offset)) * 10).coerceIn(
                        0.0,
                        rate * 1.5,
                    )
                next[vehicle.key] =
                    RouteCorrection(
                        start,
                        target.offset,
                        now,
                        if (catchUp) wait else duration,
                        speed,
                        catchUp,
                    )
            }
        corrections = next
        correctingUntil = next.values.maxOfOrNull { it.start + it.duration } ?: 0.0
        known = fleet.associateBy { it.key }
    }

    fun pose(item: MapVehicle, now: Double): MapPose? {
        val target = item.pose(now) ?: return null
        val shift = corrections[item.key] ?: return target
        val path = target.path ?: return target
        if (now >= shift.start + shift.duration) {
            corrections.remove(item.key)
            return target
        }
        val s = shift.offset(target.offset, now)
        return target.copy(point = path.at(s), offset = s)
    }
}

// Interpolate distances on the actual polyline, never across a bend or a
// transfer. This is purely visual. The tracker and its alerts own the clock.
internal class RidePresentation {
    private var ride: Ride? = null
    private var pace = RidePace()

    fun reset() {
        if (ride != null) pace = RidePace()
        ride = null
    }

    fun moving(ms: Long) = pace.moving(ms / 1000.0)

    fun pose(
        frame: Frame?,
        ms: Long,
        animate: Boolean,
        now: Double? = null,
        vehicle: MapVehicle? = null,
        acceleration: RideAcceleration? = null,
    ): MapPose? {
        val active = frame?.ride
        val base = targetOffset(frame)
        val snap = frame?.tracking
        if (active == null || base == null || snap == null) {
            reset()
            return null
        }
        val path = active.pattern.path
        if (!animate || frame.source == Source.USER) {
            reset()
            return MapPose(path.at(base), path, base)
        }
        if (ride !== active) {
            reset()
            ride = active
        }
        val train = active.trip.operator == "sncb"
        val phone = snap.pace?.takeIf { frame.source == Source.PHONE && snap.stop == null }
        val sample =
            if (now != null && frame.source == Source.CLOCK)
                frame.displayEstimate?.sample(active, now)
            else null
        val advance =
            if (now != null && vehicle != null && followsReport(frame, vehicle, now))
                vehicle.advance(now)
            else null
        val reference =
            when {
                phone != null -> phone.at / 1000.0
                sample != null -> frame.displayEstimate!!.curve.issued.toDouble()
                frame.source == Source.PEERS -> frame.assistedAt?.toDouble() ?: 0.0
                else -> snap.measuredAt.toDouble()
            }
        val nextStop = active.stops.getOrNull(snap.next)?.offset ?: active.last.offset
        val projected = phone?.travel(ms) ?: advance
        val value =
            when {
                sample != null -> sample
                projected != null -> base + min(projected, max(0.0, nextStop - base))
                else -> base
            }.coerceIn(active.first.offset, active.last.offset)
        val clock = ms / 1000.0
        val rolling = sample != null || projected != null
        val stopped =
            if (sample != null) frame.current != null && abs(sample - base) < 0.2
            else
                snap.stop != null ||
                    value >= active.last.offset ||
                    projected != null && value >= nextStop
        val a =
            if (rolling && !stopped && acceleration != null && !snap.offRoute)
                acceleration.along(clock, path.at(value - 6).bearing(path.at(value + 6)))
            else null
        val ceiling =
            if (rolling && value <= nextStop) min(active.last.offset, nextStop)
            else active.last.offset
        val shown =
            pace.position(
                value,
                clock,
                frame.source,
                reference,
                rolling,
                stopped,
                a,
                active.first.offset,
                ceiling,
                if (train) 52.0 else 25.0,
            )
        return MapPose(path.at(shown), path, shown)
    }

    companion object {
        private val rideStages = setOf(Stage.RIDE, Stage.ALIGHT)

        fun targetOffset(frame: Frame?): Double? {
            val active = frame?.ride ?: return null
            val snap = frame.tracking ?: return null
            if (
                frame.stage !in rideStages ||
                    snap.away ||
                    frame.away ||
                    frame.source == Source.STALE ||
                    frame.source == Source.WAIT ||
                    !snap.offset.isFinite()
            )
                return null
            val point =
                if (
                    frame.source == Source.PEERS &&
                        frame.assistedStep != null &&
                        frame.assistedAt != null
                )
                    RideSignal(frame.assistedStep, frame.assistedAt).offset(active) ?: snap.offset
                else if (frame.source == Source.CLOCK) frame.displayEstimate?.offset ?: snap.offset
                else snap.offset
            return point.coerceIn(active.first.offset, active.last.offset)
        }

        // Keep the normal animated trace only for the precise observation
        // accepted by guidance, never for a different service or phone fix.
        fun followsReport(frame: Frame?, item: MapVehicle, now: Double): Boolean {
            val ride = frame?.ride ?: return false
            val progress = frame.tracking ?: return false
            return frame.stage in rideStages &&
                frame.source == Source.TEC &&
                !frame.away &&
                !progress.away &&
                progress.stop == null &&
                item.source == "gps" &&
                item.key.ref == ride.trip.id &&
                item.key.operator == ride.trip.operator &&
                item.key.day == ride.date.toString() &&
                item.time == progress.measuredAt &&
                item.fresh(now) &&
                item.point.distance(ride.pattern.path.at(progress.offset)) <= 32
        }

        // A resumed ride may have neither a fresh phone location nor a
        // network response. Start at its boarding stop rather than the depot.
        fun initialPose(plan: Plan, frame: Frame?): MapPose? {
            if (frame?.stage == Stage.WALK || frame?.stage == Stage.DONE) return null
            val ride =
                frame?.ride
                    ?: plan.rides.firstOrNull()?.takeIf { plan.before == null }
                    ?: return null
            if (plan.rides.none { it === ride }) return null
            val offset = targetOffset(frame) ?: ride.first.offset
            val path = ride.pattern.path
            return MapPose(path.at(offset), path, offset)
        }

        fun symbol(frame: Frame?, plan: Plan?, selected: RunKey?): RideModel? {
            val current = frame?.ride ?: return null
            val icon = plan?.rideModel ?: return null
            return icon.takeIf {
                frame.stage in rideStages &&
                    current === plan.rides.singleOrNull() &&
                    icon.key == selected &&
                    icon.key.ref == current.trip.id &&
                    icon.key.operator == current.trip.operator &&
                    icon.key.day == current.date.toString()
            }
        }
    }
}

// The SDK can still return the previous frame. Integrate from the last
// requested centre. A normal frame follows the displayed vehicle exactly.
// A discontinuity (e.g. a signal returning after a tunnel) gets one rejoin.
internal class FollowMotion {
    companion object {
        // Double-tap zoom can move the SDK's target towards the finger.
        // Let the camera rejoin the vehicle. Only a separate drag unlocks it.
        fun draggedAway(metres: Double, zoomDelta: Float) = metres > 2 && abs(zoomDelta) < 0.04f
    }

    private var point: Point? = null
    private var lastTarget: Point? = null
    private var lastFrame = 0L
    private var from: Point? = null
    private var started = 0L
    private var duration = 0.0

    fun reset() {
        point = null
        lastTarget = null
        from = null
    }

    fun sample(
        current: Point,
        target: Point,
        ms: Long,
        animate: Boolean,
        onRoute: Boolean = false,
    ): Point {
        val start = point ?: current
        // At a bend, a second straight-line pan cuts across the track. Allow
        // the route animator its elapsed travel even when a frame is missed.
        val threshold =
            when {
                lastTarget == null -> 0.3
                onRoute -> max(9.0, (ms - lastFrame).coerceIn(0L, 1000L) * 0.095)
                else -> 9.0
            }
        lastFrame = ms
        val jump = (lastTarget ?: current).distance(target)
        lastTarget = target
        if (!animate) from = null
        // Keep the original deadline while the target moves. A slow renderer
        // can receive several large deltas before the first rejoin has finished.
        else if (jump > threshold && from == null) {
            from = start
            started = ms
            duration = (320 + start.distance(target) * 4).coerceIn(380.0, 1400.0)
        }
        val anchor = from
        val next =
            if (anchor == null || ms - started >= duration) {
                from = null
                target
            } else {
                val t = ((ms - started) / duration).coerceIn(0.0, 1.0)
                anchor.mix(target, t * t * (3 - 2 * t))
            }
        point = next
        return next
    }

    val moving
        get() = from != null
}

// Screen-space bounds of the body and its label. Keep the actual coordinates
// unchanged, including on opposing lanes and in curves. Units are pixels.
internal class VehicleFootprint(
    val x: Float,
    val y: Float,
    length: Double,
    heading: Double,
    tilt: Double,
    private val dp: Float,
    private var textWidth: Float,
    lift: Float,
) {
    private val theta = Math.toRadians(heading)
    private val dx = sin(theta) * length / 2
    private val dy = -cos(theta) * cos(Math.toRadians(tilt)) * length / 2
    private val hx = abs(dx) + max(6.0 * dp, length * 0.075)
    private val hy = abs(dy) + max(7.0 * dp, length * 0.085)
    private val labelY = y + (0.5f - lift) * 28 * dp

    private var labelX = x
    val anchorX: Float
        get() = 0.5f + (x - labelX) / textWidth

    // Only the badge may move away from a control or the edge of the screen.
    // The vehicle, its hit point and its geographic position stay on the route.
    fun placeLabel(width: Float, viewportWidth: Int, tools: Rect?) {
        textWidth = width
        val half = width / 2
        var left = 4 * dp
        var right = viewportWidth - left
        if (tools != null && labelY + 14 * dp > tools.top && labelY - 14 * dp < tools.bottom) {
            if (tools.center.x >= viewportWidth / 2f) right = min(right, tools.left)
            else left = max(left, tools.right)
        }
        // Do not drag a marker out from under a wide horizontal control
        // and make it appear to belong to a different road.
        labelX =
            if (x in 0f..viewportWidth.toFloat() && right - left >= width) {
                x.coerceIn(left + half, right - half).coerceIn(x - half, x + half)
            } else x
    }

    // Test the whole vehicle, including the first and last carriages.
    // Avoid the empty corners of a diagonal model's bounding box.
    fun distanceToBody(px: Int, py: Int): Double {
        val u = px - x
        val v = py - y
        val span = dx * dx + dy * dy
        val t = if (span > 0) ((u * dx + v * dy) / span).coerceIn(-1.0, 1.0) else 0.0
        return hypot(u - t * dx, v - t * dy) / dp
    }

    // A wide row of controls can leave no safe position for a caption.
    // The vehicle stays tappable until it leaves the map.
    fun labelFits(width: Int, top: Int, bottom: Int, tools: Rect?): Boolean {
        val n = labelY - 14 * dp
        val s = labelY + 14 * dp
        val w = labelX - textWidth / 2
        val e = labelX + textWidth / 2
        if (n < top || s > bottom || w < 0 || e > width) return false
        if (n < bottom && s > bottom - 39 * dp && w < 128 * dp) return false
        return tools == null ||
            w >= tools.right ||
            e <= tools.left ||
            n >= tools.bottom ||
            s <= tools.top
    }

    fun overlaps(other: VehicleFootprint, margin: Float = 0f): Boolean {
        val ax = abs(other.x - x)
        return (ax < hx + other.hx + margin && abs(other.y - y) < hy + other.hy + margin) ||
            (abs(other.labelX - labelX) < (textWidth + other.textWidth) / 2 + 2 * dp + margin &&
                abs(other.labelY - labelY) < 30 * dp + margin) ||
            (abs(other.x - labelX) < textWidth / 2 + other.hx + margin &&
                abs(other.y - labelY) < 14 * dp + other.hy + margin) ||
            (abs(other.labelX - x) < other.textWidth / 2 + hx + margin &&
                abs(y - other.labelY) < 14 * dp + hy + margin)
    }
}

internal fun fleetName(group: List<PublicService>): String {
    val labels = group.map { it.line.name }.distinct()
    return if (labels.size == 1) {
        if (group.size == 1) labels.first() else labels.first() + " ×" + group.size
    } else if (group.size == 2) labels.joinToString(" · ")
    else labels.take(2).joinToString(" · ") + " +" + (group.size - 2)
}
