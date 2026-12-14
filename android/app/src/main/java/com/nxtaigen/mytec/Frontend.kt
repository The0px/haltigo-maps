package com.nxtaigen.mytec

import android.annotation.SuppressLint
import android.net.Uri
import android.view.View
import android.webkit.*
import android.widget.FrameLayout
import androidx.core.net.toUri
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.InputStream

private const val ENTRY = "$ORIGIN/android"
private const val TILES = "tiles.openfreemap.org"
private const val POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
    "connect-src 'self' https://$TILES https://api.mapbox.com https://events.mapbox.com; " +
    "img-src 'self' data: blob: https://$TILES; " +
    "worker-src 'self' blob:; font-src 'self'; manifest-src 'self'; base-uri 'none'; " +
    "frame-src 'none'; form-action 'none'; object-src 'none'"
private val headers = mapOf("X-Content-Type-Options" to "nosniff", "Cache-Control" to "no-store",
    "Content-Security-Policy" to POLICY, "Referrer-Policy" to "strict-origin-when-cross-origin")
private val types = mapOf("js" to "application/javascript", "css" to "text/css",
    "woff2" to "font/woff2", "woff" to "font/woff", "png" to "image/png", "svg" to "image/svg+xml",
    "mp3" to "audio/mpeg", "webmanifest" to "application/manifest+json", "webp" to "image/webp", "json" to "application/json")
private val asset = Regex("/(?:assets/)?[a-zA-Z0-9_-][a-zA-Z0-9_.-]*")
private val attributionHosts = setOf("www.mapbox.com", "apps.mapbox.com", "www.openstreetmap.org")
private val endpoints = setOf("/api/live", "/api/search", "/api/walk", "/api/mapbox", "/api/transit")

private fun Uri.secureHost() = if (scheme == "https" && userInfo == null && (port == -1 || port == 443))
    host?.lowercase() else null
private fun Uri.haltigo() = secureHost() == ORIGIN.removePrefix("https://")

// Both documents own their touch gestures. Only the map, never the surrounding
// interface, scales when the user pinches. Keep the system font scale intact.
private fun WebSettings.fixViewport() {
    setSupportZoom(false)
    builtInZoomControls = false
    displayZoomControls = false
    loadWithOverviewMode = false
    useWideViewPort = false
}

private fun response(type: String, data: InputStream) =
    WebResourceResponse(type, null, 200, "OK", headers, data)
private fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, null)

// Serve a self-contained, signed UI at the HTTPS origin. Never fall through to
// the network for HTML, scripts or unknown assets, even on a missing file.
class Frontend(private val activity: MainActivity, private val parent: FrameLayout) {
    private var web: WebView? = null
    private var connection: WebConnection? = null
    @Volatile private var migration: ProfileMigration? = null
    private var plans: WebView? = null
    private var reply: JavaScriptReplyProxy? = null
    private var paused = false
    private val repo = activity.repo

    private fun local(request: WebResourceRequest): WebResourceResponse? {
        migration?.asset(request)?.let { return it }
        val url = request.url
        val path = url.encodedPath ?: return missing()
        if (request.isForMainFrame) {
            if (url.toString() != ENTRY || request.method != "GET") return missing()
            return response("text/html", activity.assets.open("web/index.html"))
        }
        val host = url.secureHost()
        if (request.method == "GET" && (host == TILES || host == "api.mapbox.com")) return null
        if (request.method == "POST" && host == "events.mapbox.com" && path == "/events/v2") return null
        if (!url.haltigo()) return missing()
        if (path in endpoints) return null
        if (request.method != "GET") return missing()
        if (path == "/api/network") {
            val revision = url.getQueryParameter("published")?.toLongOrNull() ?: 0L
            val data = repo.scheduleBytes(revision)
            return response("application/json", ByteArrayInputStream(data))
        }
        if (path == "/api/scenery") return response("application/json", activity.assets.open("scenery.json"))
        if (path == "/api/foot") return response("application/json", activity.assets.open("foot.json"))
        if (!asset.matches(path)) return missing()
        val type = types[path.substringAfterLast('.')] ?: return missing()
        return response(type, activity.assets.open("web$path"))
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun open() {
        if (web != null) return
        val view = WebView(activity)
        web = view
        view.setBackgroundColor(android.graphics.Color.WHITE)
        view.isVerticalScrollBarEnabled = false
        view.isHorizontalScrollBarEnabled = false
        view.overScrollMode = View.OVER_SCROLL_NEVER
        parent.addView(view, FrameLayout.LayoutParams(-1, -1))
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(true)
            setSupportMultipleWindows(false)
            fixViewport()
            mediaPlaybackRequiresUserGesture = true
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(false)
            setAcceptThirdPartyCookies(view, false)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(view, "HaltigoNative", setOf(ORIGIN)) { sender, message, origin, main, proxy ->
                if (!main || !origin.haltigo() || sender !== web || sender.url != ENTRY || !sender.isShown ||
                    message.type != WebMessageCompat.TYPE_STRING) return@addWebMessageListener
                val raw = message.data ?: return@addWebMessageListener
                if (raw.length !in 2..Plan.MAX_MESSAGE) return@addWebMessageListener
                val command = runCatching { JSONObject(raw) }.getOrNull() ?: return@addWebMessageListener
                if (command.optString("type") == "ready") {
                    reply = proxy
                    activity.publish(true)
                } else if (reply != null && !paused) activity.handle(command, raw)
            }
        } else activity.toast(tr("Actualise Android System WebView pour le suivi écran verrouillé."))

        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (request.isForMainFrame && request.hasGesture() && url.secureHost() in attributionHosts)
                    activity.open(android.content.Intent(android.content.Intent.ACTION_VIEW, url))
                return true
            }

