package com.nxtaigen.mytec

import java.time.LocalDate
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class TransitTest {
    private val date = LocalDate.parse("2026-12-14")
    private val now = serviceStart(date) + 8 * 3600
    private fun command(id: String = "sncb") = JSONObject()
        .put("type", "transit.v1").put("operator", id).put("day", date.toString()).put("ref", "rail-test")
        .put("start", "$id:Midi").put("end", "$id:Nord").put("from", 0).put("to", 2)

    private fun response(id: String = "sncb"): JSONObject {
        val coords = JSONArray("[[4.336,50.836],[4.357,50.845],[4.361,50.86]]")
        val calls = JSONArray()
        for ((i, name) in listOf("Midi", "Central", "Nord").withIndex()) {
            val t = now + 240 * i
            val stop = JSONObject().put("id", "$id:$name").put("name", "Bruxelles-$name")
                .put("coord", coords.getJSONArray(i))
            calls.put(JSONObject().put("stop", stop).put("scheduled", t + 15).put("scheduledArrival", t)
                .put("arrival", t + 60).put("departure", t + 75).put("status", "updated")
                .put("board", i < 2).put("alight", i > 0).put("platform", "2"))
        }
        return JSONObject().put("ref", "rail-test").put("day", date.toString()).put("time", now)
            .put("line", JSONObject().put("operator", id).put("name", "IC").put("id", "$id:IC")
                .put("mode", "train").put("title", "Bruxelles-Midi – Bruxelles-Nord").put("color", "#0065a3"))
            .put("number", "507")
            .put("calls", calls).put("destination", "Bruxelles-Nord").put("path", coords)
            .put("offsets", JSONArray("[0,1,2]"))
            .put("alerts", JSONArray().put(JSONObject().put("title", "Travaux").put("network", true))
                .put(JSONObject().put("title", "Accès au quai fermé")))
            .put("alertsTime", now)
            .put("vehicle", JSONObject().put("coord", coords.getJSONArray(0)).put("time", now).put("source", "gps"))
    }

    @Test fun startFromTheSelectedStopsAndKeepPhoneCoordinatesLocal() {
        val req = TransitRequest.fromWeb(command().put("url", "ignored").put("fix", true), now)
        val trip = req.query()
        assertEquals(setOf("action", "operator", "ref", "day", "language", "native"), trip.keys().asSequence().toSet())
        assertEquals("trip", trip.getString("action"))
        assertTrue(trip.getBoolean("native"))
        assertEquals("progress", req.query(true).getString("action"))
        val plan = req.plan(response(), now)
        val ride = plan.rides.single()
        assertEquals("IC 507", ride.line)
        val nav = Navigation(plan, now)
        val live = plan.snapshot!!
        assertEquals(Stage.WAIT, nav.tick(now, live = live).stage)
        nav.confirm(now + 75)
        val frame = nav.tick(now + 80, live = live)
        assertEquals(Stage.RIDE, frame.stage)
        val web = frame.toWeb(null, null)
        assertEquals("sncb", web.getJSONObject("ride").getString("operator"))
        assertEquals("rail-test", web.getJSONObject("ride").getString("trip"))
        assertFalse(web.has("fix"))
        nav.undoBoarding(now + 90)
        assertEquals(Stage.WAIT, nav.tick(now + 91, live = live).stage)
    }

    @Test fun timingsAndAnnouncementsExpireWithoutFakingGPS() {
        for (id in listOf("sncb", "delijn", "stib", "tec")) {
            val req = TransitRequest.fromWeb(command(id), now)
            val res = response(id)
            val ride = req.plan(res, now).rides.single()
            res.remove("path")
            res.remove("offsets")
            val live = req.read(res, ride, now)
            assertEquals(now + 300, live.timing(ride, now).arrive(1))
            assertEquals(now + 240, live.timing(ride, now + 301).arrive(1))
            assertEquals("Accès au quai fermé", live.notice(ride, now))
            assertNull(live.notice(ride, now + 1801))
            assertEquals(id == "tec", live.vehicle(ride, now) != null)
            assertNull(live.vehicle(ride, now + 36))
            res.getJSONObject("vehicle").put("source", "network")
            assertNull(req.read(res, ride, now).vehicle(ride, now))
            res.getJSONArray("calls").getJSONObject(1).put("status", "skipped")
            assertEquals(listOf(0, 2), req.read(res, ride, now).timing(ride, now).served())
            res.getJSONArray("calls").getJSONObject(0).put("status", "cancelled")
            assertTrue(req.read(res, ride, now).timing(ride, now).disrupted)
        }
    }

    @Test fun repeatedSignalExpiresAndAVerifiedReturnLegKeepsItsDirection() {
        val req = TransitRequest.fromWeb(command("tec"), now)
        val data = response("tec")
        val coords = data.getJSONArray("path")
        coords.put(2,coords.getJSONArray(0))
        val r = req.plan(data, now).rides.single()
        val path = r.pattern.path
        val d = path.total - 110
        val raw = path.at(d)
        val fix = data.getJSONObject("vehicle").put("time", now + 31)
            .put("day", date.toString()).put("segmentEnd", 2).put("alignedOffset", d)
            .put("coord", JSONArray().put(raw.lon).put(raw.lat)).put("unchangedSince", now)
        val nowLive = req.read(data, r, now + 32)
        val hit = r.locate(nowLive.vehicle(r, now + 32)!!)!!
        assertEquals(d, hit.offset, 0.1)
        assertEquals(now + 31, hit.time)
        assertEquals(now + 35, hit.validUntil)
        assertNull(nowLive.vehicle(r, now + 36))
        fix.put("alignedOffset", d - 100)
        val wrongShape = req.read(data, r, now + 32).vehicle(r, now + 32)!!
        assertNotEquals(d - 100, r.locate(wrongShape)!!.offset, 1.0)
        fix.put("day", date.minusDays(1).toString())
        assertNull(req.read(data, r, now + 32).vehicle(r, now + 32))
    }

    @Test fun aMovingMetroIsNotHeldAtTheBoardingPoint() {
        val req = TransitRequest.fromWeb(command("tec"), now)
        val data = response("tec")
        val p = req.plan(data, now)
        val r = p.rides.single()
        val nav = Navigation(p, now)
        nav.correct(0, now + 75)
        val point = r.pattern.path.at(18.0)
        val vehicle = data.getJSONObject("vehicle").put("time", now + 94).put("speed", 3.0)
            .put("coord", JSONArray().put(point.lon).put(point.lat)).put("unchangedSince", now + 64)
        val live = req.read(data, r, now + 94)
        val frame = nav.tick(now + 94, live = live)
        assertEquals(Source.TEC, frame.source)
        assertNull(frame.current)
        assertEquals(18.0, frame.tracking!!.offset, 0.1)
        val reported = MapVehicle(JSONObject(data.toString()).put("source", "gps")
            .put("time", now + 94).put("coord", vehicle.getJSONArray("coord")))
        assertTrue(RidePresentation.followsReport(frame, reported, now + 94.0))
        assertFalse(RidePresentation.followsReport(frame.copy(source = Source.PHONE), reported, now + 94.0))
        assertFalse(RidePresentation.followsReport(frame, reported, now + 131.0))
        assertEquals(Source.CLOCK, nav.tick(now + 100, live = live).source)
    }

    @Test fun anOnboardModelSurvivesATunnelWithoutAddingATecPosition() {
        val req = TransitRequest.fromWeb(command("tec"), now)
        val data = response("tec")
        data.remove("vehicle")
        data.getJSONObject("line").put("id", "tec:M2").put("name", "M2").put("mode", "metro")
            .put("title", "Waterloo – Palais").put("color", "#008764")
        data.put("display", JSONObject().put("family", "bn").put("tunnels", JSONArray("[[0,1600]]")))
        val plan = req.plan(data, now)
        val key = RunKey(req.ref, date.toString(), "tec")
        val navigator = Navigation(plan, now)
        val ride = plan.rides.single()
        val presentation = RidePresentation()
        val waiting = navigator.tick(now)
        assertNull(RidePresentation.symbol(waiting, plan, key))
        assertNull(presentation.pose(waiting, 0, true))
        navigator.correct(0, now + 15)
        val first = navigator.tick(now + 85)
        val next = navigator.tick(now + 86)
        assertEquals(Source.CLOCK, first.source)
        assertTrue(first.tunnel)
        assertEquals("bn", RidePresentation.symbol(first, plan, key)?.family)
        assertNull(RidePresentation.symbol(first, plan, key.copy(day = "2026-12-15")))
        assertNull(plan.snapshot!!.vehicle(ride, now + 85))
        val start = presentation.pose(first, 1000, true)!!
        val second = presentation.pose(next, 2000, true)!!
        val mid = presentation.pose(next, 2475, true)!!
        val end = presentation.pose(next, 3000, true)!!
        assertEquals(start.offset, second.offset, 0.001)
        assertTrue(mid.offset > start.offset && mid.offset < end.offset)
        assertEquals(ride.pattern.path.at(mid.offset), mid.point)
        assertEquals(next.tracking!!.offset, end.offset, 0.001)
        assertEquals(start.offset, presentation.pose(first, 3100, false)!!.offset, 0.001)
        assertNull(presentation.pose(first.copy(away = true), 3150, true))
        assertNull(presentation.pose(first.copy(source = Source.STALE), 3200, true))
        assertNull(presentation.pose(null, 3300, true))
        navigator.undoBoarding(now + 87)
        assertNull(RidePresentation.symbol(navigator.tick(now + 87), plan, key))
    }

    @Test fun boardingPicksUpSpeedImmediatelyAndUsesOnlyAcceptedFixes() {
        val req = TransitRequest.fromWeb(command("tec"), now)
        val data = response("tec")
        data.remove("vehicle")
        val plan = req.plan(data, now + 75)
        val path = plan.rides.single().pattern.path
        val nav = Navigation(plan, now + 75)
        nav.beginOnBoard(now + 75)
        fun track(s: Int, metres: Double, speed: Double = 12.0, activity: Movement = Movement()): Frame =
            nav.tick(now + 75 + s, Fix(path.at(metres), 4.0, speed, now + 75 + s, null, 1000L*s), activity, plan.snapshot!!)
        val model = RidePresentation()
        val first = track(1, 120.0)
        assertEquals(Source.PHONE, first.source)
        assertEquals(120.0, model.pose(first, 1000, true)!!.offset, 0.01)
        assertEquals(126.0, model.pose(first, 1500, true)!!.offset, 0.01)
        val next = track(2, 132.0)
        assertEquals(132.0, model.pose(next, 2000, true)!!.offset, 0.01)
        assertEquals(135.0, model.pose(next, 2250, true)!!.offset, 0.01)
        assertEquals(132.0, next.tracking!!.offset, 0.01)
        val correction = track(3, 191.0)
        val last = model.pose(next, 3000, true)!!
        assertEquals(last.offset, model.pose(correction, 3000, true)!!.offset, 0.01)
        assertTrue(model.pose(correction, 3200, true)!!.offset < 160)
        val steady = model.pose(correction, 7000, true)!!.offset
        assertTrue(steady in 219.0..233.01)
        assertEquals(233.0, model.pose(correction, 10000, true)!!.offset, 0.01)
        assertNull(track(11, 240.0, activity = Movement(lastStep = now + 86)).tracking!!.pace)
        assertNull(track(12, 249.0, 130.0).tracking!!.pace)
        nav.correct(1, now + 88)
        val corrected = track(14, 300.0)
        assertEquals(Source.USER, corrected.source)
        assertNull(corrected.tracking!!.pace)
        assertEquals(corrected.tracking!!.offset, model.pose(corrected, 14000, true)!!.offset, 0.01)
    }

    @Test fun displayTimesDoNotConfirmAnArrivalOrOverrideAStationCorrection() {
        val req = TransitRequest.fromWeb(command("tec"), now)
        val data = response("tec")
        data.remove("vehicle")
        val d = JSONObject().put("family", "bn").put("at", now + 75).put("offset", 0)
            .put("tunnels", JSONArray("[[0,650]]")).put("rideClock", JSONArray("[0,0,50,300,100,800]"))
        data.put("display", d)
        val plan = req.plan(data, now + 75)
        val live = plan.snapshot!!
        val ride = plan.rides.single()
        val nav = Navigation(plan, now + 75)
        nav.correct(0, now + 75)
        val inside = nav.tick(now + 128, live = live)
        assertEquals(Source.CLOCK, inside.source)
        assertEquals(330.0, RidePresentation.targetOffset(inside)!!, 0.001)
        assertNotEquals(inside.tracking!!.offset, inside.displayEstimate?.offset)
        val motion = RidePresentation()
        assertEquals(330.0, motion.pose(inside, 0, true, now + 128.0)!!.offset, 0.01)
        assertEquals(330.5, motion.pose(inside, 50, true, now + 128.05)!!.offset, 0.01)
        assertEquals(330.0, motion.pose(inside, 60, false, now + 128.06)!!.offset, 0.01)
        assertNull(live.vehicle(ride, now + 128))
        assertNull(inside.current)
        assertTrue(inside.tunnel)
        assertNull(nav.tick(now + 175, live = live).displayEstimate) // outside the tunnel
        assertNull(nav.tick(now + 177, live = live).displayEstimate) // past the final sample
        val delayed = Navigation(plan, now + 99)
        delayed.correct(0, now + 99)
        assertNull(delayed.tick(now + 128, live = live).displayEstimate)
        for (pairs in listOf("[0,0,20]", "[0,0,20,60,30,3]", "[0,0,20,60,20,90]",
                "[0,0,20,99999]", "[0,30,10,40]", "[0,0,180,50]")) {
            d.put("rideClock", JSONArray(pairs))
            assertNull(RideClock.read(data, ride))
        }
    }

    @Test fun resumeAtTheBoardingPointAndThenAtTheRiderInsteadOfTheStartOfTheLine() {
        val req = TransitRequest.fromWeb(command().put("start", "sncb:Central").put("from", 1), now)
        val data = response()
        data.put("display", JSONObject().put("family", "desiro"))
            .put("schematic", true).put("gaps", JSONArray("[[0,1]]"))
        val plan = req.plan(data, now)
        val ride = plan.rides.single()
        val initial = RidePresentation.initialPose(plan, null)!!
        assertEquals(ride.first.offset, initial.offset, 0.001)
        assertTrue(initial.offset > 0)
        assertTrue(plan.rideModel!!.schematic)
        assertEquals(listOf(0..1), plan.rideModel!!.gaps)
        val navigator = Navigation(plan, now)
        navigator.correct(1, now + 240)
        val next = navigator.tick(now + 310)
        val resumed = RidePresentation.initialPose(plan, next)!!
        assertEquals(next.tracking!!.offset, resumed.offset, 0.001)
        assertTrue(resumed.offset > initial.offset)
        assertNull(RidePresentation.initialPose(plan, next.copy(stage = Stage.DONE)))
    }

    @Test fun rejectReplacedServicesAndInvalidBoardingPoints() {
        for (bad in listOf(command("other"), command().put("day", "2024-01-02"),
            command().put("from", 2), command().put("end", "stib:Nord"))) {
            assertTrue(runCatching { TransitRequest.fromWeb(bad, now) }.isFailure)
        }
        val req = TransitRequest.fromWeb(command(), now)
        for (bad in listOf(response().put("day", "2026-12-15"), response().put("ref", "other"),
            response().put("offsets", JSONArray("[0,3,2]")),
            response().apply { getJSONArray("calls").getJSONObject(0).put("board", false) },
            response().apply { getJSONArray("calls").getJSONObject(0).put("status", "cancelled") },
            response().apply { getJSONArray("calls").getJSONObject(2).put("status", "skipped") },
            response().apply { getJSONArray("calls").getJSONObject(2).getJSONObject("stop").put("id", "sncb:Central") })) {
            assertTrue(runCatching { req.plan(bad, now) }.isFailure)
        }
        val ride = req.plan(response(), now).rides.single()
        val replaced = response()
        replaced.getJSONArray("calls").getJSONObject(1).put("scheduled", now + 9999)
        assertTrue(runCatching { req.read(replaced, ride, now) }.isFailure)
    }
}
