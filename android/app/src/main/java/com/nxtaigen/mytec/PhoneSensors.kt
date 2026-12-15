package com.nxtaigen.mytec

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.*
import android.content.pm.PackageManager
import android.hardware.*
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.*
import com.google.android.gms.location.*
import kotlin.math.*

fun Context.allowed(name: String) = checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED
fun Context.canLocate() = allowed(Manifest.permission.ACCESS_FINE_LOCATION) || allowed(Manifest.permission.ACCESS_COARSE_LOCATION)
fun Context.canDetect() = Build.VERSION.SDK_INT < 29 || allowed(Manifest.permission.ACTIVITY_RECOGNITION)
fun Context.canNotify() = (Build.VERSION.SDK_INT < 33 || allowed(Manifest.permission.POST_NOTIFICATIONS)) &&
    getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled()
private const val ACTIVITY_ACTION = "com.nxtaigen.mytec.MOTION"

class ActivityReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTIVITY_ACTION || !context.canDetect()) return
        val result = ActivityRecognitionResult.extractResult(intent) ?: return
        val detected = result.mostProbableActivity
        if (detected.confidence < 65 || SystemClock.elapsedRealtime() - result.elapsedRealtimeMillis !in 0L..25000L) return
        val value = when (detected.type) {
            DetectedActivity.IN_VEHICLE -> Activity.VEHICLE
            DetectedActivity.ON_FOOT, DetectedActivity.WALKING, DetectedActivity.RUNNING -> Activity.WALKING
            DetectedActivity.STILL -> Activity.STILL
            else -> Activity.UNKNOWN
        }
        active?.invoke(value, result.time / 1000)
    }

    companion object { internal var active: ((Activity, Long) -> Unit)? = null }
}

