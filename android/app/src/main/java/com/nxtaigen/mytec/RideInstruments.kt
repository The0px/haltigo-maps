package com.nxtaigen.mytec

import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import kotlin.math.*

// Screen-only input. The attention and step detectors in the guidance
// service keep their own lower-cost lifecycle when the screen is locked.
internal class RideInstruments(private val manager: SensorManager) : SensorEventListener {
    private val orientation by lazy { manager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) }
    private val linear by lazy { manager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION) }
    private val matrix = FloatArray(9)
    private val previous = FloatArray(9)
    private val filter = RideAcceleration()
    private var at = 0.0
    private var turn = Double.POSITIVE_INFINITY
    private var enabled = false

    fun listen(wanted: Boolean) {
        if (wanted == enabled) return
        if (wanted) {
            val rotation = orientation ?: return
            val motion = linear ?: return
            enabled =
                manager.registerListener(this, rotation, 50_000) &&
                    manager.registerListener(this, motion, 50_000)
            if (enabled) return
        }
        enabled = false
        manager.unregisterListener(this)
        filter.reset()
        at = 0.0
        turn = Double.POSITIVE_INFINITY
    }

    fun reading(stepping: Boolean): RideAcceleration? {
        if (stepping) filter.reset()
        return if (!enabled || stepping) null else filter
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (
            !enabled ||
                event.values.size < 3 ||
                SystemClock.elapsedRealtimeNanos() - event.timestamp !in 0L..250_000_000L
        )
            return
        val time = event.timestamp / 1e9
        val v = event.values
        when (event.sensor.type) {
            Sensor.TYPE_ROTATION_VECTOR -> {
                if (
                    event.accuracy < SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM ||
                        (v.size >= 5 && v[4] !in 0f..0.55f)
                ) {
                    at = 0.0
                    filter.reset()
                    return
                }
                val dt = time - at
                if (dt <= 0) return
                SensorManager.getRotationMatrixFromVector(matrix, v)
                // Relative angular speed, independent of screen rotation.
                var sum = 0.0
                for (i in matrix.indices) {
                    val d = matrix[i] - previous[i]
                    sum += d * d
                    previous[i] = matrix[i]
                }
                turn = if (dt > 0.25) Double.POSITIVE_INFINITY else sqrt(sum / 2) / dt
                at = time
            }
            Sensor.TYPE_LINEAR_ACCELERATION -> {
                if (time - at !in -0.05..0.14) return
                // Android's world frame is east, north, up. Do not remap for landscape.
                fun row(i: Int) =
                    (matrix[i] * v[0] + matrix[i + 1] * v[1] + matrix[i + 2] * v[2]).toDouble()
                filter.sample(time, row(0), row(3), row(6), turn)
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
