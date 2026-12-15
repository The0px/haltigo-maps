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
        if (!allowed(Manifest.permission.BLUETOOTH_SCAN)) add(Manifest.permission.BLUETOOTH_SCAN)
        if (!allowed(Manifest.permission.BLUETOOTH_ADVERTISE))
            add(Manifest.permission.BLUETOOTH_ADVERTISE)
    }
}
    .toTypedArray()

// Only the foreground ride service can construct this. Do not query
// bonded devices, request CONNECT, or start a general discovery scan.
internal class RideBluetooth(
    private val context: Context,
    private val receive: (RideSignal) -> Unit,
) {
    private val serviceId = ParcelUuid.fromString("fa104d1e-1e85-4635-a543-3074d4938dd1")
    private val handler = Handler(Looper.getMainLooper())
    private val decoder = Executors.newSingleThreadExecutor()
    private val nearby = NearbyRiders()
    private val recent = mutableMapOf<String, Long>()
    private var scanner: BluetoothLeScanner? = null
    private var sender: BluetoothLeAdvertiser? = null
    private var advertising: AdvertiseCallback? = null
    private var nextScan = 0L
    private var nextSend = 0L
    private var busy = false
    private var expected = -1
    private var closed = false
    private var signing: RideTag? = null
    private var reading: RideTag? = null
    val enabled
        get() = !closed && scanner != null

    fun count(at: Long) = nearby.count(at)

    fun setKey(key: ByteArray) {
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
                val at = now()
                // Proximity and positioning are separate. A different trip
                // can count once nearby but cannot supply a valid progress tag.
                if (!nearby.accept(bytes, result.rssi, at) || busy) return
                val matcher = reading ?: return
                val id = bytes.hex()
                recent.entries.removeAll { at - it.value > 16 }
                if (id in recent || recent.size >= 96) return
                recent[id] = at
                val around = expected
                busy = true
                decoder.execute {
                    val match = runCatching { matcher.match(bytes, around, at) }.getOrNull()
                    handler.post {
                        busy = false
                        if (enabled && reading === matcher) match?.sample?.let(receive)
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
        expected = step
        val time = SystemClock.elapsedRealtime()
        if (scanner == null && time >= nextScan) {
            nextScan = time + 20000
            try {
                val adapter =
                    context.getSystemService(BluetoothManager::class.java)?.adapter ?: return
                val device = adapter.bluetoothLeScanner ?: return
                val filter = ScanFilter.Builder().setServiceData(serviceId, byteArrayOf()).build()
                val settings =
                    ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_BALANCED).build()
                device.startScan(listOf(filter), settings, sink)
                scanner = device
                sender = adapter.bluetoothLeAdvertiser
            } catch (_: RuntimeException) {
                return
            }
        }
        val broadcast = sender ?: return
        val signer = signing ?: return
        if (time < nextSend) return
        nextSend = time + 4900
        stopPacket()
        val packet = signer.packet(signal, at, nearby.own(at))
        // Legacy BLE allows 31 bytes. A non-connectable service data
        // record uses 2 bytes of structure, 16 of UUID and 13 of payload.
        val payload =
            AdvertiseData.Builder()
                .setIncludeDeviceName(false)
                .setIncludeTxPowerLevel(false)
                .addServiceData(serviceId, packet)
                .build()
        val settings =
            AdvertiseSettings.Builder()
                .setConnectable(false)
                .setTimeout(11000)
                .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_BALANCED)
                .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_LOW)
                .build()
        val callback =
            object : AdvertiseCallback() {
                override fun onStartFailure(errorCode: Int) {
                    if (advertising === this) {
                        advertising = null
                        nextSend = SystemClock.elapsedRealtime() + 20000
                    }
                }

                override fun onStartSuccess(settingsInEffect: AdvertiseSettings) {
                    if (advertising !== this || closed)
                        runCatching { broadcast.stopAdvertising(this) }
                }
            }
        advertising = callback
        try {
            broadcast.startAdvertising(settings, payload, callback)
        } catch (_: RuntimeException) {
            advertising = null
        }
    }

    @SuppressLint("MissingPermission")
    private fun stopPacket() {
        val callback = advertising ?: return
        advertising = null
        runCatching { sender?.stopAdvertising(callback) }
    }

    @SuppressLint("MissingPermission")
    fun close() {
        if (closed) return
        closed = true
        stopPacket()
        runCatching { scanner?.stopScan(sink) }
        scanner = null
        sender = null
        reading = null
        signing = null
        nearby.clear()
        recent.clear()
        decoder.shutdownNow()
    }
}
