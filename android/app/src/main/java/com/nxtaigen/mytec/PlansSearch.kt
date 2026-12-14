package com.nxtaigen.mytec

import org.json.JSONObject
import java.net.URLDecoder

internal const val SEARCH_PLANS = "$ORIGIN/plans.html?search=1"
private const val STOP_LINK = "$ORIGIN/plans-stop?stop="
private val operators = setOf("sncb", "tec", "stib", "delijn")

// Forward only search input and public display preferences to the isolated page.
internal fun plansRequest(message: JSONObject): String? {
    if (message.optString("type") != "plansSearch") return null
    val query = message.opt("query") as? String ?: return null
    val language = message.optString("language")
    val city = message.optString("city")
    if (query.length > 120 || query.any(Char::isISOControl) ||
        language !in setOf("fr", "nl", "de") || !city.matches(Regex("[a-z]{3,24}"))) return null
    val result = JSONObject().put("type", "plansSearch")
        .put("query", query).put("language", language).put("city", city)
    if (message.opt("local") == true) {
        result.put("local", true)
        if (message.has("line")) {
            val line = message.optString("line")
            if (!line.matches(Regex("M[1-9]"))) return null
            result.put("line", line)
        }
    } else {
        for ((key, values) in listOf("operator" to operators, "mode" to setOf("train", "bus", "tram", "metro"))) {
            if (!message.has(key)) continue
            val value = message.optString(key)
            if (value !in values) return null
            result.put(key, value)
        }
    }
    return result.toString()
}

// These links are intercepted in the separate WebView. They never open a
// browser, reach the network, or carry a place, coordinates or route parameters.
internal fun plansStop(link: String): String? {
    if (!link.startsWith(STOP_LINK) || link.length > 4096) return null
    val encoded = link.removePrefix(STOP_LINK)
    if (encoded.any { it in "&?#=+" }) return null
    val id = runCatching { URLDecoder.decode(encoded, "UTF-8") }.getOrNull() ?: return null
    if (id.length > 400 || id.any(Char::isISOControl) || '\uFFFD' in id ||
        id.substringBefore(':') !in operators || id.substringAfter(':', "").isBlank()) return null
    return id
}
