package com.nxtaigen.mytec

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.graphics.drawable.IconCompat

const val TRACKING_ID = 101
private const val STOP_ID = 102
private const val ARRIVAL_ID = 103
private const val TRACKING = "journey"
private const val STOPS = "stops"
private const val ARRIVAL = "arrival"

fun Context.promotionStatus(): String {
    val manager = getSystemService(NotificationManager::class.java)
    if (!canNotify() || !manager.areNotificationsEnabled()) return tr("Les notifications sont désactivées.")
    if (manager.getNotificationChannel(TRACKING)?.importance == NotificationManager.IMPORTANCE_NONE)
        return tr("Le canal de suivi est désactivé.")
    if (Build.VERSION.SDK_INT < 36) return tr("Notification de trajet classique · Android 16 requis pour les mises à jour en direct.")
    return runCatching {
        if (!manager.canPostPromotedNotifications()) return tr("Mise en avant non autorisée. Ouvre les paramètres de notification.")
        val active = manager.activeNotifications.firstOrNull { it.id == TRACKING_ID }
        when {
            active == null -> tr("Mise en avant autorisée. Vérification pendant le trajet.")
            active.notification.flags and Notification.FLAG_PROMOTED_ONGOING != 0 ->
                tr("Android a mis en avant la notification de ce trajet.")
            else -> tr("Android affiche actuellement la notification classique.")
        }
    }.getOrDefault(tr("Mise en avant gérée par ton téléphone."))
}

fun Context.notificationSettings(): Intent {
    if (Build.VERSION.SDK_INT >= 36 && canNotify() && getSystemService(NotificationManager::class.java).areNotificationsEnabled()) {
        val promotion = Intent(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
        if (promotion.resolveActivity(packageManager) != null) return promotion
    }
    return Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
}

class TripNotifications(private val context: Context, private val session: Long) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    private val open = PendingIntent.getActivity(context, 1, Intent(context, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP), flags)
    private val green = Color.rgb(0, 105, 87)
    private var last: List<Any?>? = null

    init { refreshChannels() }

    fun refreshChannels() {
        val travel = NotificationChannel(TRACKING, tr("Suivi du trajet"), NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = tr("Progression et prochain arrêt pendant le guidage")
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
        }
        val every = NotificationChannel(STOPS, tr("Passage à chaque arrêt"), NotificationManager.IMPORTANCE_DEFAULT)
        val arrive = NotificationChannel(ARRIVAL, tr("Descente et correspondance"), NotificationManager.IMPORTANCE_HIGH)
        manager.createNotificationChannels(listOf(travel, every, arrive))
    }

    private fun command(action: String, request: Int, stage: Stage) = PendingIntent.getService(context, request,
        Intent(context, NavigationService::class.java).setAction(action)
            .putExtra("session", session).putExtra("stage", stage.name), flags)

    fun ongoing(frame: Frame): Notification {
        val isWalk = frame.stage == Stage.WALK
        val icon = if (isWalk) R.drawable.ic_walk else R.drawable.ic_tram
        val builder = NotificationCompat.Builder(context, TRACKING)
            .setSmallIcon(icon).setColor(green).setContentIntent(open)
            .setCategory(Notification.CATEGORY_NAVIGATION)
            .setVisibility(if (isWalk) NotificationCompat.VISIBILITY_PRIVATE else NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentTitle(frame.title).setContentText(frame.liveText)
            .setRequestPromotedOngoing(frame.stage != Stage.DONE)
        val summary = frame.short?.takeIf { it.length <= 7 }
        if (summary != null) builder.setShortCriticalText(summary)
        if (frame.stage == Stage.WALK || frame.stage == Stage.RIDE || frame.stage == Stage.ALIGHT) {
            if (Build.VERSION.SDK_INT >= 36) {
                val style = NotificationCompat.ProgressStyle()
                    .addProgressSegment(NotificationCompat.ProgressStyle.Segment(1000).setColor(green))
                    .setProgressPoints(frame.markers.map {
                        NotificationCompat.ProgressStyle.Point(it).setColor(Color.rgb(255, 202, 39))
                    }).setProgress(frame.progress)
                    .setProgressTrackerIcon(IconCompat.createWithResource(context, icon))
                builder.setStyle(style)
            } else builder.setProgress(1000, frame.progress, false)
        }
        if (frame.action != null) builder.addAction(R.drawable.ic_check, frame.action,
            command(NavigationService.CONFIRM, 50 + frame.stage.ordinal, frame.stage))
        builder.addAction(R.drawable.ic_stop, tr("Arrêter"), command(NavigationService.STOP, 40, frame.stage))
        return builder.build()
    }

    @SuppressLint("MissingPermission")
    fun update(frame: Frame) {
        if (!context.canNotify()) return
        val signature = listOf(frame.stage, frame.title, frame.liveText, frame.action, frame.progress / 5,
            frame.short, frame.ride?.key)
        if (signature == last) return
        last = signature
        runCatching { manager.notify(TRACKING_ID, ongoing(frame)) }
    }

    @SuppressLint("MissingPermission")
    fun announce(notice: Notice) {
        if (!context.canNotify()) return
        val important = notice.important
        val notification = NotificationCompat.Builder(context, if (important) ARRIVAL else STOPS)
            .setSmallIcon(R.drawable.ic_tram).setColor(green)
            .setContentTitle(notice.title).setContentText(notice.text)
            .setContentIntent(open).setAutoCancel(true).setTimeoutAfter(if (important) 90000 else 40000)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_NAVIGATION).build()
        runCatching { manager.notify(if (important) ARRIVAL_ID else STOP_ID, notification) }
    }

    fun clear() {
        manager.cancel(STOP_ID)
        manager.cancel(ARRIVAL_ID)
    }
}
