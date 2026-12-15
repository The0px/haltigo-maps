package com.nxtaigen.mytec

// The frame has its own synthetic origin. Never forward a missing asset
// there to DNS, nor grant the Google SDK access to the native bridge.
internal const val MAP_HOST = "maps.haltigo.app"
internal const val MAP_FRAME = "https://$MAP_HOST/google.html"

internal fun mapResource(host: String?, method: String): Boolean {
    if (host == null || host.length > 253 || host.contains("..") || host.startsWith('.'))
        return false
    val api = host.endsWith(".googleapis.com")
    if (method == "POST" || method == "OPTIONS") return api || host == "maps.google.com"
    return method == "GET" &&
        (api ||
            host.endsWith(".gstatic.com") ||
            host.endsWith(".googleusercontent.com") ||
            host == "www.google.com" ||
            host == "maps.google.com")
}

internal fun frameAsset(path: String): Boolean =
    path == "/google.html" || path.matches(assetPattern)

private val assetPattern = Regex("/assets/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\\.(js|css)")
