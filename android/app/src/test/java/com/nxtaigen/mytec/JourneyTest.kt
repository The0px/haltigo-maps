package com.nxtaigen.mytec

import java.io.File
import java.time.LocalDate
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class JourneyTest {
    companion object {
        private fun read(file: String) = JSONObject(File(System.getProperty("assets"), file).readText())
        private val data by lazy { Timetable(read("metro.json"), read("geometry.json")) }
        private val date = LocalDate.parse("2026-12-13")
        private val origin by lazy { data.stations.values.first { it.name == "Waterloo" } }
        private val destination by lazy { data.stations.values.first { it.name == "Fontaine" } }
        private val time = serviceStart(date) + 8 * 3600 + 15 * 60
        private val ride by lazy { data.routes("M2", origin.id, destination.id, time).first() }
    }

    private val t get() = ride.depart
    private fun fix(offset: Double, at: Long, speed: Double = 0.0) =
        Fix(ride.pattern.path.at(ride.first.offset + offset), 6.0, speed, at)
    private fun gps(index: Int) = fix(ride.stops[index].offset - ride.first.offset, ride.arrival(index))
    private fun walk() = Foot(Path(listOf(ride.stops[ride.from + 1].station.point, origin.entrances.first())), 540, emptyList())
    private fun vehicle(at: Long, offset: Double, stamp: Long = at, date: String = ride.date.toString()): Live {
        val point = ride.pattern.path.at(ride.first.offset + offset)
        val v = JSONObject().put("time", stamp).put("trip", ride.trip.id).put("date", date)
            .put("line", ride.line).put("coord", JSONArray(listOf(point.lon, point.lat)))
        return Live(JSONObject().put("vehicles", JSONObject().put("timestamp", at).put("items", JSONArray().put(v))))
    }

    private fun update(at: Long, changes: JSONObject): Live {
        val u = changes.put("trip", ride.trip.id).put("date", ride.date.toString())
        return Live(JSONObject().put("updates", JSONObject().put("timestamp", at).put("items", JSONArray().put(u))))
    }

    @Test fun lockedScreenStatePreservesTheCurrentPlatformAndFixTime() {
        val n = Navigation(Plan(listOf(ride)), t)
        n.correct(ride.from + 1, t)
        val frame = n.tick(t)
        val fix = gps(ride.from + 1)
        val value = frame.toWeb(fix, "GPS", fix.time)
        assertEquals("RIDE", value.getString("stage"))
        assertEquals(ride.key, value.getJSONObject("ride").getString("key"))
        assertEquals(ride.from + 1, value.getInt("current"))
        assertEquals(fix.time, value.getLong("measured"))
        assertEquals(fix.point.lon, value.getJSONObject("fix").getJSONArray("coord").getDouble(0), 0.00001)
        assertFalse(value.has("before"))
        assertFalse(value.has("after"))
        assertFalse(frame.toWeb(null, "", null).has("fix"))
    }

    @Test fun serviceDayIncludesSummerTimeChange() {
        val spring = LocalDate.parse("2026-03-29")
        assertEquals("12:00", clock(serviceStart(spring) + 43200))
        assertEquals("12:00", clock(serviceStart(spring.plusMonths(7)) + 43200))
    }

    @Test fun scheduleAndAccessGeometry() {
        assertEquals("M2", ride.line)
        assertEquals("Waterloo", ride.first.station.name)
        assertEquals("Fontaine", ride.last.station.name)
        assertEquals(3, origin.entrances.size)
        assertTrue(ride.pattern.tunnels.any { ride.first.offset in it })
        assertTrue(ride.stops[ride.to - 2].station.name == "Leernes")
        assertEquals(ride, data.resolve(ride.date, ride.trip.id, ride.from, ride.to))
        assertTrue(data.routes("M4", origin.id, destination.id, time).isEmpty())
        assertTrue(data.routes("M2", destination.id, origin.id, time).isNotEmpty())
        assertEquals(ride, data.routes("M2", origin.id, destination.id, ride.arrive, true, at = time).first())
    }

    @Test fun entranceAndPlatformSurviveLostFix() {
        for (point in origin.entrances + origin.point) {
            val n = Navigation(Plan(listOf(ride), walk()), t - 500)
            val fix = Fix(point, 6.0, 0.7, t - 80)
            assertEquals(Stage.WAIT, n.tick(t - 80, fix).stage)
            assertEquals(Stage.WAIT, n.tick(t - 60, fix).stage)
            assertEquals(Stage.WAIT, n.tick(t - 2, fix.copy(accuracy = 150.0, time = t - 2)).stage)
            assertEquals(Stage.WAIT, n.tick(t + 75).stage)
            assertEquals(1, n.takeNotices().size)
        }
    }

    @Test fun forwardMotionOnRailsBoardsWithoutButton() {
        val n = Navigation(Plan(listOf(ride), walk()), t - 60)
        n.tick(t, fix(0.0, t))
        n.tick(t + 5, fix(38.0, t + 5, 8.0))
        val f = n.tick(t + 10, fix(86.0, t + 10, 9.0))
        assertEquals(Stage.RIDE, f.stage)
        assertEquals(Source.PHONE, f.source)
        assertTrue(f.tunnel)
        assertEquals(Stage.RIDE, n.tick(t + 100).stage)
        n.undoBoarding(t + 101)
        assertEquals(Stage.WAIT, n.tick(t + 101).stage)
    }

    @Test fun passingTramClockAndWalkingCannotBoard() {
        val n = Navigation(Plan(listOf(ride)), t - 60)
        n.tick(t, fix(0.0, t))
        for (i in 1..8) {
            val stamp = t + i * 5
            val f = n.tick(stamp, fix(10.0 * i, stamp, 2.0),
                Movement(Activity.WALKING, stamp, stamp), vehicle(stamp, 60.0 * i))
            assertEquals(Stage.WAIT, f.stage)
        }
        assertEquals(Stage.WAIT, n.tick(t + 250).stage)
    }

    @Test fun vehicleRecognitionAndMatchingTrainCanBoardUnderground() {
        val n = Navigation(Plan(listOf(ride), walk()), t - 100)
        n.tick(t - 8, Fix(origin.entrances.last(), 5.0, null, t - 8))
        n.tick(t + 7, live = vehicle(t + 7, 30.0))
        val result = n.tick(t + 18, movement = Movement(Activity.VEHICLE, t + 16), live = vehicle(t + 18, 110.0))
        assertEquals(Stage.RIDE, result.stage)
        assertEquals(Source.TEC, result.source)
    }

    @Test fun staleOrDifferentTrainIsNeverMeasured() {
        assertNull(vehicle(t, 5.0, t - 36).vehicle(ride, t))
        assertNull(vehicle(t, 5.0, date = "2026-12-14").vehicle(ride, t))
        assertNotNull(vehicle(t, 5.0, date = "20261213").vehicle(ride, t))
        val n = Navigation(Plan(listOf(ride)), t)
        n.tick(t)
        n.confirm(t)
        val f = n.tick(t + 20, fix(50.0, t), live = vehicle(t + 20, 200.0, t - 20))
        assertEquals(Source.CLOCK, f.source)
        assertTrue(f.source.estimated)
    }

    @Test fun alertsOncePerStopAndFinalWalk() {
        val end = Foot(Path(listOf(destination.point, ride.stops[ride.to + 1].station.point)), 300, emptyList())
        val n = Navigation(Plan(listOf(ride), after = end, deadline = ride.arrive + 100), t)
        n.tick(t)
        n.confirm(t)
        for (i in ride.from + 1..ride.to) {
            val stamp = ride.arrival(i)
            val result = n.tick(stamp, gps(i))
            assertEquals(ride.stops[i].station.name, result.ride!!.stops[result.current!!].station.name)
            assertTrue(result.late)
            val notices = n.takeNotices()
            assertEquals(1, notices.count { it.title == ride.stops[i].station.name })
            if (i == ride.to - 1) assertTrue(notices.any { it.title.contains("Prépare") })
            n.tick(stamp + 2, gps(i))
            assertTrue(n.takeNotices().isEmpty())
        }
        assertEquals(Stage.ALIGHT, n.tick(ride.arrive + 3).stage)
        n.confirm(ride.arrive + 4)
        assertEquals(Stage.WALK, n.tick(ride.arrive + 4).stage)
        val time = ride.arrive + 304
        assertEquals(Stage.DONE, n.tick(time, Fix(end.path.points.last(), 4.0, null, time)).stage)
        assertTrue(n.expired(time + 21))
    }

    @Test fun noSilentEndOnEstimateAndCanCorrect() {
        val n = Navigation(Plan(listOf(ride)), t)
        n.tick(t)
        n.confirm(t)
        assertEquals(Stage.ALIGHT, n.tick(ride.arrive + 1).stage)
        assertEquals(Stage.ALIGHT, n.tick(ride.arrive + 61).stage)
        n.correct(ride.to - 2, ride.arrive + 70)
        val f = n.tick(ride.arrive + 71)
        assertEquals(Source.USER, f.source)
        assertTrue(f.title.contains("Leernes"))
        assertEquals(Stage.RIDE, f.stage)
    }

    @Test fun cancellationDelayAndSkippedPlatform() {
        val cancelled = update(t, JSONObject().put("cancelled", true))
        assertTrue(cancelled.timing(ride, t).cancelled)
        assertFalse(cancelled.timing(ride, t + 601).cancelled)
        val n = Navigation(Plan(listOf(ride)), t)
        assertNull(n.tick(t, live = cancelled).action)
        val delay = update(t, JSONObject().put("delay", 90).put("stops",
            JSONArray().put(JSONObject().put("seq", ride.last.sequence).put("state", 1))))
        assertTrue(delay.timing(ride, t).disrupted)
        assertEquals(t + 90, delay.timing(ride, t).depart(ride.from))
        assertFalse(data.routes("M2", origin.id, destination.id, time, live = cancelled, at = t).contains(ride))
    }

    @Test fun onlyExactGitHubTagsMayOfferAnUpdate() {
        val url = Update.RELEASES + "/tag/android-v"
        assertEquals(1000, Update.fromUrl(url + "0.1.0")?.code)
        assertEquals(1001, Update.fromUrl(url + "0.1.1")?.code)
        assertEquals(1004010, Update.fromUrl(url + "1.4.10")?.code)
        assertNull(Update.fromUrl(url + "0.1.0#extra"))
        assertNull(Update.fromUrl(url + "1.8.0/elsewhere"))
        assertNull(Update.fromUrl(url + "9999.1.0"))
        assertNull(Update.fromUrl(url.replace("github.com", "github.com.example.net") + "2.0.0"))
        assertNull(Update.fromUrl(url.replace("mytec", "other") + "2.0.0"))
    }

    @Test fun bridgeChecksCalendarStationsAndBounds() {
        val ref = JSONObject().put("trip", ride.trip.id).put("date", ride.date.toString())
            .put("line", ride.line).put("from", ride.from).put("to", ride.to)
            .put("start", origin.id).put("end", destination.id)
        val msg = JSONObject().put("type", "journey.v1").put("rides", JSONArray().put(ref))
        assertEquals(ride, Plan.fromWeb(msg.toString(), data).rides.single())
        ref.put("line", "M4")
        assertTrue(runCatching { Plan.fromWeb(msg.toString(), data) }.isFailure)
        assertTrue(runCatching { Plan.fromWeb(" ".repeat(480001), data) }.isFailure)
        assertTrue(runCatching { Update(2, "1.2.3/../../other") }.isFailure)
        assertEquals("https://github.com/The0px/mytec/releases/tag/android-v1.2.3", Update(2, "1.2.3").url)
    }
}
