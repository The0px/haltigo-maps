package com.nxtaigen.mytec

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PlansSearchTest {
    private fun input() = JSONObject().put("type","plansSearch")
        .put("query","Bruxelles-Midi").put("city","brussels").put("language","fr")

    @Test fun textIsPassedSeparatelyFromTheUrlAndOnlyKnownFieldsAreCopied() {
        val data = input().put("mode","metro").put("operator","stib").put("gps", "no").put("route","no")
        val request = JSONObject(plansRequest(data)!!)
        assertEquals("$ORIGIN/plans.html?search=1", SEARCH_PLANS)
        assertEquals("Bruxelles-Midi", request.getString("query"))
        assertEquals("metro", request.getString("mode"))
        assertEquals("stib", request.getString("operator"))
        assertFalse(request.has("gps"))
        assertFalse(request.has("route"))
        val local = JSONObject(plansRequest(data.put("local",true).put("line","M2"))!!)
        assertTrue(local.getBoolean("local"))
        assertEquals("M2",local.getString("line"))
        assertFalse(local.has("mode"))
        assertFalse(local.has("operator"))
    }

    @Test fun invalidSettingsAndOversizedInputAreRejected() {
        assertNull(plansRequest(input().put("local",true).put("line","M2&query=test")))
        assertNull(plansRequest(input().put("language","es")))
        assertNull(plansRequest(input().put("query","a".repeat(121))))
        assertNull(plansRequest(input().put("city","https://example.org")))
        assertNull(plansRequest(input().put("mode","unknown")))
        assertNull(plansRequest(input().put("operator","unknown")))
    }

    @Test fun onlyAnOperatorStopCanReturnToTheSignedUi() {
        val start = "$ORIGIN/plans-stop?stop="
        for (agency in listOf("sncb","tec","stib","delijn"))
            assertEquals("$agency:AB/23", plansStop("$start$agency%3AAB%2F23"))
        for (bad in listOf("tec%3A", "other%3A123", "tec%3A123&stop=x", "tec%3A123#x",
            "tec%3A001%0A", "tec%3A%", "sncb%3A" + "0".repeat(401)))
            assertNull(plansStop(start + bad))
        assertNull(plansStop("$ORIGIN.example.org/plans-stop?stop=tec%3A123"))
        assertNull(plansStop("$ORIGIN@other.invalid/plans-stop?stop=tec%3A123"))
        assertNull(plansStop("$ORIGIN/plans.html?stop=sncb%3A123"))
    }
}
