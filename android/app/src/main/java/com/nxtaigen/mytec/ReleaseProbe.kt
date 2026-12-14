package com.nxtaigen.mytec

import android.os.Handler
import android.os.Looper
import android.webkit.*
import java.io.ByteArrayInputStream

// Reuse GitHub's browser session without exposing its cookies to Kotlin or the MyTEC site.
// Only the exact private repository's latest-release redirect can announce a new version.
class ReleaseProbe(private val app: MainActivity) {
    private val main = Handler(Looper.getMainLooper())
    private var browser: WebView? = null
    private var attempted = 0L
    private val latest = Update.RELEASES + "/latest"

    fun check(manual: Boolean) {
        if (browser != null || app.repo.checking) return
        val at = now()
        if (!manual && (at - attempted < 3600 || at - app.prefs.getLong("checked", 0) < 86400)) return
        attempted = at
        app.repo.checking()
        runCatching {
            val view = WebView(app)
            browser = view
            view.settings.apply {
                javaScriptEnabled = false
                allowFileAccess = false
                allowContentAccess = false
                blockNetworkImage = true
                cacheMode = WebSettings.LOAD_NO_CACHE
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
            view.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                    if (!request.isForMainFrame) return true
                    val target = request.url.toString()
                    if (target == latest) return false
                    finish(v, Update.fromUrl(target))
                    return true
                }
                override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse? {
                    if (request.isForMainFrame && request.url.toString() == latest) return null
                    return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                }
                override fun onPageStarted(v: WebView, url: String, icon: android.graphics.Bitmap?) {
                    if (url != latest) finish(v, Update.fromUrl(url))
                }
                override fun onPageFinished(v: WebView, url: String) = finish(v, Update.fromUrl(url))
                override fun onReceivedError(v: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (request.isForMainFrame) finish(v, null)
                }
                override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                    finish(v, null)
                    return true
                }
            }
            main.postDelayed({ finish(view, null) }, 14000)
            view.loadUrl(latest)
        }.onFailure { release(null) }
    }

    private fun finish(view: WebView, update: Update?) {
        main.post { if (browser === view) release(update) }
    }

    private fun release(update: Update?) {
        main.removeCallbacksAndMessages(null)
        val current = browser
        browser = null
        current?.destroy()
        app.repo.checked(update)
    }

    fun close() { if (browser != null) release(null) }
}
