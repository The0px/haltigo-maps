package com.nxtaigen.mytec

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.*
import android.speech.tts.TextToSpeech
import android.widget.Toast
import androidx.core.content.ContextCompat

// The activity and service run in the same process. Never put coordinates, cookies or addresses in intents.
object TripSession {
    internal var waiting: Plan? = null
    internal var boarding = false
    internal var active: NavigationService? = null
    val plan get() = active?.plan ?: waiting
    val frame get() = active?.frame
    private val observers = mutableSetOf<() -> Unit>()
    fun observe(listener: () -> Unit) { observers.add(listener) }
    fun remove(listener: () -> Unit) { observers.remove(listener) }
    internal fun emit() { observers.toList().forEach { it() } }

    fun start(context: Context, plan: Plan, aboard: Boolean = false) {
        check(context.canLocate() && active == null && waiting == null && plan.canStart(now()))
        waiting = plan
        boarding = aboard
        try {
            ContextCompat.startForegroundService(context,
                Intent(context, NavigationService::class.java).setAction(NavigationService.START))
        } catch (e: Exception) {
            waiting = null
            throw e
        }
        emit()
    }
}

class NavigationService : Service() {
    companion object {
        const val START = "mytec.START"
        const val STOP = "mytec.STOP"
        const val CONFIRM = "mytec.CONFIRM"
    }

    private val handler = Handler(Looper.getMainLooper())
    private val session = SystemClock.elapsedRealtimeNanos()
    private lateinit var navigation: Navigation
    private lateinit var notifications: TripNotifications
    private lateinit var sensors: PhoneSensors
    private var voice: TextToSpeech? = null
    private var ready = false
    private var closed = false
    private var spoken = 0
    private var pendingSpeech: String? = null
    private val refresh: () -> Unit = { update() }
    var frame: Frame? = null
        private set
    val plan get() = navigation.plan
    val fix get() = if (::sensors.isInitialized) sensors.fix else null

