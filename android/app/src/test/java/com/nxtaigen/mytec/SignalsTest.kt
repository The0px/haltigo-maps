package com.nxtaigen.mytec

import java.time.LocalDate
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class SignalsTest {
    private val date = LocalDate.of(2026, 12, 13)
    private val start = serviceStart(date) + 36000
    private val path = Path(listOf(Point(4.44, 50.410), Point(4.456, 50.410)))
    private fun station(id: String, offset: Double) = Station(id, id, "", path.at(offset), emptyList())
    private val a = station("A", 0.0)
    private val b = station("B", 300.0)
    private val c = station("C", 630.0)
    private val d = station("D", 1000.0)
    private fun ride(id: String, line: String, stations: List<Station>, delay: Int = 0): Ride {
        val stops = stations.mapIndexed { i,s -> Stop(s, s.id, s.point, i + 1, path.project(s.point).offset) }
        val schedule = stops.indices.map { 36000 + delay + it * 60 }
        val pattern = Pattern(line, stations.last().name, stops, path, emptySet(), emptySet(), listOf(160.0..720.0))
        return Ride(Trip(id, "daily", pattern, schedule, schedule), date, 0, stops.lastIndex)
    }
    private val first = ride("first", "M2", listOf(a,b,c))
    private fun fix(metres: Double, time: Long, speed: Double? = 0.0) = Fix(path.at(metres), 5.0, speed, time)
    private fun startRide(): Navigation = Navigation(Plan(listOf(first)), start).apply {
        tick(start)
        confirm(start)
    }

    @Test fun motionRequiresSustainedMovementAndAQuietPeriod() {
        val filter = MotionFilter()
        var state = Movement()
        for (i in 0..151) {
            val ms = 1000 + i * 50L
            state = filter.sample(ms, 9.81 + if (i <= 80) 0.36 else 0.0, state, start + ms / 1000L)
        }
        assertTrue(state.vibration > 0)
        assertTrue(state.settled > state.vibration)
        var walking = Movement(Activity.WALKING, start)
        val second = MotionFilter()
        for (i in 0..120) walking = second.sample(1000 + i * 50L, 10.1, walking, start + i / 20L)
        assertEquals(0, walking.vibration)
    }

    @Test fun vibrationCannotInventAStationAwayFromTheExpectedWindow() {
        val nav = startRide()
        val early = nav.tick(start + 22, movement = Movement(settled = start + 22))
        assertEquals(Source.CLOCK, early.source)
        assertNotEquals(1, early.current)
        val stopped = nav.tick(start + 55, movement = Movement(settled = start + 55))
        assertEquals(Source.SENSOR, stopped.source)
        assertTrue(stopped.source.estimated)
        assertEquals(1, stopped.current)
        assertTrue(nav.takeNotices().any { it.title == "B (estimation)" })
    }

    @Test fun locationAgesAndReturnsWithoutResettingTheService() {
        val nav = startRide()
        val position = fix(250.0, start + 40, 8.0)
        assertEquals(Source.PHONE, nav.tick(start + 40, position).source)
        val silent = nav.tick(start + 61, position)
        assertTrue(silent.source.estimated)
        assertEquals(Source.PHONE, nav.tick(start + 65, fix(300.0, start + 65)).source)
    }

    @Test fun targetPlatformOnlyBreaksCloseTiesAtParallelTracks() {
        for (gap in listOf(0.00005, 0.00035)) {
            val points = listOf(a.point, c.point, c.point.copy(lat = c.point.lat + gap),
                a.point.copy(lat = a.point.lat + gap))
            val route = Path(points)
            val stops = points.mapIndexed { i, point ->
                Stop(a, i.toString(), point, i + 1, route.project(point).offset)
            }
            val raw = route.project(b.point)
            assertEquals(raw, route.projectVehicle(b.point, stops, null))
            assertEquals(raw, route.projectVehicle(b.point, stops, 4))
            val selected = route.projectVehicle(b.point, stops, 3)
            if (gap < 0.0001) assertTrue(selected.offset > 900) else assertEquals(raw, selected)
        }
    }

    @Test fun stopInformationThatContradictsGeometryIsIgnored() {
        val wrong = Vehicle(c.point, start, "A", true)
        assertNull(first.locate(wrong))
        val far = Vehicle(Point(4.44,50.43), start, "A", false)
        assertNull(first.locate(far))
    }

    @Test fun movingAwayFromLineRaisesWarningInsteadOfSendingStopAlerts() {
        val nav = startRide()
        nav.tick(start, fix(0.0, start))
        val far = Fix(Point(4.444, 50.415), 9.0, 6.0, start + 5)
        nav.tick(start + 5, far)
        val result = nav.tick(start + 25, far.copy(time = start + 25))
        assertEquals(Source.STALE, result.source)
        assertTrue(result.title.contains("Vérifie"))
        assertTrue(nav.takeNotices().isEmpty())
    }

    @Test fun wrongDirectionDoesNotCauseBoarding() {
        val check = Boarding(first)
        check.arrived(start)
        for (i in 0..5) {
            val time = start + i * 3
            val point = Point(4.44 - i * 0.0004, 50.410)
            assertFalse(check.observe(time, Fix(point, 5.0, 9.0, time), Movement(), null, Timing(first)))
        }
    }

    @Test fun repeatedOrVeryInaccurateSamplesCannotCauseBoarding() {
        val check = Boarding(first)
        check.arrived(start)
        repeat(5) {
            assertFalse(check.observe(start + 4, fix(80.0, start + 4, 12.0), Movement(), null, Timing(first)))
        }
        repeat(3) {
            val time = start + 5 + it * 2
            val invalid = fix(100.0 + it * 20, time, 9.0).copy(accuracy = 110.0)
            assertFalse(check.observe(time, invalid, Movement(), null, Timing(first)))
        }
    }

    @Test fun footProgressStaysPausedAndArrivalDoesNotFireOnAStaleFix() {
        val plan = Plan(emptyList(), Foot(path, 800, listOf(Cue(300.0, "Tourne à droite"))))
        val nav = Navigation(plan, start)
        val current = nav.tick(start, fix(150.0, start))
        val stale = nav.tick(start + 25, fix(path.total, start))
        assertEquals(Stage.WALK, stale.stage)
        assertEquals(Source.STALE, stale.source)
        assertEquals(current.progress, stale.progress)
        assertNull(stale.eta)
        assertEquals(Stage.DONE, nav.tick(start + 800, fix(path.total, start + 800)).stage)
    }

    @Test fun transferUsesANewRunAndRequiresBoardingEvidence() {
        val next = ride("next", "M3", listOf(c,d), 360)
        val nav = Navigation(Plan(listOf(first, next)), start)
        nav.tick(start)
        nav.confirm(start)
        val final = nav.tick(start + 120, fix(630.0, start + 120))
        assertEquals(Stage.ALIGHT, final.stage)
        val waiting = nav.tick(start + 127, fix(630.0, start + 127), Movement(lastStep = start + 127))
        assertEquals(Stage.WAIT, waiting.stage)
        assertEquals(next, waiting.ride)
        assertEquals(Stage.WAIT, nav.tick(start + 360).stage)
        nav.confirm(start + 361)
        assertEquals(Stage.RIDE, nav.tick(start + 362).stage)
    }

    @Test fun activationIsTimeBounded() {
        val plan = Plan(listOf(first))
        assertFalse(plan.canStart(start - 3601))
        assertTrue(plan.canStart(start))
        assertFalse(plan.canStart(first.arrive + 601))
        assertTrue(startRide().expired(start + 14400))
    }

    @Test fun changeDeparturePreservesLineStationWalkAndDeadline() {
        val foot = Foot(path, 700, emptyList())
        val plan = Plan(listOf(first), before = foot, deadline = start + 630)
        val nav = Navigation(plan, start)
        nav.tick(start, fix(0.0, start))
        assertFalse(nav.changeDeparture(ride("other", "M4", listOf(a,b,c), 120), start, Live()))
        assertFalse(nav.changeDeparture(ride("other", "M2", listOf(b,c), 120), start, Live()))
        val later = ride("later", "M2", listOf(a,b,c), 600)
        assertTrue(nav.changeDeparture(later, start, Live()))
        assertEquals(foot, nav.plan.before)
        val frame = nav.tick(start + 5)
        assertEquals(later, frame.ride)
        assertEquals(Stage.WAIT, frame.stage)
        assertTrue(frame.late)
        nav.confirm(start + 6)
        assertFalse(nav.changeDeparture(first, start + 7, Live()))
    }

    @Test fun arrivalCueDoesNotAnnounceArrivalAtTheStart() {
        val foot = Foot(path, 700, listOf(Cue(path.total, "Tu es arrivé")))
        val nav = Navigation(Plan(emptyList(), before = foot), start)
        assertFalse(nav.tick(start, fix(0.0, start)).title.contains("arrivé"))
        assertTrue(nav.takeNotices().isEmpty())
    }

    @Test fun liveAlertOnlyMatchesTheRightDayAndRun() {
        val ref = JSONObject().put("id","first").put("date",date.toString())
        val alert = JSONObject().put("trips",JSONArray().put(ref)).put("title","Course supprimée").put("cancelled",true)
        fun live() = Live(JSONObject().put("alerts",JSONObject().put("timestamp",start).put("items",JSONArray().put(alert))))
        assertTrue(live().timing(first, start).cancelled)
        assertEquals("Course supprimée", live().notice(first, start))
        ref.put("date",date.plusDays(1).toString())
        assertFalse(live().timing(first, start).cancelled)
        assertNull(live().notice(first, start))
    }
}
