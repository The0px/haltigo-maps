package com.nxtaigen.mytec

import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.math.*
import org.json.JSONObject

// All three languages and riders boarding at different stops must agree on
// the run. Never include a device ID, user's stop choices or a raw coordinate.
internal fun ByteArray.hex() =
    joinToString("") { (it.toInt() and 255).toString(16).padStart(2, '0') }

internal fun String.roomKey(): ByteArray {
    require(matches(Regex("[a-f0-9]{64}")))
    return chunked(2).map { it.toInt(16).toByte() }.toByteArray()
}

internal class ShareSession(ride: Ride) {
    val room =
        MessageDigest.getInstance("SHA-256")
            .digest(
                listOf(
                        "haltigo.v1",
                        ride.trip.operator ?: "tec",
                        ride.date,
                        ride.stops.size,
                        ride.trip.id,
                    )
                    .joinToString("|")
                    .toByteArray(),
            )
            .hex()
    private val member = ByteArray(16).also { SecureRandom().nextBytes(it) }.hex()

    fun request(sample: RideSignal? = null, leave: Boolean = false): JSONObject {
        val body = JSONObject().put("room", room).put("member", member)
        if (leave) body.put("leave", true)
        else if (sample != null) body.put("step", sample.step).put("at", sample.at)
        return body
    }
}

// One unit encodes 1/64 of a public inter-stop interval. Quantize short
// intervals further, using approximately 50 m buckets or an entire stop.
internal data class RideSignal(val step: Int, val at: Long) {
    fun fresh(now: Long) = step in 0..(511 * 64) && now - at in -3L..18L

    fun offset(ride: Ride): Double? {
        if (step !in (ride.from * 64)..(ride.to * 64)) return null
        val i = step / 64
        val a = ride.stops[i].offset
        if (step % 64 == 0) return a
        return a + (ride.stops[i + 1].offset - a) * (step % 64) / 64.0
    }

    companion object {
        fun encode(ride: Ride, metres: Double, at: Long): RideSignal {
            val i = ride.stops.indexOfLast { it.offset <= metres }.coerceIn(ride.from, ride.to)
            val a = ride.stops[i].offset
            if (i >= ride.to) return RideSignal(i * 64, at)
            val length = max(1.0, ride.stops[i + 1].offset - a)
            val bins = (length / 50.0).toInt().coerceIn(1, 64)
            val bin = ((metres - a) / length * bins).roundToInt().coerceIn(0, bins)
            return RideSignal(i * 64 + (bin * 64.0 / bins).roundToInt(), at)
        }

        // Only a new, directly accepted measurement can leave the phone.
        // Clock, sensor, manual and other passengers' estimates never echo.
        fun own(frame: Frame, fix: Fix?, movement: Movement, now: Long): RideSignal? {
            val ride = frame.ride ?: return null
            val p = frame.tracking ?: return null
            if (!frame.canShare || movement.stepping(now) || p.offRoute || frame.warning != null)
                return null
            val measured =
                when (frame.source) {
                    Source.PHONE ->
                        fix != null &&
                            fix.accuracy in 0.1..30.0 &&
                            abs(fix.time - p.measuredAt) <= 2
                    Source.TEC -> true
                    else -> false
                }
            if (!measured || now - p.measuredAt !in 0L..12L) return null
            return encode(ride, p.offset, p.measuredAt)
        }
    }
}

internal val Frame.canShare: Boolean
    get() =
        stage == Stage.RIDE &&
            !away &&
            ride != null &&
            ride.stops.size in 2..512 &&
            tracking != null

// A one-way, trip-specific, rapidly rotating tag. No address, reusable
// sender identifier, line number or readable progress goes over the air.
// HMAC matching is bounded to nearby stops and runs off the main thread.
internal data class RadioReading(val radio: Int, val slot: Long, val sample: RideSignal?)

internal class RideTag(key: ByteArray) {
    private val mac =
        Mac.getInstance("HmacSHA256").apply {
            require(key.size == 32)
            init(SecretKeySpec(key, "HmacSHA256"))
        }
    private val data = ByteBuffer.allocate(16)

    private fun digest(step: Int, slot: Long, radio: Int): ByteArray {
        data.putLong(0, slot).putInt(8, step).putInt(12, radio)
        return mac.doFinal(data.array()).copyOf(SIZE - 3)
    }

    // A three-byte counting nonce rotates every 30 s. It is generated
    // locally and is never sent to the server or reused on another trip.
    fun packet(sample: RideSignal?, at: Long, radio: Int): ByteArray {
        val tag = digest(sample?.step ?: NO_FIX, (sample?.at ?: at) / 5, radio)
        return byteArrayOf((radio shr 16).toByte(), (radio shr 8).toByte(), radio.toByte()) + tag
    }

    fun match(packet: ByteArray, expected: Int, now: Long): RadioReading? {
        if (packet.size != SIZE || expected !in 0..511 * 64) return null
        val radio = packet.nonce()
        val tag = packet.copyOfRange(3, SIZE)
        for (slot in (now + 3) / 5 downTo (now - 18) / 5) {
            if (now - slot * 5 > 18) continue
            if (MessageDigest.isEqual(tag, digest(NO_FIX, slot, radio)))
                return RadioReading(radio, slot, null)
            for (step in max(0, expected - 128)..min(511 * 64, expected + 128)) {
                if (MessageDigest.isEqual(tag, digest(step, slot, radio)))
                    return RadioReading(radio, slot, RideSignal(step, slot * 5))
            }
        }
        return null
    }

    companion object {
        const val SIZE = 13
        private const val NO_FIX = -1
    }
}

// Return a presentation frame only. Never feed an untrusted hint back into
// the tracker, boarding detection, stop events, alighting or voice cues.
internal fun Frame.assisted(
    signal: RideSignal?,
    movement: Movement,
    timing: Timing,
    now: Long,
): Frame {
    if (
        signal == null ||
            !signal.fresh(now) ||
            !canShare ||
            movement.stepping(now) ||
            source !in listOf(Source.CLOCK, Source.SENSOR) ||
            warning != null ||
            timing.disrupted
    )
        return this
    val p = tracking ?: return this
    val r = ride ?: return this
    if (p.offRoute || signal.at <= p.measuredAt || r !== timing.ride || signal.step >= r.to * 64)
        return this
    val position = signal.offset(r) ?: return this
    val rail = r.trip.operator == "sncb"
    val limit = if (rail) 1700.0 else 540.0
    if (
        abs(position - p.offset) > limit ||
            position < p.anchor - 40 ||
            position > p.anchor + 110 + (signal.at - p.measuredAt) * (if (rail) 75 else 31)
    )
        return this
    val served = timing.served()
    val previous = served.lastOrNull { it * 64 <= signal.step } ?: return this
    val next = served.firstOrNull { it > previous } ?: return this
    val near = previous.takeIf { it * 64 == signal.step }
    val station = r.stops[next].station.name
    val fraction = (position - r.first.offset) / max(1.0, r.last.offset - r.first.offset)
    return copy(
        source = Source.PEERS,
        progress = (fraction * 1000).roundToInt().coerceIn(0, 999),
        title =
            if (near != null) r.line + " · " + r.stops[near].station.name
            else tr("Prochain arrêt · {0}", station),
        detail =
            if (near != null) tr("Prochain arrêt · {0}", station) else tr("Estimation partagée"),
        index = previous,
        current = near,
        signTime = if (near != null) timing.depart(near) else timing.arrive(next),
        tunnel = r.pattern.tunnels.any { position in it },
        assistedStep = signal.step,
        assistedAt = signal.at,
    )
}
