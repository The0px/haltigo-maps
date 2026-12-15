package com.nxtaigen.mytec

import org.junit.Assert.*
import org.junit.Test

class PassengerControlsTest {
    @Test
    fun walkArrowsUseTheManeuverEvenAfterChangingLanguage() {
        val left = Cue(10.0, "Linksaf", direction = "left")
        val right = Cue(20.0, "Rechts abbiegen", direction = "right")
        assertEquals(R.drawable.ht_corner_up_left, left.icon)
        assertEquals(R.drawable.ht_corner_up_right, right.icon)
        assertEquals(R.drawable.ht_footprints, Cue(35.0, "Traverse").icon)
    }

    @Test
    fun dockSelectsReleaseAtAllWidthsAndCancelsOutside() {
        for (width in listOf(244, 330, 420, 1080)) {
            for (i in 0..3) {
                val x = width * (i + 0.5f) / 4
                assertEquals(i, dockIndex(x, 24f, width, 54, 4))
            }
            assertNull(dockIndex(20f, 130f, width, 54, 4))
            assertNull(dockIndex(20f, -23f, width, 54, 4))
        }
        assertNull(dockIndex(75f, 20f, 0, 0, 4))
    }

    @Test
    fun dockFollowsTheSameTabAcrossResizesAndClampsSpringOvershoot() {
        for (rtl in listOf(false, true)) {
            for (width in listOf(741, 1248, 849)) {
                val cell = width / 4f
                for (i in 0..3) {
                    val left = dockLeft(i.toFloat(), width.toFloat(), 4, rtl)
                    val x = left + cell * 0.5f
                    assertEquals(i, dockIndex(x, 24f, width, 54, 4, rtl))
                }
                assertEquals(1.5f * cell, dockLeft(1.5f, width.toFloat(), 4, rtl), 0.01f)
                assertEquals(
                    if (rtl) cell * 3 else 0f,
                    dockLeft(-0.15f, width.toFloat(), 4, rtl),
                    0.01f,
                )
                assertEquals(
                    if (rtl) 0f else cell * 3,
                    dockLeft(3.2f, width.toFloat(), 4, rtl),
                    0.01f,
                )
            }
        }
    }

    @Test
    fun updatesAlwaysExplainTheNextStep() {
        val installed = AppStatus("IDLE", 0, "", "Tu utilises la dernière version.", false)
        val newer = installed.copy(version = "0.4.8", message = "")
        assertEquals(800L, checkFeedbackDelay(true, 0L))
        assertEquals(0L, checkFeedbackDelay(false, 0L))
        assertEquals(0L, checkFeedbackDelay(true, 2500L))
        assertTrue(installed.copy(phase = "CHECKING").riderStatus().startsWith("Vérification"))
        assertTrue(installed.riderStatus().contains("dernière version"))
        assertTrue(newer.riderStatus().contains("0.4.8 est disponible"))
        assertTrue(newer.copy(phase = "DOWNLOADING", percent = 72).riderStatus().contains("72 %"))
        assertTrue(newer.copy(phase = "VERIFYING").riderStatus().contains("signature"))
        assertTrue(newer.copy(phase = "READY").riderStatus().contains("prête"))
        assertEquals("Hors connexion", newer.copy(message = "Hors connexion").riderStatus())
    }

    @Test
    fun onlyVerifiedRadioPacketsProveReceptionAfterUnlock() {
        val tag = RideTag(ByteArray(32) { it.toByte() })
        val off = 1_700_000_010L
        val packet = tag.packet(null, off, 0xbabcde)
        val invalid = RideTag(ByteArray(32)).match(packet, 64, off)
        val late = tag.match(packet, 64, off + 19)
        val none = RadioReceipt().record(invalid, off, true).record(late, off + 19, true)
        assertEquals(RadioReceipt(), none)
        val received = none.record(tag.match(packet, 64, off), off, true)
        val after = tag.packet(RideSignal(72, off + 5), off + 5, 0xbabcde)
        val opened = received.record(tag.match(after, 64, off + 5), off + 5, false)
        assertEquals(off, opened.screenOff)
        assertEquals(off + 5, opened.received)
        assertNull(opened.recent(off + 301).screenOff)
        assertEquals(RadioReceipt(), opened.recent(off + 306))
    }

    @Test
    fun sharedIosRadioVectorsAndGattFraming() {
        val radio = RideTag(ByteArray(32) { it.toByte() })
        val at = 1_700_000_010L
        val sample = RideSignal(81, at)
        val bytes = radio.packet(sample, at, 0xbabcde)
        assertEquals("babcde08e694599e16c0e4ec42", bytes.hex())
        assertEquals("babcde4abb389f66bd4f5a19c9", radio.packet(null, at, 0xbabcde).hex())
        assertEquals(sample, radio.match(bytes, 64, at + 18)?.sample)
        assertNull(radio.match(bytes, 64, at + 19))
        assertTrue(RideService.singleFrame(false, 0, bytes))
        assertFalse(RideService.singleFrame(true, 0, bytes))
        assertFalse(RideService.singleFrame(false, 1, bytes))
        assertFalse(RideService.singleFrame(false, 0, bytes + 0))
        assertFalse(RideService.singleFrame(false, 0, null))
    }
}
