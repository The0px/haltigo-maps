package com.nxtaigen.mytec

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class MapFrameTest {
    @Test
    fun ownOriginOnlyForSignedFiles() {
        assertNotEquals(ORIGIN, "https://$MAP_HOST")
        assertTrue(frameAsset("/google.html"))
        assertTrue(frameAsset("/assets/google-frame_1982.js"))
        assertTrue(frameAsset("/assets/layer.2.css"))
        for (path in
            listOf(
                "/android",
                "/api/live",
                "/api/network",
                "/index.html",
                "/plans.html",
                "/assets/../../x.js",
                "/assets/x.js.html",
                "/.env",
                "/assets/x.js?q=1",
            )) assertFalse(path, frameAsset(path))
    }

    @Test
    fun frameConnectionsAreNarrow() {
        assertTrue(mapResource("maps.googleapis.com", "GET"))
        assertTrue(mapResource("places.googleapis.com", "POST"))
        assertTrue(mapResource("fonts.gstatic.com", "GET"))
        for (host in
            listOf(
                null,
                "evilgoogleapis.com",
                "googleapis.com.invalid",
                "www.google.com.evil",
                "haltigo.app",
                MAP_HOST,
                "api.mapbox.com",
                "maps..googleapis.com",
            )) assertFalse(host, mapResource(host, "GET"))
        assertFalse(mapResource("fonts.gstatic.com", "POST"))
        assertFalse(mapResource("maps.googleapis.com", "PUT"))
        val policy = File(System.getProperty("assets"), "google-policy.txt").readText()
        assertTrue(policy.contains("frame-ancestors 'self' $ORIGIN"))
        assertTrue(policy.contains("default-src 'none'"))
        assertFalse(policy.contains("frame-ancestors *"))
    }
}
