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
            .put("line", JSONObject().put("operator", id).put("name", "IC")).put("number", "507")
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
