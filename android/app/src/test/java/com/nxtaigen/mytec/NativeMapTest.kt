package com.nxtaigen.mytec

import java.io.File
import kotlin.math.*
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class NativeMapTest {
    private val a = Point(4.439026, 50.403964)
    private val b = Point(4.443, 50.405)
    private val c = Point(4.455, 50.408)
    private val line = Line("sncb:1", "sncb", "train", "S61", "Charleroi-Central", "#005c2b")
    private val key = RunKey("A", "2026-12-15", "sncb")
    private val train = PublicService(key, line, "Charleroi-Central", "4181")

    @Test
    fun longJourneysUseHoursAndRoundOnlyOnce() {
        assertEquals("1 min", journeyDuration(45))
        assertEquals("59 min", journeyDuration(3540))
        assertEquals("1 h 00", journeyDuration(3541))
        assertEquals("2 h 05", journeyDuration(7500))
    }

    @Test
    fun theDisplayedDelayFollowsArrivalOrDepartureDuringAPause() {
        val pause = ServiceTime(1560, 1560, 1440, 1560, "", "updated", false, true, true)
        assertEquals(2L, pause.minutesLate(departing = false))
        assertEquals(0L, pause.minutesLate(departing = true))
        assertEquals(1L, pause.copy(arrival = 1500, plannedArrival = 1499).minutesLate(false))
    }

    @Test
    fun liveRowsUseFreshTrafficAndNeverPromiseAPastTime() {
        val scheduled = ServiceTime(1440, 1500, 1440, 1500, "", "planned", false, true, true)
        val delayed = scheduled.copy(road = RoadEstimate(1500, 120, true))
        assertEquals(120L, delayed.forecastDelay(1535))
        assertEquals(0L, delayed.forecastDelay(1499))
        assertEquals(0L, delayed.copy(status = "updated").forecastDelay(1535))
        assertEquals(0L, delayed.forecastDelay(1536))
        assertEquals(1560L, delayed.passage(1535, false))
        assertEquals(1620L, delayed.passage(1535, true))
        val pause = scheduled.copy(road = RoadEstimate(1500, 120, true, departureDelay = 60))
        assertEquals(1560L, pause.passage(1535, false))
        assertEquals(1560L, pause.passage(1535, true))
        assertEquals(60L, pause.traffic(1535)?.delay)
        val recovered = scheduled.copy(road = RoadEstimate(1500, 60, false, departureDelay = 0))
        assertNull(recovered.traffic(1500))
        assertEquals(1500L, recovered.passage(1500, true))
        assertNull(delayed.passage(1536, false))
        assertNull(delayed.copy(status = "updated").passage(1520, false))
        assertNull(delayed.copy(status = "skipped").passage(1520, true))
        assertEquals(1440L, scheduled.passage(1499, false))
        assertNull(scheduled.passage(1500, false))
        assertEquals(1500L, delayed.departure)
    }

    private fun service(): JSONObject {
        val coords = listOf(a, b, c)
        val calls = JSONArray()
        for ((i, p) in coords.withIndex()) {
            val t = 1500 + i * 120
            val station = Place("Gare $i", p, "sncb:$i", "sncb", listOf("train"))
            calls.put(
                JSONObject()
                    .put("stop", station.stored())
                    .put("scheduled", t + 30)
                    .put("scheduledArrival", t)
                    .put("arrival", t + 600)
                    .put("departure", t + 630)
                    .put("board", i < 2)
                    .put("alight", i > 0)
                    .put("status", "updated")
                    .put("platform", "10"),
            )
        }
        return JSONObject()
            .put("line", line.json())
            .put("ref", key.ref)
            .put("day", key.day)
            .put("destination", train.destination)
            .put("number", "4181")
            .put("calls", calls)
            .put("path", JSONArray(coords.map(Point::json)))
            .put("offsets", JSONArray("[0,1,2]"))
            .put("platformKey", "10")
            .put(
                "display",
                JSONObject()
                    .put("at", 2080)
                    .put("index", 0)
                    .put("tunnels", JSONArray("[[125,350]]")),
            )
    }

    @Test
    fun recentTrainIsOnItsPlatformAndLateUpdatesStayLate() {
        val raw = service()
        val run = MapRun.read(raw)
        assertEquals(600, run.calls.first().time.arrival - run.calls.first().time.plannedArrival)
        assertEquals("10", run.calls.first().time.platform)
        assertEquals(1, run.tunnels.size)
        assertTrue(run.canBoard(0, 2, 2100))
        assertFalse(run.canBoard(2, 0, 2100))
        assertEquals(train, run.service)
        assertEquals(a, run.path.at(0.0))
        val arrival = run.calls.last().time.arrival
        val changes = raw.getJSONArray("calls")
        changes.getJSONObject(2).put("arrival", arrival + 50)
        raw.remove("path")
        val next = requireNotNull(run.updated(raw))
        assertSame(run.path, next.path)
        assertEquals(arrival + 50, next.calls.last().time.arrival)
        assertEquals(run.tunnels, next.tunnels)
        raw.put("platformKey", "1")
        assertNull(run.updated(raw))
        raw.put("platformKey", "10")
        changes.getJSONObject(0).put("scheduledArrival", 1000)
        assertNull(run.updated(raw))
        changes.getJSONObject(0).put("scheduledArrival", 1500)
        changes.getJSONObject(2).getJSONObject("stop").put("id", "sncb:wrong")
        assertNull(run.updated(raw))
    }

    @Test
    fun nextLegRequiresTheSameDateDirectionOperatorAndPlatformPair() {
        val run = MapRun.read(service())
        val legs =
            (0..1).map { i ->
                Leg(train, run.calls[i], run.calls[i + 1], i, i + 1, run.path.points, false, 0)
            }
        val trip = Journey(2100, 2360, 0, 0, legs, emptyList())
        val first = run.request(0, 1)
        assertEquals(1, trip.nextLeg(first))
        assertEquals(2, trip.nextLeg(run.request(1, 2)))
        assertNull(trip.nextLeg(first.copy(date = first.date.plusDays(1))))
        assertNull(trip.nextLeg(first.copy(operator = "stib")))
        assertNull(trip.nextLeg(first.copy(first = "sncb:wrong")))
        assertNull(trip.nextLeg(first.copy(last = "sncb:wrong")))
        assertNull(trip.nextLeg(first.copy(from = 1, to = 0)))
        assertNull(trip.nextLeg(null))
    }

    @Test
    fun tunnelAndStopLabelsUseOnlyFreshProgress() {
        val data = service()
        val row = data.getJSONObject("display").put("stopped", true).put("offset", 125.0)
        row.put(
            "motion",
            service().put("coord", a.json()).put("time", 2080).put("source", "updated"),
        )
        val run = MapRun.read(data)
        assertTrue(run.inTunnel(2080))
        assertFalse(run.inTunnel(2126))
        val stops = requireNotNull(run.display)
        assertEquals(tr("Arrêt estimé"), stops.stopLabel(2080))
        assertNull(stops.stopLabel(2126))
        assertEquals(tr("Départ"), stops.copy(pending = true).stopLabel(2080))
        assertFalse(run.copy(display = stops.copy(done = true)).inTunnel(2080))
        assertFalse(run.copy(display = stops.copy(waiting = true)).inTunnel(2080))
        assertFalse(run.copy(display = stops.copy(offset = 350.0)).inTunnel(2080))
        row.getJSONObject("motion").put("source", "gps")
        assertEquals(tr("À l’arrêt"), MapRun.read(data).display?.stopLabel(2080))
    }

    @Test
    fun driverClockShowsDepartureDuringAnIntermediateDwellAndArrivalOnApproach() {
        val data = service()
        val display = data.getJSONObject("display").put("at", 2220).put("index", 1)
        display.put(
            "motion",
            service().put("coord", b.json()).put("time", 2220).put("source", "updated"),
        )
        fun sign() = MapRun.read(data).stopSign(2220)
        assertEquals(2220L, sign()?.at)
        assertEquals(2220L, sign()?.displayedAt)
        display.put("stopped", true)
        assertEquals(2250L, sign()?.at)
        assertEquals(tr("Départ estimé"), sign()?.caption)
        display.put("pending", true)
        assertEquals(2250L, sign()?.at)
        assertEquals(tr("Départ à confirmer"), sign()?.caption)
        display.put("pending", false).put("index", 2)
        assertEquals(2340L, sign()?.at)
        assertEquals(2340L, sign()?.displayedAt)
        assertNull(MapRun.read(data).stopSign(2400))
        display.put("done", true)
        assertNull(sign())
    }

    @Test
    fun onlyActualWalkingLinksMoveTheDepartureAndArrivalDeadlines() {
        val run = MapRun.read(service())
        val first = Leg(train, run.calls[0], run.calls[1], 0, 1, listOf(a, b), false, 50, 15)
        val transfer = Leg(train, run.calls[1], run.calls[2], 1, 2, listOf(b, c), false, 0)
        val ride = Journey(2080, 2340, 0, 0, listOf(first, transfer), emptyList())
        val entrance = Place("Gare", b, run.calls[2].stop.stopId, "sncb")
        assertNull(ride.link(2, null, entrance))
        val final = ride.copy(walk = 55, metres = 50)
        assertNull(final.link(2, null, entrance))
        val destination = Place("Gare", b)
        val start = Place("Départ", c)
        assertEquals(2, final.link(2, start, destination)?.index)
        assertNull(final.link(1, start, destination))
        assertEquals(0, final.link(0, start, destination)?.index)
        assertEquals(105, final.walkingSeconds)
        assertEquals(65, final.walkingMetres)
        val doors = final.copy(legs = listOf(first.copy(access = b), transfer), access = a)
        assertEquals(true, doors.link(0, start, destination)?.measured)
        assertEquals(true, doors.link(2, start, destination)?.measured)
        assertEquals(false, final.link(2, start, destination)?.measured)
        assertEquals(b, doors.link(0, start, destination)?.end?.point)
        assertEquals(a, doors.link(2, start, destination)?.start?.point)
        assertEquals(c, doors.legs.last().to.stop.point)
        fun path(a: Point, b: Point) =
            Pedestrian(Foot(Path(listOf(a, b)), 120, emptyList()), destination, 110, false, null)
        val journey = final.copy(paths = mapOf(0 to path(c, a), 2 to path(c, b), 1 to path(b, c)))
        assertEquals(2010L, journey.leaveAt)
        assertEquals(2460L, journey.arriveAt)
        assertEquals(journey.leaveAt, journey.walkStart(0, 120))
        assertEquals(first.to.time.arrival, journey.walkStart(1, 120))
        assertEquals(journey.arriveAt - 120, journey.walkStart(2, 120))
        val overview = journey.overview(0, start, destination)
        assertEquals(start.point, overview.first())
        assertEquals(destination.point, overview.last())
        assertEquals(listOf(c, b), journey.overview(2, start, destination).distinct())
        assertTrue(journey.transferAtRisk(1, 60))
        assertFalse(journey.transferAtRisk(0, 60))
        assertNotNull(journey.path(start, destination))
        assertNull(journey.path(destination, start.copy(point = a)))
    }

    @Test
    fun deviceQuotaHonoursTheRollingWindow() {
        val policy =
            DirectionsBudget(
                JSONObject().put("maximum", 3).put("daily", 2).put("day", 100).put("window", 300),
            )
        assertEquals("[200]", policy.reserve(200, "[]"))
        assertNull(policy.reserve(200, "[101,151]"))
        assertNull(policy.reserve(400, "[101,151,358]"))
        assertEquals("[151,358,401]", policy.reserve(401, "[101,151,358]"))
        assertNull(policy.reserve(20, "[101,151]"))
    }

    @Test
    fun favoritesOnlyKeepUnmodifiedPublishedTimes() {
        val run = MapRun.read(service())
        val departure = Departure(train, 0, run.calls[0].time)
        val snapshot = Departures(run.calls[0].stop, List(48) { departure }).stored(1200)
        assertEquals(32, snapshot.list("departures").size)
        val published = Departure(snapshot.list("departures").first())
        assertEquals("planned", published.time.status)
        assertFalse(published.time.estimated)
        assertEquals("", published.time.platform)
        assertEquals(1530L, published.time.departure)
        assertEquals(1500L, published.time.arrival)
    }

    @Test
    fun badgeClearsBothHalvesOfABendingMetro() {
        val model = FleetModel(2, 12.0, 25.0, 3.5, 0, 15)
        val halves = floatArrayOf(-6f, 0f, 1f, 0f, 0f, 0f, 0f, 0f, 0f, 6f, 0f, 1f)
        assertEquals(24.0, model.clearance(halves, 2.0, 0.0), 0.01)
        assertEquals(7.0, model.clearance(halves, 2.0, Math.PI / 2), 0.01)
    }

    @Test
    fun cameraRaysMatchAtAllTiltsAndZoomLevels() {
        val cx = 540
        val cy = 887
        val f = 2738.0
        val rad = PI / 180
        val y = asinh(tan(a.lat * rad))
        for (z in listOf(12.2, 15.8, 18.75, 20.0)) for (t in listOf(0.0, 33.0, 58.4, 67.5)) {
            for (az in listOf(0.0, 27.0, 183.0, 331.0)) {
                val tilt = t * rad
                val yaw = az * rad
                val s = 768 * 2.0.pow(z) / (2 * PI)
                fun ray(px: Int, py: Int): Point {
                    val h = cy - py
                    val forward = h / (cos(tilt) - sin(tilt) * h / f)
                    val lateral = (px - cx) * (1 + forward * sin(tilt) / f)
                    val dx = (lateral * cos(yaw) + forward * sin(yaw)) / s
                    val dy = (forward * cos(yaw) - lateral * sin(yaw)) / s
                    return Point(a.lon + dx / rad, atan(sinh(y + dy)) / rad)
                }
                val lens = requireNotNull(GroundLens.read(cx, cy, 160, 2140, ::ray))
                for (u in listOf(25, 112, 540, 999)) for (v in listOf(87, 438, 817, 1402)) {
                    val hit = requireNotNull(lens.project(ray(u, v)))
                    assertEquals(u.toDouble(), hit.x.toDouble(), 0.05)
                    assertEquals(v.toDouble(), hit.y.toDouble(), 0.05)
                }
            }
        }
        assertNull(GroundLens.read(0, 0, 0, 0) { _, _ -> a })
        assertNull(GroundLens.read(cx, cy, 128, 2000) { _, _ -> null })
        assertNull(GroundLens.read(cx, cy, 128, 2000) { _, _ -> a })
    }

    @Test
    fun reversalNeverLeavesLongTrainsAtRightAngles() {
        val path = Path(listOf(a, b, a))
        val halfway = path.metresAt(1)
        val model = FleetModel(4, 22.0, 18.0, 4.0, 0, 12)
        val stop = MapPose(b, path, halfway, listOf(halfway))
        val out = MapPose(path.at(halfway + 2), path, halfway + 2, listOf(halfway))
        for (delta in listOf(-55.0, -12.0, 0.0, 23.0, 54.0)) {
            assertEquals(a.bearing(b), stop.heading(delta)!!, 0.01)
            assertEquals(b.bearing(a), out.heading(delta)!!, 0.01)
        }
        val offsets = model.poses(stop, 92.0, 2.0)!!
        assertEquals(0f, offsets[12], 0.001f)
        assertEquals(0f, offsets[13], 0.001f)
        for (i in 0 until 6) {
            val d =
                hypot(offsets[i * 4] - offsets[i * 4 + 4], offsets[i * 4 + 1] - offsets[i * 4 + 5])
            assertEquals(11f, d, 0.001f)
        }
    }

    @Test
    fun animationNeverSuppliesFalseTelemetry() {
        val time = 3900
        val fixed =
            service()
                .put("coord", a.json())
                .put("time", time)
                .put("source", "gps")
                .put(
                    "trace",
                    JSONObject()
                        .put("points", JSONArray("[0,0,500,0]"))
                        .put("motion", JSONArray("[0,0,5,20,10,20]")),
                )
        val vehicle = MapVehicle(fixed)
        assertEquals(0.0, vehicle.pose(3900.0)!!.offset, 0.01)
        assertEquals(10.0, vehicle.pose(3902.5)!!.offset, 0.01)
        assertEquals(20.0, vehicle.pose(3909.0)!!.offset, 0.01)
        assertNull(vehicle.pose(3936.1))
        assertEquals(a, vehicle.point)
        val pred = Prediction(12.5, 26.0)
        assertEquals(0.0, pred.travel(0.0), 0.001)
        assertTrue(pred.travel(2.0) < 26.0)
        assertEquals(26.0, pred.travel(120.0), 0.001)
    }

    @Test
    fun fleetContainsAllElevenModelsAndValidPartNumbers() {
        val dir = File(requireNotNull(System.getProperty("assets")))
        val models = JSONObject(File(dir, "fleet.json").readText())
        val bin = File(dir, "fleet.bin").readBytes()
        assertEquals(11, models.length())
        for (name in models.keys()) {
            val model = FleetModel(models.getJSONObject(name))
            assertTrue(model.vertices > 60 && model.vertices % 3 == 0)
            assertTrue(model.first + model.vertices <= bin.size / 16)
            for (n in model.first until model.first + model.vertices) assertTrue(
                (bin[n * 16 + 15].toInt() and 255) in 0..(2 * model.cars - 2),
            )
        }
        val cities = HomeCity.read(File(dir, "cities.json").readText())
        assertTrue(cities.all { it.point.inBelgium() })
        assertTrue(
            supportedLanguages.all { lang -> cities.any { it.id == HomeCity.default(lang) } },
        )
    }

    @Test
    fun compassWorksEvenWhenTheTopOfTheScreenPointsAtTheSky() {
        for (yaw in listOf(0.0, 90.0, 179.0, 270.0, 359.9)) {
            val a = Math.toRadians(yaw)
            for (degrees in 0..93) {
                val tilt = Math.toRadians(degrees.toDouble())
                val rotation =
                    floatArrayOf(
                        0f,
                        (sin(a) * cos(tilt)).toFloat(),
                        (-sin(a) * sin(tilt)).toFloat(),
                        0f,
                        (cos(a) * cos(tilt)).toFloat(),
                        (-cos(a) * sin(tilt)).toFloat(),
                        0f,
                        sin(tilt).toFloat(),
                        cos(tilt).toFloat(),
                    )
                assertEquals(0.0, turnDelta(yaw, screenAzimuth(rotation)!!), 0.001)
            }
        }
        assertNull(screenAzimuth(FloatArray(9)))
    }

    @Test
    fun bearingsCrossNorthAndRemainSmoothWithDelayedMapCallbacks() {
        for (period in listOf(8L, 16L, 33L)) {
            val filter = BearingMotion()
            var shown = 358.0
            var previous = shown
            for (ms in 0L..1200L step period) {
                val target = (358.0 + min(ms, 600) * 0.15) % 360
                val next = filter.sample(previous % 360, target, ms, true)
                val step = turnDelta(shown, next)
                assertTrue(step >= -0.001)
                assertTrue(step <= period * 0.52 + 0.001)
                previous = shown
                shown = next
            }
            assertEquals(0.0, turnDelta(shown, 88.0), 0.15)
            assertEquals(270.0, filter.sample(270.0, null, 1300, true), 0.0)
            assertEquals(55.0, filter.sample(270.0, 55.0, 1320, false), 0.0)
            filter.reset()
            assertTrue(abs(turnDelta(40.0, filter.sample(40.0, 220.0, 8000, true))) <= 8.33)
        }
    }

    @Test
    fun aboardTurnsStayAlignedWhileTheMapIsTwoFramesBehind() {
        // A position correction takes the vehicle around a sharp bend. Simulate
        // maps rendering two frames late, including occasional long frames.
        for (period in listOf(8L, 16L, 33L, 65L, 120L)) {
            val filter = BearingMotion()
            var map = 350.0
            var previous = map
            for (ms in 0L..4000L step period) {
                val next = filter.sample(map, 32.0, ms, true, onBoard = true)
                val step = turnDelta(previous, next)
                assertTrue(step >= -0.001 && step <= 4.0)
                assertTrue(abs(turnDelta(map, next)) <= 8.0)
                map = previous % 360
                previous = next
            }
            assertEquals(0.0, turnDelta(previous, 32.0), 0.15)
            assertEquals(265.0, filter.sample(map, 265.0, 4200, false, onBoard = true), 0.0)
        }
    }

    @Test
    fun onlyARealCourseOverridesTheCompassAndTurnsTakeTheShortWay() {
        val fixed = Fix(a, 5.0, 0.0, 10, 179.0)
        assertNull(travelBearing(null, fixed))
        assertNull(
            travelBearing(fixed, fixed.copy(time = 11, speed = null, point = a.mix(b, 0.002))),
        )
        assertEquals(70.0, travelBearing(null, fixed.copy(course = 70.0, speed = 10.0))!!, 0.01)
        assertEquals(70.0, compassBearing(70.0 to 10L, 12, 149.0, true)!!, 0.01)
        assertEquals(149.0, compassBearing(70.0 to 10L, 16, 149.0, true)!!, 0.01)
        assertNull(compassBearing(null, 17, 149.0, false))
        assertFalse(useTravelCourse(false, 1.65))
        assertFalse(useTravelCourse(false, 2.5))
        assertTrue(useTravelCourse(false, 3.2))
        assertTrue(useTravelCourse(true, 2.5))
        assertFalse(useTravelCourse(true, 1.95))
        assertEquals(149.0, compassBearing(70.0 to 10L, 12, 149.0, true, false)!!, 0.01)
        assertEquals(2.0, turnDelta(359.0, 1.0), 0.01)
        assertEquals(-2.0, turnDelta(1.0, 359.0), 0.01)
    }

    @Test
    fun gpsSamplesKeepTheCarMovingAndBoundDriftAfterLoss() {
        val dot = LocationPresentation()
        fun sample(i: Int) =
            Fix(
                Point(a.lon, a.lat + i * 10.0 / 111195),
                4.0,
                10.0,
                100L + i,
                0.0,
                10000L + i * 1000,
            )
        var last = a
        for (i in 0..4) {
            val fix = sample(i)
            val stamp = fix.measuredAtMs!!
            dot.update(fix, stamp, true)
            for (j in 0..59) {
                val point = dot.point(stamp + j * 1000 / 60)!!
                assertTrue(last.distance(point) < 0.21)
                assertTrue(point.lat >= last.lat)
                last = point
            }
        }
        assertFalse(dot.moving(17000))
        assertTrue(dot.point(17000)!!.distance(sample(4).point) < 16.01)
        assertEquals(dot.point(17000), dot.point(18000))
        dot.update(null, 18000, true)
        assertNull(dot.point(18000))
        dot.update(sample(5), 19000, true)
        assertEquals(sample(5).point, dot.point(19200))
        dot.update(sample(10), 20000, false)
        assertEquals(sample(10).point, dot.point(20000))
        assertFalse(dot.moving(20000))
    }

    @Test
    fun missedRouteFramesDoNotStartASecondCameraAnimation() {
        val pan = FollowMotion()
        pan.sample(a, a, 0, true, true)
        val corner = a.mix(b, 0.06)
        assertTrue(a.distance(corner) > 9)
        assertEquals(corner, pan.sample(c, corner, 300, true, true))
        assertFalse(pan.moving)
        // A genuine discontinuity must still ease in, even on a tracked run.
        assertEquals(corner, pan.sample(a, c, 316, true, true))
        assertTrue(pan.moving)
    }

    @Test
    fun busDoesNotLurchOnReturnOfSignalOrLaggingCameraReadback() {
        val pan = FollowMotion()
        assertEquals(a, pan.sample(a, a, 0, true))
        val close = a.mix(b, 0.01)
        assertEquals(close, pan.sample(c, close, 16, true))
        assertEquals(close, pan.sample(c, b, 32, true))
        val join = pan.sample(a, b, 732, true)
        assertTrue(pan.moving)
        assertTrue(join.lon in close.lon..b.lon)
        assertEquals(b, pan.sample(a, b, 1450, true))
        assertFalse(pan.moving)
        pan.reset()
        assertEquals(c, pan.sample(c, b, 1500, true))
        assertEquals(b, pan.sample(c, b, 1510, false))
        assertFalse(pan.moving)
        pan.reset()
        assertEquals(a, pan.sample(a, close, 2000, true))
        assertTrue(pan.moving)
        assertEquals(close, pan.sample(a, close, 2450, true))
    }

    @Test
    fun aDoubleTapAwayFromTheBusKeepsTheLockAndADragReleasesIt() {
        assertFalse(FollowMotion.draggedAway(52.0, 1f))
        assertFalse(FollowMotion.draggedAway(18.0, -0.5f))
        assertFalse(FollowMotion.draggedAway(0.4, 0f))
        assertTrue(FollowMotion.draggedAway(33.0, 0.005f))
    }

    @Test
    fun followCatchesUpEvenIfSeveralCameraFramesAreSkipped() {
        val pan = FollowMotion()
        pan.sample(a, a, 0, true)
        pan.sample(a, b, 40, true)
        // The SDK keeps reading the original centre. The bus moves in 10 m steps.
        val moving = (1..5).map { b.mix(c, 0.015 * it) }
        val frames = moving.mapIndexed { i, target ->
            pan.sample(a, target, 40L + (i + 1) * 300L, true)
        }
        assertTrue(frames.zipWithNext().all { (left, right) -> left.lon < right.lon })
        assertEquals(moving.last(), frames.last())
        assertFalse(pan.moving)
    }

    @Test
    fun littleJumpsDoNotRestartBetweenCameraFrames() {
        fun bus(micro: Int, time: Long) =
            MapVehicle(
                service()
                    .put("coord", Point(a.lon + micro * 1e-6, a.lat).json())
                    .put("source", "gps")
                    .put("time", time)
                    .put(
                        "trace",
                        JSONObject()
                            .put("points", JSONArray("[-1000,0,1000,0]"))
                            .put("motion", JSONArray("[0,70.88]")),
                    ),
            )
        val animator = VehiclePresentation()
        val p = bus(0, 2000)
        val q = bus(600, 2010)
        animator.update(listOf(p), 2000.0, true)
        animator.update(listOf(q), 2010.0, true)
        assertTrue(animator.pose(q, 2010.0)!!.point.distance(p.point) < 0.3)
        assertTrue(animator.correctingUntil > 2010.5)
        val middle = animator.pose(q, 2010.5)!!.point
        assertTrue(middle.lon > p.point.lon && middle.lon < q.point.lon)
        animator.update(listOf(q), 2010.5, true)
        assertEquals(middle, animator.pose(q, 2010.5)!!.point)
        assertEquals(q.pose(2013.0), animator.pose(q, 2013.0))
        assertNull(animator.pose(q, 2046.0))
    }

    @Test
    fun largerCorrectionsJoinTheVisibleVehicleInBothDirections() {
        fun bus(micro: Int, time: Long): MapVehicle {
            val p = Point(a.lon + micro * 1e-6, a.lat)
            return MapVehicle(
                service()
                    .put("line", Line("tec:A1", "tec", "bus", "A1", "Airport", "#ffcb00").json())
                    .put("coord", p.json())
                    .put("source", "gps")
                    .put("time", time)
                    .put(
                        "trace",
                        JSONObject()
                            .put("points", JSONArray().put(-micro).put(0).put(16000 - micro).put(0))
                            .put("origin", 0)
                            .put("motion", JSONArray().put(0).put(a.distance(p))),
                    ),
            )
        }
        val animation = VehiclePresentation()
        val p = bus(500, 1000)
        val q = bus(7500, 1020)
        val r = bus(4400, 1034)
        animation.update(listOf(p), 1000.0, true)
        animation.update(listOf(q), 1020.0, true)
        var here = animation.pose(q, 1020.0)!!.point
        assertTrue(here.distance(p.point) < 0.1)
        for (i in 1..840) {
            val point = animation.pose(q, 1020 + i / 60.0)!!.point
            assertTrue(point.distance(here) < 1.1)
            here = point
        }
        assertTrue(here.distance(q.point) < 0.1)
        animation.update(listOf(r), 1034.0, true)
        assertTrue(animation.pose(r, 1034.0)!!.point.distance(q.point) < 0.1)
        val during = animation.pose(r, 1038.0)!!.point
        assertTrue(during.lon > r.point.lon && during.lon < q.point.lon)
        val other = bus(5000, 1038)
        animation.update(listOf(other), 1038.0, true)
        assertTrue(animation.pose(other, 1038.0)!!.point.distance(during) < 0.1)
        animation.update(listOf(r), 1038.1, false)
        assertEquals(r.pose(1038.1), animation.pose(r, 1038.1))
        assertEquals(30.5, RouteCorrection(15.0, 18.0, 120.0, 2.0, 14.0).offset(32.0, 121.0), 0.001)
    }

    @Test
    fun crossingBusBodiesAndLabelsHaveOneTargetAndSeparateServices() {
        fun form(x: Float, angle: Double) =
            VehicleFootprint(x, 210f, 82.0, angle, 48.0, 1.5f, 66f, 1.23f)
        assertTrue(form(230f, 91.0).overlaps(form(245f, 178.0)))
        assertFalse(form(230f, 91.0).overlaps(form(480f, 178.0)))
        val city = train.copy(line = line.copy(name = "CITY"))
        assertEquals("CITY · 1", fleetName(listOf(city, train.copy(line = line.copy(name = "1")))))
        assertEquals("CITY ×2", fleetName(listOf(city, city.copy(id = key.copy(ref = "B")))))
        val data =
            service()
                .put("coord", a.json())
                .put("time", 4500)
                .put("bearing", 114)
                .put("source", "gps")
        assertEquals(114.0, MapVehicle(data).pose(4501.0)!!.heading()!!, 0.001)
    }

    @Test
    fun doubleLabelsClearTheCompassAndDoNotMoveTheVehicle() {
        fun badge(x: Float) = VehicleFootprint(x, 210f, 0.0, 0.0, 0.0, 1f, 38f, 0.5f)
        val right = badge(235f)
        val left = badge(160f)
        assertFalse(right.overlaps(left))
        right.placeLabel(94f, 320, androidx.compose.ui.geometry.Rect(250f, 118f, 315f, 312f))
        assertEquals(235f, right.x, 0f)
        assertTrue(right.anchorX > 0.5f)
        assertTrue(right.overlaps(left))
        val edge = badge(8f)
        edge.placeLabel(80f, 320, null)
        assertTrue(edge.anchorX < 0.5f)
        assertEquals(8f, edge.x, 0f)
    }

    @Test
    fun badgesUseTheActualControlsOnCoverAndLandscapeDisplays() {
        val pin = VehicleFootprint(72f, 120f, 0.0, 0.0, 0.0, 1f, 44f, 0.5f)
        pin.placeLabel(44f, 320, androidx.compose.ui.geometry.Rect(4f, 12f, 68f, 116f))
        assertTrue(pin.anchorX < 0.5f)
        pin.placeLabel(44f, 320, androidx.compose.ui.geometry.Rect(4f, 12f, 68f, 90f))
        assertEquals(0.5f, pin.anchorX, 0.001f)
        val largeRow = androidx.compose.ui.geometry.Rect(100f, 105f, 316f, 157f)
        val covered = VehicleFootprint(225f, 110f, 0.0, 0.0, 0.0, 1f, 44f, 0.5f)
        covered.placeLabel(44f, 320, largeRow)
        assertTrue(covered.anchorX in 0f..1f)
        assertEquals(225f, covered.x, 0f)
        assertFalse(covered.labelFits(320, 30, 200, largeRow))
        assertTrue(covered.labelFits(320, 30, 200, null))
        assertFalse(covered.labelFits(320, 97, 200, null))
        assertFalse(covered.labelFits(320, 30, 123, null))
        assertFalse(pin.labelFits(320, 30, 160, null))
        assertTrue(pin.labelFits(320, 30, 200, null))
    }

    @Test
    fun tappingAnEndCarriagePicksTheTrainButAnAdjacentStreetDoesNot() {
        val area = VehicleFootprint(320f, 448f, 440.0, 45.0, 0.0, 2f, 112f, 1.4f)
        assertTrue(area.distanceToBody(468, 300) < 0.1)
        assertTrue(area.distanceToBody(172, 596) < 0.1)
        assertTrue(area.distanceToBody(468, 596) > 27)
        assertTrue(area.distanceToBody(536, 232) > 27)
        val pin = VehicleFootprint(40f, 50f, 0.0, 0.0, 0.0, 2f, 88f, 0.5f)
        assertEquals(5.0, pin.distanceToBody(46, 58), 0.01)
    }

    @Test
    fun filtersDropImpossibleModeCombinations() {
        assertTrue(MapFilter().mode("train").operator("sncb").supports(line))
        assertFalse(MapFilter().mode("train").operator("tec").supports(line))
        assertNull(MapFilter("sncb", "train").operator("stib").mode)
        assertNull(MapFilter("delijn", "bus").mode("metro").operator)
        assertNull(MapFilter().line(line).mode("bus").line)
        val selected = MapFilter().line(line)
        assertEquals(selected, selected.forSearch(Pick.TIMETABLE))
        assertEquals(MapFilter("sncb", "train"), selected.forSearch(Pick.LINE))
        assertEquals(MapFilter(), selected.forSearch(Pick.FROM))
        assertEquals(MapFilter(), selected.forSearch(Pick.TO))
    }
}
