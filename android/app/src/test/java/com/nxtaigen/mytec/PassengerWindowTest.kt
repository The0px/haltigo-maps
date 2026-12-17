package com.nxtaigen.mytec

import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import org.junit.Assert.*
import org.junit.Test

class PassengerWindowTest {
    private val density = Density(2f)

    @Test
    fun aStoredPreferenceIgnoresThePhoneUntilSystemIsPickedAgain() {
        for (system in listOf(false, true)) {
            for (key in listOf(null, "system", "unexpected")) assertEquals(
                system,
                Appearance.read(key).dark(system),
            )
            assertTrue(Appearance.read("dark").dark(system))
            assertFalse(Appearance.read("light").dark(system))
        }
        for (choice in Appearance.entries) assertSame(choice, Appearance.read(choice.key))
    }

    @Test
    fun bookPreservesBothPanesAndTheInsetsOnAnAsymmetricFold() {
        val feature = WindowFold(vertical = true, from = 856, to = 900, extent = 2200)
        val pane = requireNotNull(feature.split(870.dp, 1000.dp, 20.dp, 40.dp, density))
        assertTrue(pane.vertical)
        assertEquals(400.dp, pane.first)
        assertEquals(432.dp, pane.second)
        assertFalse(pane.useFirst)
        assertEquals(870.dp, pane.first + pane.second + 22.dp + 16.dp)
    }

    @Test
    fun aCreaseWithoutThicknessStillSeparatesTheMapFromScrollableControls() {
        val flex = WindowFold(vertical = false, from = 1230, to = 1230, extent = 900)
        val open = requireNotNull(flex.split(450.dp, 1130.dp, 0.dp, 25.dp, density))
        assertFalse(open.vertical)
        assertEquals(580.dp, open.first)
        assertEquals(530.dp, open.second)
        assertFalse(open.useFirst)
        val typing = requireNotNull(flex.split(450.dp, 655.dp, 0.dp, 25.dp, density))
        assertTrue(typing.useFirst)
        assertEquals(open.first, typing.first)
    }

    @Test
    fun stalePostureDuringRotationAndFoldsOutsideTheAppAreIgnored() {
        val seam = WindowFold(false, 600, 604, 820)
        assertNull(seam.split(911.dp, 408.dp, 0.dp, 0.dp, density))
        assertNull(seam.split(400.dp, 240.dp, 0.dp, 0.dp, density))
        assertNull(seam.copy(from = 608).split(410.dp, 806.dp, 0.dp, 0.dp, density))
        assertNotNull(seam.split(410.dp, 806.dp, 0.dp, 24.dp, density))
    }
}