    private val timer = object : Runnable {
        override fun run() {
            if (closed) return
            sensors.check()
            repo.refresh()
            update()
            if (!closed) handler.postDelayed(this, 2500L)
        }
    }

    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == START && !::navigation.isInitialized) {
            val plan = TripSession.waiting
            TripSession.waiting = null
            if (plan == null || !canLocate() || !plan.canStart(now())) {
                finishJourney()
                return START_NOT_STICKY
            }
            navigation = Navigation(plan, now())
            if (TripSession.boarding) plan.rides.firstOrNull()?.let { navigation.correct(it.from, now()) }
            TripSession.boarding = false
            notifications = TripNotifications(this, session)
            val first = navigation.tick(now(), live = repo.live)
            frame = first
            try {
                val notification = notifications.ongoing(first)
                if (Build.VERSION.SDK_INT >= 29) startForeground(TRACKING_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
                else startForeground(TRACKING_ID, notification)
            } catch (_: RuntimeException) {
                Toast.makeText(this, tr("Ouvre Haltigo Maps et autorise la localisation pour démarrer."), Toast.LENGTH_LONG).show()
                finishJourney()
                return START_NOT_STICKY
            }
            TripSession.active = this
            sensors = PhoneSensors(this, refresh)
            sensors.start()
            repo.observe(refresh)
            prepareVoice()
            handler.post(timer)
            TripSession.emit()
        } else if (!::navigation.isInitialized) {
            stopSelf(startId)
        } else if (intent?.getLongExtra("session", -1L) == session) {
            if (intent.action == STOP) finishJourney()
            if (intent.action == CONFIRM && intent.getStringExtra("stage") == frame?.stage?.name) confirm()
        }
        return START_NOT_STICKY
    }

    fun diagnostics(): String {
        if (!::sensors.isInitialized) return tr("Démarrage…")
        val at = now()
        val fix = sensors.fix
        val gps = if (fix?.usable(at) == true) tr("Position ± {0} m", fix.accuracy.toInt()) else tr("Position en attente")
        val activity = when {
            !canDetect() -> tr("activité non autorisée")
            sensors.movement.stepping(at) -> tr("marche détectée")
            sensors.movement.inVehicle(at) -> tr("véhicule détecté")
            sensors.activityReady -> tr("activité en écoute")
            else -> tr("activité indisponible")
        }
        return listOfNotNull(gps, activity, if (sensors.accelerometer) tr("accéléromètre") else null,
            if (sensors.steps) tr("pas") else null).joinToString(" · ")
    }

    private fun update() {
        if (closed || !::sensors.isInitialized) return
        val at = now()
        if (!canLocate() || navigation.expired(at)) {
            finishJourney()
            return
        }
        val value = navigation.tick(at, sensors.fix, sensors.movement, repo.live)
        val old = frame
        frame = value
        notifications.update(value)
        for (notice in navigation.takeNotices()) {
            if (notice.important || (prefs.getBoolean("stops", true) && value.stage != Stage.WALK))
                notifications.announce(notice)
            if (notice.important || value.stage == Stage.WALK || prefs.getBoolean("stops", true))
                speak(notice.title + ". " + notice.text)
        }
        if (old != value || value.stage == Stage.WAIT || sensors.fix != null) TripSession.emit()
    }

    private fun prepareVoice() {
        if (!prefs.getBoolean("voice", false) || voice != null) return
        val selected = AppLanguages.phrases.language
        voice = TextToSpeech(applicationContext) { status ->
            handler.post {
                if (closed || selected != AppLanguages.phrases.language || status != TextToSpeech.SUCCESS) return@post
                val engine = voice ?: return@post
                val local = engine.voices.orEmpty().filter {
                    it.locale.language == selected && !it.isNetworkConnectionRequired &&
                        TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty()
                }.maxByOrNull { it.quality + if (it.locale.country == "BE") 1000 else 0 }
                ready = local != null && engine.setVoice(local) == TextToSpeech.SUCCESS
                if (!ready) Toast.makeText(this, tr("Installe une voix française hors connexion dans Android."), Toast.LENGTH_LONG).show()
                pendingSpeech?.let { if (ready) speak(it) }
                pendingSpeech = null
            }
        }
    }

    private fun speak(text: String) {
        if (!prefs.getBoolean("voice", false)) return
        if (!ready) pendingSpeech = text
        else voice?.speak(text, TextToSpeech.QUEUE_ADD, null, "journey-${spoken++}")
    }

    fun onLanguageChanged() {
        if (closed || !::notifications.isInitialized) return
        notifications.refreshChannels()
        voice?.stop()
        voice?.shutdown()
        voice = null
        pendingSpeech = null
        ready = false
        prepareVoice()
        update()
    }

    fun onPreferencesChanged() {
        if (prefs.getBoolean("voice", false)) prepareVoice() else {
            voice?.stop()
            pendingSpeech = null
        }
        sensors.setMotion(prefs.getBoolean("sensors", true))
        update()
    }

    fun confirm() { navigation.confirm(now()); update() }
    fun correct(index: Int) { navigation.correct(index, now()); update() }
    fun changeDeparture(replacement: Ride): Boolean {
        if (!navigation.changeDeparture(replacement, now(), repo.live)) return false
        update()
        return true
    }
    fun undo() { navigation.undoBoarding(now()); update() }

    fun finishJourney() {
        close()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun close() {
        if (closed) return
        closed = true
        handler.removeCallbacksAndMessages(null)
        repo.remove(refresh)
        if (::sensors.isInitialized) sensors.close()
        if (::notifications.isInitialized) notifications.clear()
        voice?.stop()
        voice?.shutdown()
        voice = null
        if (TripSession.active === this) TripSession.active = null
        TripSession.emit()
    }

    override fun onDestroy() {
        close()
        super.onDestroy()
    }
}