            override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse? =
                try { local(request) } catch (_: Exception) { missing() }

            override fun onReceivedError(v: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame && v === web) failed(v)
            }
            override fun onReceivedHttpError(v: WebView, request: WebResourceRequest, error: WebResourceResponse) {
                if (request.isForMainFrame && v === web) failed(v)
            }
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (v === web) failed(v)
                return true
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (!origin.toUri().haltigo() || !view.isShown || view !== web || view.url != ENTRY) {
                    callback.invoke(origin, false, false)
                    return
                }
                activity.requestLocation {
                    callback.invoke(origin, it && view.isShown && view === web && view.url == ENTRY, false)
                }
            }
        }
        connection = WebConnection(view)
        val transfer = ProfileMigration(view) {
            migration = null
            if (web === view) view.loadUrl(ENTRY)
        }
        migration = transfer
        transfer.start()
    }

    // Keep the vendor map in a different renderer document. It has neither
    // the native message listener nor access to files, sensors or the phone's GPS.
    fun openPlans(id: String, line: String?) {
        val target = "$ORIGIN/plans.html".toUri().buildUpon().appendQueryParameter("station", id)
        if (line != null) target.appendQueryParameter("line", line)
        presentPlans(target.build().toString())
    }

    fun searchPlans(message: JSONObject) {
        val seed = plansRequest(message) ?: return
        presentPlans(SEARCH_PLANS, seed)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun presentPlans(address: String, seed: String? = null) {
        if (plans != null || paused || web == null) return
        val view = WebView(activity)
        plans = view
        view.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            fixViewport()
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
        view.webViewClient = object : WebViewClient() {
            private var initial = seed
            override fun onPageFinished(v: WebView, url: String) {
                val data = initial ?: return
                if (v !== plans || url != SEARCH_PLANS || v.url != SEARCH_PLANS) return
                initial = null
                runCatching { v.postWebMessage(WebMessage(data), ORIGIN.toUri()) }.onFailure { fail() }
            }

            private fun fail() {
                if (view === plans) {
                    closePlans()
                    activity.toast(tr("Le plan d’accès est indisponible. Tes horaires restent accessibles."))
                }
            }

            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (!request.isForMainFrame) return url.secureHost()?.endsWith(".apple-mapkit.com") != true
                if (url.toString() == address) return false
                if (address == SEARCH_PLANS && v === plans && v.url == address && request.hasGesture() &&
                    request.method == "GET" && !request.isRedirect && url.haltigo()) {
                    val id = plansStop(url.toString())
                    if (id != null) {
                        parent.post {
                            if (view === plans && !paused && closePlans()) {
                                send(JSONObject().put("type", "plansStop").put("id", id))
                            }
                        }
                        return true
                    }
                }
                if (url.toString() == "$ORIGIN/") parent.post { if (view === plans) closePlans() }
                else if (request.hasGesture() && url.secureHost() in setOf("www.apple.com", "maps.apple.com", "legal.apple.com"))
                    activity.open(android.content.Intent(android.content.Intent.ACTION_VIEW, url))
                return true
            }
            override fun onReceivedError(v: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) fail()
            }
            override fun onReceivedHttpError(v: WebView, request: WebResourceRequest, error: WebResourceResponse) {
                if (request.isForMainFrame) fail()
            }
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                fail()
                return true
            }
        }
        web?.apply { visibility = View.INVISIBLE; onPause() }
        parent.addView(view, FrameLayout.LayoutParams(-1, -1))
        view.loadUrl(address)
    }

    fun closePlans(): Boolean {
        val view = plans ?: return false
        plans = null
        parent.removeView(view)
        view.destroy()
        web?.visibility = View.VISIBLE
        if (!paused) {
            web?.onResume()
            if (reply != null) activity.publish(true)
        }
        return true
    }

    private fun failed(v: WebView) {
        if (web !== v) return
        destroy()
        activity.showRetry()
    }

    fun send(message: JSONObject): Boolean {
        val channel = reply ?: return false
        if (paused || plans != null || web?.url != ENTRY || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return false
        return runCatching { channel.postMessage(message.toString()) }.isSuccess
    }

    fun pause() {
        if (paused) return
        paused = true
        (plans ?: web)?.onPause()
        web?.pauseTimers()
    }
    fun resume() {
        if (!paused) return
        web?.resumeTimers()
        (plans ?: web)?.onResume()
        paused = false
    }
    fun destroy() {
        reply = null
        closePlans()
        val view = web ?: return
        migration?.cancel()
        migration = null
        connection?.close()
        connection = null
        resume()
        web = null
        parent.removeView(view)
        view.destroy()
    }
}
