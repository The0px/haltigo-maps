package com.nxtaigen.mytec

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.util.concurrent.Executors
import kotlin.math.abs
import org.json.JSONObject

// Lives for exactly one ride, in memory. Server requests continue without
// BLE, and a previously negotiated radio key works through a data outage.
internal class RideSharing(context: Context, val ride: Ride, radio: Boolean) {
    private val session = ShareSession(ride)
    private val handler = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val bluetooth =
        if (radio)
            RideBluetooth(context) { value ->
                if (value.fresh(now()) && value.at > (local?.at ?: 0L)) local = value
            }
        else null
    private var local: RideSignal? = null
    private var remote: RideSignal? = null
    private var key: ByteArray? = null
    private var onlineAt = -60000L
    private var pending = false
    private var sent = false
    private var due = 0L
    private var attempts = 0
    @Volatile private var closed = false

    val receipt
        get() = bluetooth?.receipt?.recent(now())

    fun state(at: Long): JSONObject =
        JSONObject()
            .put("connected", SystemClock.elapsedRealtime() - onlineAt < 16000)
            .put("radio", bluetooth?.enabled == true)
            .put("ready", key != null)
            .also { if (bluetooth?.enabled == true) it.put("nearby", bluetooth.count(at)) }

    private fun exchange(measured: RideSignal?) {
        val time = SystemClock.elapsedRealtime()
        if (pending || time < due || closed) return
        pending = true
        sent = true
        due = time + 4900
        val body = session.request(measured)
        io.execute {
            if (closed) return@execute
            val response = runCatching {
                val json =
                    JSONObject(readPublic("/api/ride-share", 512, body).toString(Charsets.UTF_8))
                val filter = json.getString("key").roomKey()
                val hint =
                    json.optJSONObject("hint")?.let {
                        RideSignal(it.getInt("step"), it.getLong("at"))
                    }
                filter to hint
            }
                .getOrNull()
            handler.post {
                if (closed) return@post
                pending = false
                if (response == null) {
                    attempts = (attempts + 1).coerceAtMost(3)
                    due = SystemClock.elapsedRealtime() + attempts * 5000L
                    return@post
                }
                attempts = 0
                onlineAt = SystemClock.elapsedRealtime()
                if (!response.first.contentEquals(key)) {
                    key?.fill(0)
                    key = response.first
                    bluetooth?.setKey(response.first)
                    local = null
                }
                remote = response.second?.takeIf { it.fresh(now()) }
            }
        }
    }

    fun tick(base: Frame, fix: Fix?, movement: Movement, timing: Timing, at: Long): Frame {
        if (closed || base.ride !== ride || !base.canShare) return base
        val own = RideSignal.own(base, fix, movement, at)
        exchange(own)
        val step = RideSignal.encode(ride, base.tracking!!.offset, at).step
        bluetooth?.tick(at, step, own)
        val signal = combine(local, remote, at)
        return base.assisted(signal, movement, timing, at)
    }

    fun close() {
        if (closed) return
        closed = true
        bluetooth?.close()
        local = null
        remote = null
        key?.fill(0)
        key = null
        // An in-flight POST precedes removal on this serial executor.
        // Never queue a retry or save an outbox if offline.
        if (sent)
            io.execute {
                runCatching { readPublic("/api/ride-share", 512, session.request(leave = true)) }
            }
        io.shutdown()
    }

    companion object {
        internal fun combine(radio: RideSignal?, server: RideSignal?, at: Long): RideSignal? {
            val a = radio?.takeIf { it.fresh(at) }
            val b = server?.takeIf { it.fresh(at) }
            if (a == null) return b
            if (b == null) return a
            if (abs(a.step - b.step) > 16 + 3 * abs(a.at - b.at)) return null
            return if (a.at >= b.at) a else b
        }
    }
}
