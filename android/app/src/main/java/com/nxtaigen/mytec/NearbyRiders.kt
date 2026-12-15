package com.nxtaigen.mytec

import java.security.SecureRandom

// A timestamp is evidence of a matching Bluetooth frame, not of a GPS fix.
// A foreground packet must not erase the last screen-off receipt.
internal data class RadioReceipt(val received: Long? = null, val screenOff: Long? = null) {
    fun record(match: RadioReading?, at: Long, off: Boolean): RadioReceipt =
        if (match == null) this
        else
            RadioReceipt(
                maxOf(received ?: at, at),
                if (off) maxOf(screenOff ?: at, at) else screenOff,
            )

    fun recent(at: Long) =
        RadioReceipt(
            received?.takeIf { at - it in 0..300L },
            screenOff?.takeIf { at - it in 0..300L },
        )
}

// Approximate number of nearby volunteers. Only read an app-specific BLE
// payload. Never ask for a Bluetooth name, MAC address or a list of devices.
// The short-lived random value is deliberately not the HTTPS member ID.
internal class NearbyRiders {
    private val random = SecureRandom()
    private val heard = mutableMapOf<Int, Long>()
    private var epoch = -1L
    private var mine = -1

    fun own(at: Long): Int {
        val window = at / 30
        if (window != epoch) {
            epoch = window
            mine = prefix(window) + random.nextInt(1 shl 20)
        }
        return mine
    }

    private fun prefix(window: Long) = (window.toInt() and 15) shl 20

    private fun clean(at: Long) {
        val iterator = heard.entries.iterator()
        while (iterator.hasNext()) {
            val item = iterator.next()
            if (at - item.value !in 0L..16L) iterator.remove()
        }
    }

    fun accept(packet: ByteArray, strength: Int, at: Long): Boolean {
        if (strength !in -82..-1) return false
        return record(packet, at)
    }

    // GATT writes have no RSSI. Count them only after a successful trip match.
    fun record(packet: ByteArray, at: Long): Boolean {
        if (packet.size != RideTag.SIZE) return false
        val id = packet.nonce()
        if (id == own(at) || (id shr 20) != ((at / 30).toInt() and 15)) return false
        clean(at)
        if (heard.size >= 96 && id !in heard) return false
        heard[id] = at
        return true
    }

    fun count(at: Long): Int {
        clean(at)
        val current = heard.keys.count { it shr 20 == ((at / 30).toInt() and 15) }
        // During rotation, avoid counting one phone twice.
        return maxOf(current, heard.size - current)
    }

    fun clear() {
        heard.clear()
    }
}

internal fun ByteArray.nonce(): Int = (0..2).fold(0) { n, i -> n * 256 + (this[i].toInt() and 255) }
