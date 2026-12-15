package com.nxtaigen.mytec

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.bluetooth.le.*
import android.content.Context
import android.content.pm.PackageManager
import android.os.*
import java.util.concurrent.Executors

internal fun Context.hasRideRadio() =
    packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)

internal fun Context.radioPermissions(): Array<String> = buildList {
    if (!allowed(Manifest.permission.ACCESS_FINE_LOCATION)) {
        add(Manifest.permission.ACCESS_COARSE_LOCATION)
        add(Manifest.permission.ACCESS_FINE_LOCATION)
    }
    if (Build.VERSION.SDK_INT >= 31) {
        if (!allowed(Manifest.permission.BLUETOOTH_CONNECT))
            add(Manifest.permission.BLUETOOTH_CONNECT)
        if (!allowed(Manifest.permission.BLUETOOTH_SCAN)) add(Manifest.permission.BLUETOOTH_SCAN)
        if (!allowed(Manifest.permission.BLUETOOTH_ADVERTISE))
            add(Manifest.permission.BLUETOOTH_ADVERTISE)
    }
}
    .toTypedArray()

// Only the foreground ride service can construct this. Do not query
// bonded devices or start a general discovery scan. CONNECT is only for GATT.
internal class RideBluetooth(
    private val context: Context,
    private val receive: (RideSignal) -> Unit,
) {
    private val serviceId = ParcelUuid(RideService.id)
    private var gatt: RideGatt? = null
    private var nextGatt = 0L
    private var legacyOnly = false
    private val handler = Handler(Looper.getMainLooper())
    private val decoder = Executors.newSingleThreadExecutor()
    private val nearby = NearbyRiders()
    private val recent = mutableMapOf<String, Long>()
    private var scanner: BluetoothLeScanner? = null
    private var sender: BluetoothLeAdvertiser? = null
    private var advertising: AdvertiseCallback? = null
    private var nextScan = 0L
    private var nextSend = 0L
    private var nextPacket = 0L
    private var packet: ByteArray? = null
    private var failures = 0
    private var busy = false
    private var expected = -1
    private var closed = false
    private var signing: RideTag? = null
    private var reading: RideTag? = null
    var receipt = RadioReceipt()
        private set

    val enabled
        get() = !closed && (scanner != null || gatt?.ready == true)

    fun count(at: Long) = nearby.count(at)

    fun setKey(key: ByteArray) {
        if (closed) return
        stopPacket()
        gatt?.close()
        gatt = null
        nextGatt = 0
        nextSend = 0
        nextPacket = 0
        packet = null
        receipt = RadioReceipt()
        signing = RideTag(key)
        reading = RideTag(key)
        recent.clear()
    }

    private val sink =
        object : ScanCallback() {
            override fun onScanFailed(errorCode: Int) {
                scanner = null
                nextScan = SystemClock.elapsedRealtime() + 35000
            }

            override fun onScanResult(callbackType: Int, result: ScanResult) {
                if (
                    !enabled ||
                        expected < 0 ||
                        SystemClock.elapsedRealtimeNanos() - result.timestampNanos !in
                            0L..8000000000L
                )
                    return
                val bytes = result.scanRecord?.getServiceData(serviceId) ?: return
                decode(bytes, result.rssi)
            }
        }

    private fun decode(bytes: ByteArray, strength: Int?) {
        if (closed || expected < 0 || bytes.size != RideTag.SIZE) return
        val at = now()
        if (strength != null && !nearby.accept(bytes, strength, at)) return
        if (bytes.nonce() == nearby.own(at) || busy) return
        val matcher = reading ?: return
        val id = bytes.hex()
        recent.entries.removeAll { at - it.value > 16 }
        if (id in recent || recent.size >= 96) return
        recent[id] = at
        val off = context.getSystemService(PowerManager::class.java)?.isInteractive == false
        val around = expected
        busy = true
        decoder.execute {
            val match = runCatching { matcher.match(bytes, around, at) }.getOrNull()
            handler.post {
                busy = false
                if (
                    enabled &&
                        reading === matcher &&
                        match != null &&
                        now() - at in 0L..16L &&
                        nearby.record(bytes, at)
                ) {
                    receipt = receipt.record(match, at, off)
                    match.sample?.let(receive)
                }
            }
        }
    }

    // The version-aware check covers both pre-S location access and the
    // Android 12+ Nearby devices group. Handle revocation between Binder calls.
    @SuppressLint("MissingPermission")
    fun tick(at: Long, step: Int, signal: RideSignal?) {
        if (closed) return
        if (context.radioPermissions().isNotEmpty()) {
            close()
            return
        }
        receipt = receipt.recent(at)
        expected = step
        val time = SystemClock.elapsedRealtime()
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter ?: return
        if (!runCatching { adapter.isEnabled }.getOrDefault(false)) {
            if (scanner != null || sender != null || gatt != null) releaseRadio()
            return
        }
        if (scanner == null && time >= nextScan) {
            nextScan = time + 20000
            try {
                sender = adapter.bluetoothLeAdvertiser
                val device = adapter.bluetoothLeScanner ?: return
                val filter = ScanFilter.Builder().setServiceData(serviceId, byteArrayOf()).build()
                val settings =
                    ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_BALANCED).build()
                device.startScan(listOf(filter), settings, sink)
                scanner = device
            } catch (_: RuntimeException) {
                return
            }
        }
        val broadcast = sender ?: return
        val signer = signing ?: return
        if (!legacyOnly && gatt?.ready != true && time >= nextGatt) {
            gatt?.close()
            nextGatt = time + 30_000L
            gatt =
                RideGatt(context, onReady = { nextSend = 0L }) { bytes -> decode(bytes, null) }
                    .takeIf { it.start() }
            nextPacket = 0L
        }
        // Keep connected phones up to date even if new advertisements are
        // temporarily unavailable. Never let a retry reuse an expired nonce.
        if (time >= nextPacket || packet?.nonce() != nearby.own(at)) {
            val current = signer.packet(signal, at, nearby.own(at))
            nextPacket = time + 4900L
            packet = current
            gatt?.publish(current)
        }
        if (time < nextSend) return
        val data = packet ?: return
        nextSend = nextPacket
        stopPacket()
        val connectable = gatt?.ready == true && !legacyOnly
        // The primary packet carries the UUID iOS filters on, including when
        // locked. The 31-byte scan response keeps older Android clients working.
        val payload =
            AdvertiseData.Builder()
                .setIncludeDeviceName(false)
                .setIncludeTxPowerLevel(false)
                .addServiceData(serviceId, data)
                .build()
        val discovery = AdvertiseData.Builder().addServiceUuid(serviceId).build()
        val settings =
            AdvertiseSettings.Builder()
                .setConnectable(connectable)
                .setTimeout(11000)
                .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_BALANCED)
                .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_LOW)
                .build()
        val callback =
            object : AdvertiseCallback() {
                override fun onStartFailure(errorCode: Int) {
                    if (advertising === this) {
                        advertising = null
                        if (connectable) {
                            val unsupported =
                                errorCode == ADVERTISE_FAILED_DATA_TOO_LARGE ||
                                    errorCode == ADVERTISE_FAILED_FEATURE_UNSUPPORTED
                            advertisementFailed(unsupported)
                        } else nextSend = SystemClock.elapsedRealtime() + 20_000L
                    }
                }

                override fun onStartSuccess(settingsInEffect: AdvertiseSettings) {
                    if (advertising !== this || closed)
                        runCatching { broadcast.stopAdvertising(this) }
                    else failures = 0
                }
            }
        advertising = callback
        try {
            if (connectable) broadcast.startAdvertising(settings, discovery, payload, callback)
            else broadcast.startAdvertising(settings, payload, callback)
        } catch (_: RuntimeException) {
            advertising = null
            if (connectable) advertisementFailed(false)
        }
    }

    private fun advertisementFailed(unsupported: Boolean) {
        failures++
        if (!unsupported && failures < 3) {
            nextSend = SystemClock.elapsedRealtime() + 5_000L
            return
        }
        legacyOnly = true
        gatt?.close()
        gatt = null
        nextSend = 0L
    }

    @SuppressLint("MissingPermission")
    private fun stopPacket() {
        val callback = advertising ?: return
        advertising = null
        runCatching { sender?.stopAdvertising(callback) }
    }

    @SuppressLint("MissingPermission")
    private fun releaseRadio() {
        stopPacket()
        gatt?.close()
        gatt = null
        runCatching { scanner?.stopScan(sink) }
        scanner = null
        sender = null
        packet = null
        nextGatt = 0L
        nextPacket = 0L
        nextSend = 0L
        nextScan = 0L
        legacyOnly = false
        failures = 0
        receipt = RadioReceipt()
        nearby.clear()
        recent.clear()
    }

    fun close() {
        if (closed) return
        closed = true
        releaseRadio()
        reading = null
        signing = null
        decoder.shutdownNow()
    }
}
