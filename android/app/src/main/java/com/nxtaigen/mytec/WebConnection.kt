package com.nxtaigen.mytec

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import android.webkit.WebView

// Default-network handoffs can deliver the old network's loss after the new
// one has connected. Only the current network can change the web session.
internal class WebAvailability<T : Any>(private val publish: (Boolean) -> Unit) {
    private var current: T? = null
    private var online: Boolean? = null
    private var closed = false

    fun available(network: T?) {
        current = network
        if (network == null) update(false)
    }

    fun capabilities(network: T, internet: Boolean, validated: Boolean) {
        if (network == current) update(internet && validated)
    }

    fun lost(network: T) {
        if (network == current) available(null)
    }

    fun close() {
        closed = true
        current = null
    }

    private fun update(value: Boolean) {
        if (closed || online == value) return
        online = value
        publish(value)
    }
}

// setNetworkAvailable drives navigator.onLine and the same online/offline
// events used by the browser. Seed it before the signed page starts loading.
internal class WebConnection(view: WebView) : ConnectivityManager.NetworkCallback() {
    private val manager = view.context.getSystemService(ConnectivityManager::class.java)
    private val state = WebAvailability<Network>(view::setNetworkAvailable)
    private var registered = false

    init {
        try {
            manager?.let {
                it.registerDefaultNetworkCallback(this, Handler(Looper.getMainLooper()))
                registered = true
                val initial = it.activeNetwork
                state.available(initial)
                if (initial != null) {
                    it.getNetworkCapabilities(initial)?.let { caps ->
                        onCapabilitiesChanged(initial, caps)
                    }
                }
            }
        } catch (_: RuntimeException) {
            // OEM permission restrictions and exhausted callback slots must
            // leave the normal WebView and the HTTP fallback usable.
            close()
        }
    }

    override fun onAvailable(network: Network) = state.available(network)

    override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
        state.capabilities(network,
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))
    }

    override fun onLost(network: Network) = state.lost(network)

    fun close() {
        state.close()
        if (registered) {
            registered = false
            runCatching { manager?.unregisterNetworkCallback(this) }
        }
    }
}
