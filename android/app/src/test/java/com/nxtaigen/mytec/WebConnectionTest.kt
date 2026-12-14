package com.nxtaigen.mytec

import org.junit.Assert.assertEquals
import org.junit.Test

class WebConnectionTest {
    private val changes = mutableListOf<Boolean>()
    private val state = WebAvailability<Int> { changes.add(it) }

    @Test fun airplaneModeThenCaptiveWifiAndReconnection() {
        state.available(null)
        state.available(1)
        state.capabilities(1, internet = true, validated = false)
        state.capabilities(1, internet = true, validated = true)
        state.capabilities(1, internet = true, validated = true)
        state.lost(1)
        assertEquals(listOf(false, true, false), changes)
    }

    @Test fun wifiToMobileDoesNotRestartTheMap() {
        state.available(1)
        state.capabilities(1, internet = true, validated = true)
        state.available(2)
        state.lost(1)
        state.capabilities(2, internet = true, validated = true)
        state.capabilities(1, internet = true, validated = false)
        assertEquals(listOf(true), changes)
    }

    @Test fun lossOfValidationOnTheSameNetworkPausesLiveData() {
        state.available(1)
        state.capabilities(1, internet = true, validated = true)
        state.capabilities(1, internet = true, validated = false)
        state.capabilities(1, internet = false, validated = true)
        state.capabilities(1, internet = true, validated = true)
        assertEquals(listOf(true, false, true), changes)
    }

    @Test fun lateSignalsCannotTouchADestroyedWebView() {
        state.available(1)
        state.capabilities(1, internet = true, validated = true)
        state.close()
        state.lost(1)
        state.available(2)
        state.capabilities(2, internet = false, validated = false)
        assertEquals(listOf(true), changes)
    }
}