@SuppressLint("MissingPermission") // Runtime checks guard start, provider fallback and activity requests.
class PhoneSensors(private val context: Context, private val navigation: Boolean = true, private val changed: () -> Unit) :
    SensorEventListener, LocationListener {
    private val system = context.getSystemService(LocationManager::class.java)
    private val sensors = context.getSystemService(SensorManager::class.java)
    private val fused by lazy { LocationServices.getFusedLocationProviderClient(context) }
    private val activity by lazy { ActivityRecognition.getClient(context) }
    private val filter = MotionFilter()
    private var active = false
    private var platform = false
    private var lastArrival = 0L
    private var pending: PendingIntent? = null
    var fix: Fix? = null
        private set
    var movement = Movement()
        private set
    var activityReady = false
        private set
    var accelerometer = false
        private set
    var steps = false
        private set

    private val callback = object : LocationCallback() {
        override fun onLocationResult(value: LocationResult) {
            value.lastLocation?.let { receive(it, true) }
        }
        override fun onLocationAvailability(value: LocationAvailability) {
            if (!value.isLocationAvailable && SystemClock.elapsedRealtime() - lastArrival > 12000) fallback()
        }
    }

    fun start() {
        if (active || !context.canLocate()) return
        active = true
        lastArrival = SystemClock.elapsedRealtime()
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, if (navigation) 1300L else 1000L)
            .setMinUpdateIntervalMillis(650L).setWaitForAccurateLocation(false)
            .setMaxUpdateAgeMillis(6000L).setMaxUpdateDelayMillis(0L).build()
        runCatching {
            fused.requestLocationUpdates(request, callback, Looper.getMainLooper())
                .addOnFailureListener { fallback() }
        }.onFailure { fallback() }
        if (navigation) setMotion(context.prefs.getBoolean("sensors", true))
    }

    private fun stopMotion() {
        ActivityReceiver.active = null
        sensors.unregisterListener(this)
        pending?.let { token ->
            runCatching { activity.removeActivityUpdates(token).addOnCompleteListener { token.cancel() } }
                .onFailure { token.cancel() }
        }
        pending = null
        accelerometer = false
        steps = false
        activityReady = false
        movement = Movement()
    }

    fun setMotion(enabled: Boolean) {
        if (!enabled) { stopMotion(); return }
        if (!active) return
        if (!accelerometer) sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let {
            accelerometer = sensors.registerListener(this, it, 50000, 1000000)
        }
        if (!context.canDetect() || pending != null) return
        sensors.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR)?.let {
            steps = sensors.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL)
        }
        ActivityReceiver.active = { value, at ->
            if (active) {
                movement = movement.copy(activity = value, detectedAt = at)
                changed()
            }
        }
        // Play services fills the result extras. Pin the mutable token to our private receiver and one action.
        val intent = Intent(context, ActivityReceiver::class.java).setAction(ACTIVITY_ACTION).setPackage(context.packageName)
        val mutable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        val token = PendingIntent.getBroadcast(context, 41, intent, mutable or PendingIntent.FLAG_UPDATE_CURRENT)
        pending = token
        runCatching {
            activity.requestActivityUpdates(5000, token).addOnSuccessListener {
                if (active && pending == token) activityReady = true else runCatching { activity.removeActivityUpdates(token) }
            }
        }
    }

    fun check() {
        if (active && SystemClock.elapsedRealtime() - lastArrival > 15000L) fallback()
    }

    private fun fallback() {
        if (platform || !active || !context.canLocate()) return
        val fine = context.allowed(Manifest.permission.ACCESS_FINE_LOCATION)
        for (provider in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)) {
            if (!fine && provider == LocationManager.GPS_PROVIDER) continue
            runCatching {
                if (system.allProviders.contains(provider)) {
                    system.requestLocationUpdates(provider, if (provider == LocationManager.GPS_PROVIDER) 1000L else 3200L, 0f, this, Looper.getMainLooper())
                    platform = true
                }
            }
        }
    }

    private fun receive(location: Location, fromFused: Boolean) {
        if (!active || !context.canLocate() || !location.hasAccuracy()) return
        val age = (SystemClock.elapsedRealtimeNanos() - location.elapsedRealtimeNanos) / 1000000L
        if (age !in 0L..18000L) return
        val sample = Fix(Point(location.longitude, location.latitude), location.accuracy.toDouble(),
            if (location.hasSpeed()) location.speed.toDouble() else null, now() - age / 1000,
            if (location.hasBearing() && location.hasBearingAccuracy() && location.bearingAccuracyDegrees in 0f..28f)
                location.bearing.toDouble().takeIf { it.isFinite() } else null,
            location.elapsedRealtimeNanos / 1_000_000L)
        val previous = fix
        if (previous != null && ((previous.measuredAtMs ?: 0L) >= (sample.measuredAtMs ?: 0L) || previous.time > sample.time ||
                (previous.time + 4 >= sample.time && sample.accuracy > previous.accuracy * 1.8))) return
        fix = sample
        if (sample.usable(now())) {
            lastArrival = SystemClock.elapsedRealtime()
            if (platform && fromFused && sample.accuracy <= 30) {
                runCatching { system.removeUpdates(this) }
                platform = false
            }
        }
        changed()
    }

    override fun onLocationChanged(location: Location) = receive(location, false)
    override fun onProviderEnabled(provider: String) = Unit
    override fun onProviderDisabled(provider: String) = Unit
    @Deprecated("Compatibility with Android 9")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit

    override fun onSensorChanged(event: SensorEvent) {
        if (!active) return
        val age = (SystemClock.elapsedRealtimeNanos() - event.timestamp) / 1000000000L
        if (age !in 0L..5L) return
        val at = now() - age
        when (event.sensor.type) {
            Sensor.TYPE_STEP_DETECTOR -> movement = movement.copy(lastStep = at)
            Sensor.TYPE_ACCELEROMETER -> {
                val v = event.values
                val magnitude = sqrt((v[0]*v[0] + v[1]*v[1] + v[2]*v[2]).toDouble())
                movement = filter.sample(event.timestamp / 1000000L, magnitude, movement, at)
            }
        }
    }
    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    fun close() {
        active = false
        if (navigation) stopMotion()
        runCatching { fused.removeLocationUpdates(callback) }
        runCatching { system.removeUpdates(this) }
        fix = null
    }
}
