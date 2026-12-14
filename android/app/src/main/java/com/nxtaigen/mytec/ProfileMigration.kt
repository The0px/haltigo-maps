package com.nxtaigen.mytec

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.core.content.edit
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

private const val OLD = "https://mytec.nxtaigen.com"
private const val PAGE = "/profile.html"
private const val CHANNEL = "HaltigoProfile"

// A temporary, local-only document on each storage origin. The navigation
// channel is restricted to /android and never receives the transferred data.
internal class ProfileMigration(private val view: WebView, private val open: () -> Unit) {
    private var values: String? = null
    @Volatile private var active = false
    private val timeout = Runnable { finish(false) }

    fun asset(request: WebResourceRequest): WebResourceResponse? {
        if (!active || request.method != "GET") return null
        val file = if (request.isForMainFrame) "profile.html" else "profile.js"
        if (request.url.toString() !in setOf("$OLD/$file", "$ORIGIN/$file")) return null
        val mime = if (request.isForMainFrame) "text/html" else "application/javascript"
        val headers = mapOf("Content-Security-Policy" to "default-src 'none'; script-src 'self'; base-uri 'none'",
            "Cache-Control" to "no-store")
        return WebResourceResponse(mime, "utf-8", 200, "OK", headers, view.context.assets.open(file))
    }

    fun start() {
        val context = view.context
        if (context.prefs.getBoolean("profileMoved", false) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return open()
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        if (info.firstInstallTime == info.lastUpdateTime) {
            context.prefs.edit { putBoolean("profileMoved", true) }
            return open()
        }
        active = true
        WebViewCompat.addWebMessageListener(view, CHANNEL, setOf(OLD, ORIGIN)) { sender, message, origin, main, reply ->
            if (!active || !main || sender !== view || message.type != WebMessageCompat.TYPE_STRING) return@addWebMessageListener
            val data = message.data ?: return@addWebMessageListener
            val source = origin.toString().removeSuffix("/")
            if (view.url != source + PAGE) return@addWebMessageListener
            if (source == OLD && values == null && data.length <= 130000) {
                if (data == "{}") return@addWebMessageListener finish(true)
                values = data
                view.loadUrl(ORIGIN + PAGE)
            } else if (source == ORIGIN && values != null) {
                if (data == "ready") reply.postMessage(values!!)
                else finish(data == "done")
            }
        }
        view.postDelayed(timeout, 4500)
        view.loadUrl(OLD + PAGE)
    }

    fun cancel() {
        view.removeCallbacks(timeout)
        values = null
        if (active && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
            WebViewCompat.removeWebMessageListener(view, CHANNEL)
        active = false
    }

    private fun finish(success: Boolean) {
        if (!active) return
        cancel()
        if (success) view.context.prefs.edit { putBoolean("profileMoved", true) }
        open()
    }
}
