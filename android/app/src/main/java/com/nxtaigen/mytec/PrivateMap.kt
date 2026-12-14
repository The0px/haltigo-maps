package com.nxtaigen.mytec

import android.annotation.SuppressLint
import android.net.Uri
import androidx.core.net.toUri
import android.os.SystemClock
import android.view.View
import android.webkit.*
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

private fun Uri.secureHost(): String? {
    if (scheme != "https" || userInfo != null || (port != -1 && port != 443)) return null
    return host?.lowercase()
}

private fun Uri.mytec() = secureHost() == "mytec.nxtaigen.com"

class PrivateMap(private val activity: MainActivity, parent: FrameLayout) {
    private val wrapper = activity.column().apply { visibility = View.GONE }
    private val host: TextView
    private val bar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal)
    private var web: WebView? = null
    private var error: Box? = null
    private var paused = false
    private var lastMessage = -3000L
    private var failed = false
    private var connected = false

    init {
        parent.addView(wrapper, FrameLayout.LayoutParams(MATCH, MATCH))
        host = wrapper.text("", 14, green, true).apply { inset(16, 10); visibility = View.GONE }
        wrapper.put(bar, MATCH, activity.dp(3))
    }

    private fun allowed(uri: Uri): Boolean {
        return when (uri.secureHost()) {
            "mytec.nxtaigen.com", ACCESS_HOST -> true
            "github.com" -> !connected
            else -> false
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun create(): WebView {
        val view = WebView(activity)
        wrapper.put(view, MATCH, 0, 1f)
        web = view
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(true)
            setSupportMultipleWindows(false)
            setSupportZoom(false)
            builtInZoomControls = false
            mediaPlaybackRequiresUserGesture = true
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(view, "MyTECAndroid", setOf(ORIGIN)) { sender, message, origin, main, _ ->
                if (!main || !origin.mytec() || sender !== web || sender.visibility != View.VISIBLE ||
                    !wrapper.isShown || sender.url?.let { it.toUri().mytec() } != true ||
                    message.type != WebMessageCompat.TYPE_STRING) return@addWebMessageListener
                val raw = message.data ?: return@addWebMessageListener
                val at = SystemClock.elapsedRealtime()
                if (raw.length > Plan.MAX_MESSAGE || at - lastMessage < 1500) return@addWebMessageListener
                lastMessage = at
                val data = activity.repo.timetable
                val plan = data?.let { runCatching { Plan.fromWeb(raw, it) }.getOrNull() }
                if (plan != null) activity.preview(plan)
                else {
                    activity.repo.refresh(true)
                    activity.toast("Trajet indisponible. Actualisation des horaires en cours, réessaie dans un instant.")
                }
            }
        } else activity.toast("Actualise Android System WebView pour lancer un trajet depuis la carte.")

        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val accepted = allowed(request.url)
                if (!accepted && request.hasGesture()) activity.toast("Lien externe indisponible dans la carte privée.")
                return !accepted
            }
            override fun onPageStarted(v: WebView, url: String, favicon: android.graphics.Bitmap?) {
                val uri = url.toUri()
                if (!allowed(uri)) {
                    v.stopLoading()
                    showError()
                    return
                }
                failed = false
                if (uri.host == ACCESS_HOST) connected = false
                host.visibility = if (uri.mytec()) View.GONE else View.VISIBLE
                host.text = activity.getString(R.string.signin, uri.host)
                bar.visibility = View.VISIBLE
            }
            override fun onPageFinished(v: WebView, url: String) {
                bar.visibility = View.GONE
                val uri = url.toUri()
                if (!failed && uri.mytec() && uri.path == "/") {
                    connected = true
                    activity.repo.refresh(true)
                }
            }
            override fun onReceivedError(v: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame && v === web) showError()
            }
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (v === web) {
                    wrapper.removeView(v)
                    web = null
                    v.destroy()
                    showError()
                }
                return true
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) { bar.progress = newProgress }
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (!origin.toUri().mytec() || !wrapper.isShown || view !== web) {
                    callback.invoke(origin, false, false)
                    return
                }
                activity.requestLocation {
                    callback.invoke(origin, it && wrapper.isShown && view === web && view.url?.let { u -> u.toUri().mytec() } == true, false)
                }
            }
        }
        return view
    }

    private fun showError() {
        failed = true
        bar.visibility = View.GONE
        host.visibility = View.GONE
        web?.visibility = View.GONE
        if (error != null) return
        val card = wrapper.card()
        error = card
        card.text("Carte indisponible", 22, ink, true)
        card.copy("Vérifie ta connexion. Les horaires enregistrés et le suivi natif restent utilisables.")
        card.cta("Réessayer") {
            wrapper.removeView(card)
            error = null
            runCatching {
                val v = web ?: create()
                v.visibility = View.VISIBLE
                v.loadUrl(ORIGIN + "/")
            }.onFailure { showError() }
        }
    }

    fun show() {
        wrapper.visibility = View.VISIBLE
        if (web == null && error == null)
            runCatching { create().loadUrl(ORIGIN + "/") }.onFailure { showError() }
        resume()
    }
    fun goBack(): Boolean {
        val v = web ?: return false
        if (!v.canGoBack() || failed || !connected) return false
        val entries = v.copyBackForwardList()
        val previous = entries.getItemAtIndex(entries.currentIndex - 1)?.url ?: return false
        if (!previous.toUri().mytec()) return false
        v.goBack()
        return true
    }
    fun hide() {
        wrapper.visibility = View.GONE
        pause()
    }
    fun resume() {
        if (!paused) return
        web?.resumeTimers()
        web?.onResume()
        paused = false
    }
    fun pause() {
        if (paused || web == null) return
        web?.onPause()
        web?.pauseTimers()
        paused = true
    }
    fun destroy() {
        val v = web ?: return
        if (paused) v.resumeTimers()
        wrapper.removeView(v)
        web = null
        v.destroy()
    }
}
