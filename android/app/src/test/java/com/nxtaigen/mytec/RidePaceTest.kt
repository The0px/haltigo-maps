package com.nxtaigen.mytec

import kotlin.math.*
import org.junit.Assert.*
import org.junit.Test

class RidePaceTest {
    @Test
    fun onlySustainedAccelerationAlongTheRouteIsUseful() {
        val filter = RideAcceleration()
        for (i in 0..15) filter.sample(i / 20.0, 1.05, 0.0, 0.1, 0.03)
        assertTrue(filter.along(0.75, 90.0)!! > 0.9)
        assertTrue(filter.along(0.75, 270.0)!! < -0.9)
        assertNull(filter.along(0.75, 0.0))
        assertNull(filter.along(1.05, 90.0))
        filter.sample(0.8, 1.25, 0.0, 0.0, 1.6)
        assertNull(filter.along(0.80, 90.0))
        filter.sample(0.85, 1.25, 0.0, 0.0, 0.0)
        assertNull(filter.along(0.85, 90.0))
        filter.reset()
        assertNull(filter.along(0.85, 90.0))
        for (i in 0..40) filter.sample(i / 20.0, 1.1, 0.0, 4.0, 0.0)
        assertNull(filter.along(2.0, 90.0))
    }

    @Test
    fun accelerationChangesPaceButCannotCreateAServiceOrMoveAStoppedVehicle() {
        fun run(a: Double?, stopped: Boolean = false, hz: Int = 60): Double {
            val motion = RidePace()
            var shown = 0.0
            for (i in 0..(hz * 5)) {
                val time = i.toDouble() / hz
                val raw = 200.0 + if (stopped) 0.0 else 10 * time
                shown =
                    motion.position(
                        raw,
                        time,
                        Source.CLOCK,
                        80.0,
                        true,
                        stopped,
                        a,
                        120.0,
                        270.0,
                        25.0,
                    )
                assertTrue(abs(shown - raw) <= 3.00001)
            }
            return shown
        }
        assertEquals(250.0, run(null), 0.001)
        assertTrue(run(0.95) > 250.5)
        assertTrue(run(-0.95) < 249.5)
        assertEquals(run(0.95, hz = 30), run(0.95, hz = 90), 0.07)
        assertEquals(200.0, run(1.0, true), 0.001)
    }

    @Test
    fun changingSourceDoesNotRestartOnEveryFrameOrCrossTheNextPlatform() {
        val motion = RidePace()
        fun step(s: Double, value: Double, source: Source, report: Double) =
            motion.position(value, s, source, report, true, false, null, 0.0, 1300.0, 25.0)
        step(0.0, 200.0, Source.PHONE, 0.0)
        var prior = step(0.5, 206.0, Source.PHONE, 0.0)
        assertEquals(206.0, step(0.5, 605.0, Source.TEC, 1.0), 0.01)
        for (i in 1..900) {
            val t = i / 60.0
            val p = step(0.5 + t, 605.0 + 12 * t, Source.TEC, 1.0)
            assertTrue(abs(p - prior) < 1.4)
            prior = p
        }
        assertEquals(785.0, prior, 0.01)
        assertEquals(prior, step(15.5, 620.0, Source.CLOCK, 7.0), 0.01)
        assertTrue(step(15.6, 621.0, Source.CLOCK, 7.0) > 780)
        assertEquals(1300.0, step(30.0, 1600.0, Source.PHONE, 30.0), 0.01)
    }
}
