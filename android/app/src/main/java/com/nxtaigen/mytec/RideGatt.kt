package com.nxtaigen.mytec

import android.annotation.SuppressLint
import android.bluetooth.*
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.util.UUID

internal object RideService {
    val id: UUID = UUID.fromString("fa104d1e-1e85-4635-a543-3074d4938dd1")
    val progress: UUID = UUID.fromString("fa104d1f-1e85-4635-a543-3074d4938dd1")
    val updates: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

    fun singleFrame(prepared: Boolean, offset: Int, bytes: ByteArray?) =
        !prepared && offset == 0 && bytes?.size == RideTag.SIZE
}

// iOS advertises service UUIDs, not arbitrary service data. Keep Android
// discoverable as a peripheral so locked iPhones can subscribe and reply.
// All GATT state lives on the ride service's main queue and dies with it.
@SuppressLint("MissingPermission")
internal class RideGatt(
    private val context: Context,
    private val onReady: () -> Unit,
    private val incoming: (ByteArray) -> Unit,
) : BluetoothGattServerCallback() {
    private val handler = Handler(Looper.getMainLooper())
    private var server: BluetoothGattServer? = null
    private val listeners = mutableSetOf<BluetoothDevice>()
    private val pending = ArrayDeque<BluetoothDevice>()
    private var sending: BluetoothDevice? = null
    private var sentAt = 0L
    private var outgoing: ByteArray? = null
    private var validUntil = 0L
    private val sample =
        BluetoothGattCharacteristic(
            RideService.progress,
            BluetoothGattCharacteristic.PROPERTY_READ or
                BluetoothGattCharacteristic.PROPERTY_WRITE or
                BluetoothGattCharacteristic.PROPERTY_NOTIFY,
            BluetoothGattCharacteristic.PERMISSION_READ or
                BluetoothGattCharacteristic.PERMISSION_WRITE,
        )
    var ready = false
        private set

    fun start(): Boolean {
        val service =
            BluetoothGattService(RideService.id, BluetoothGattService.SERVICE_TYPE_PRIMARY)
        sample.addDescriptor(
            BluetoothGattDescriptor(
                RideService.updates,
                BluetoothGattDescriptor.PERMISSION_READ or BluetoothGattDescriptor.PERMISSION_WRITE,
            ),
        )
        service.addCharacteristic(sample)
        return runCatching {
                val manager = context.getSystemService(BluetoothManager::class.java)
                val opened = manager.openGattServer(context, this) ?: return@runCatching false
                server = opened
                opened.addService(service)
            }
            .getOrDefault(false)
            .also { if (!it) close() }
    }

    private fun dispatch(block: (BluetoothGattServer) -> Unit) {
        handler.post {
            val current = server ?: return@post
            if (context.radioPermissions().isNotEmpty()) {
                close()
                return@post
            }
            try {
                block(current)
            } catch (_: RuntimeException) {
                close()
            }
        }
    }

    override fun onServiceAdded(status: Int, service: BluetoothGattService) = dispatch {
        if (status == BluetoothGatt.GATT_SUCCESS && service.uuid == RideService.id) {
            ready = true
            onReady()
        } else close()
    }

    private fun currentPacket(): ByteArray? = outgoing?.takeIf {
        SystemClock.elapsedRealtime() < validUntil
    }

    override fun onCharacteristicReadRequest(
        device: BluetoothDevice,
        requestId: Int,
        offset: Int,
        characteristic: BluetoothGattCharacteristic,
    ) = dispatch { gatt ->
        val value =
            currentPacket()?.takeIf { offset == 0 && characteristic.uuid == RideService.progress }
        val code = if (value != null) BluetoothGatt.GATT_SUCCESS else BluetoothGatt.GATT_FAILURE
        gatt.sendResponse(device, requestId, code, 0, value)
    }

    override fun onCharacteristicWriteRequest(
        device: BluetoothDevice,
        requestId: Int,
        characteristic: BluetoothGattCharacteristic,
        preparedWrite: Boolean,
        responseNeeded: Boolean,
        offset: Int,
        value: ByteArray,
    ) = dispatch { gatt ->
        val valid =
            characteristic.uuid == RideService.progress &&
                RideService.singleFrame(preparedWrite, offset, value) &&
                currentPacket() != null
        if (responseNeeded) {
            val code = if (valid) BluetoothGatt.GATT_SUCCESS else BluetoothGatt.GATT_FAILURE
            gatt.sendResponse(device, requestId, code, 0, null)
        }
        if (valid) incoming(value)
    }

    override fun onDescriptorReadRequest(
        device: BluetoothDevice,
        requestId: Int,
        offset: Int,
        descriptor: BluetoothGattDescriptor,
    ) = dispatch { gatt ->
        val valid = descriptor.uuid == RideService.updates && offset == 0
        val code = if (valid) BluetoothGatt.GATT_SUCCESS else BluetoothGatt.GATT_FAILURE
        val value =
            if (device in listeners) BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            else BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
        gatt.sendResponse(device, requestId, code, 0, if (valid) value else null)
    }

    override fun onDescriptorWriteRequest(
        device: BluetoothDevice,
        requestId: Int,
        descriptor: BluetoothGattDescriptor,
        preparedWrite: Boolean,
        responseNeeded: Boolean,
        offset: Int,
        value: ByteArray,
    ) = dispatch { gatt ->
        val enable = value.contentEquals(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
        val disable = value.contentEquals(BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE)
        val valid =
            descriptor.uuid == RideService.updates &&
                offset == 0 &&
                !preparedWrite &&
                (disable || (enable && (listeners.size < 8 || device in listeners)))
        if (valid) {
            if (enable) listeners.add(device) else listeners.remove(device)
        }
        if (responseNeeded) {
            val code = if (valid) BluetoothGatt.GATT_SUCCESS else BluetoothGatt.GATT_FAILURE
            gatt.sendResponse(device, requestId, code, 0, null)
        }
    }

    override fun onConnectionStateChange(device: BluetoothDevice, status: Int, newState: Int) =
        dispatch {
            if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                listeners.remove(device)
                pending.remove(device)
                if (sending == device) {
                    sending = null
                    sendNext()
                }
            }
        }

    fun publish(bytes: ByteArray) {
        if (server == null || bytes.size != RideTag.SIZE) return
        val now = SystemClock.elapsedRealtime()
        outgoing = bytes
        validUntil = now + 11_000L
        if (!ready) return
        pending.clear()
        pending.addAll(listeners)
        if (now - sentAt > 4_000L) sending = null
        sendNext()
    }

    // Android permits only one outstanding notification at a time.
    @Suppress("DEPRECATION")
    private fun sendNext() {
        val gatt = server ?: return
        val bytes = currentPacket() ?: return
        while (sending == null && pending.isNotEmpty()) {
            val device = pending.removeFirst()
            if (device !in listeners) continue
            val accepted = runCatching {
                if (android.os.Build.VERSION.SDK_INT >= 33)
                    gatt.notifyCharacteristicChanged(device, sample, false, bytes) ==
                        BluetoothStatusCodes.SUCCESS
                else {
                    sample.value = bytes
                    gatt.notifyCharacteristicChanged(device, sample, false)
                }
            }
                .getOrDefault(false)
            if (accepted) {
                sentAt = SystemClock.elapsedRealtime()
                sending = device
            }
        }
    }

    override fun onNotificationSent(device: BluetoothDevice, status: Int) = dispatch {
        if (sending == device) {
            sending = null
            sendNext()
        }
    }

    fun close() {
        ready = false
        val current = server
        server = null
        outgoing = null
        listeners.clear()
        pending.clear()
        sending = null
        handler.removeCallbacksAndMessages(null)
        runCatching { current?.clearServices() }
        runCatching { current?.close() }
    }
}
