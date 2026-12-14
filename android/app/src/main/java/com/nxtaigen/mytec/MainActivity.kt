package com.nxtaigen.mytec

import android.Manifest
import android.app.AlertDialog
import android.content.Intent
import android.location.LocationManager
import androidx.core.net.toUri
import androidx.core.content.edit
import android.os.*
import android.provider.Settings
import android.widget.*
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var screen: Frontend
    private val updates by lazy { (application as HaltigoApp).updates }
    private var grantCallback: ((Boolean) -> Unit)? = null
    private var pendingPlan: Plan? = null
    private var resolving: TransitRequest? = null
    private var readyPlan: Plan? = null
    private var pendingBoarding = false
    private var inFlight = false
    private var lastState = ""
    private val observer: () -> Unit = {
        if (!inFlight) {
            inFlight = true
            handler.postDelayed({ inFlight = false; publish() }, 120)
        }
    }

    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val callback = grantCallback
        val plan = pendingPlan
        grantCallback = null
        pendingPlan = null
        callback?.invoke(canLocate())
        if (plan != null) {
            if (canLocate()) {
                readyPlan = plan
                startWhenVisible()
            } else explainLocation()
        }
        TripSession.active?.onPreferencesChanged()
        publish(true)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent = Intent(this, MainActivity::class.java)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = FrameLayout(this).apply { setBackgroundColor(android.graphics.Color.WHITE) }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        screen = Frontend(this, root)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (!screen.closePlans() && !screen.send(JSONObject().put("type", "back"))) moveTaskToBack(true)
            }
        })
        runCatching { screen.open() }.onFailure { showRetry() }
    }

    fun showRetry() {
        if (isFinishing || isDestroyed) return
        AlertDialog.Builder(this).setIcon(R.drawable.app_icon).setTitle(tr("Carte indisponible"))
            .setMessage(tr("Rouvre la carte ou actualise Android System WebView. Le suivi en cours reste actif."))
            .setPositiveButton(tr("Réessayer")) { _, _ ->
                runCatching { screen.open() }.onFailure { showRetry() }
            }.setNegativeButton(tr("Fermer")) { _, _ -> finish() }.setCancelable(false).show()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(Intent(this, MainActivity::class.java))
        screen.closePlans()
        publish(true)
    }

    override fun onStart() {
        super.onStart()
        repo.observe(observer)
        TripSession.observe(observer)
        updates.observe(observer)
        updates.check(false)
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        AppLanguages.sync(this)
        publish(true)
    }

    override fun onPostResume() {
        super.onPostResume()
        AppLanguages.sync(this)
        screen.resume()
        handler.post {
            if (!isDestroyed) {
                startWhenVisible()
                publish(true)
            }
        }
    }

    override fun onPause() {
        screen.pause()
        super.onPause()
    }

    override fun onStop() {
        repo.remove(observer)
        updates.remove(observer)
        TripSession.remove(observer)
        handler.removeCallbacksAndMessages(null)
        inFlight = false
        super.onStop()
    }

    override fun onDestroy() {
        grantCallback = null
        screen.destroy()
        super.onDestroy()
    }

    fun publish(force: Boolean = false) {
        if (isDestroyed || isFinishing) return
        val active = TripSession.active
        val frame = active?.frame
        val measured = when (frame?.source) {
            Source.TEC -> frame.ride?.let { active.currentLive.vehicle(it, now())?.time }
            Source.PHONE -> active.fix?.time
            else -> null
        }
        val state = JSONObject().put("type", "state")
            .put("version", BuildConfig.VERSION_NAME)
            .put("language", AppLanguages.preference).put("systemLanguage", AppLanguages.system)
            .put("update", updates.state()).put("locate", canLocate())
            .put("motion", canDetect()).put("notify", canNotify()).put("promotion", promotionStatus())
            .put("tracking", TripSession.plan != null).put("starting", resolving != null)
            .put("trip", frame?.toWeb(active.fix, measured))
        if ((force || state.toString() != lastState) && screen.send(state)) lastState = state.toString()
    }

    fun handle(data: JSONObject, raw: String) {
        if (isDestroyed || isFinishing || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
        val service = TripSession.active
        when (data.optString("type")) {
            "language" -> {
                AppLanguages.choose(this, data.optString("setting"))
                publish(true)
            }
            "exit" -> moveTaskToBack(true)
            "plansSearch" -> screen.searchPlans(data)
            "plans" -> {
                val id = data.optString("station")
                if (repo.timetable?.stations?.containsKey(id) == true)
                    screen.openPlans(id, data.optString("line").takeIf { it.matches(Regex("M[1-9]")) })
            }
            "check" -> updates.check(true)
            "downloadUpdate" -> updates.download()
            "cancelUpdate" -> updates.cancel()
            "installUpdate" -> updates.install { request ->
                if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) open(request)
            }
            "allowUpdates" -> if (updates.needsPermission()) {
                open(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, "package:$packageName".toUri()))
            }
            "settings" -> appSettings()
            "notifications" -> open(notificationSettings())
            "permission" -> if (pendingPlan == null && grantCallback == null)
                requestWelcomePermission(data.optString("permission"))
            "request" -> if (pendingPlan == null && grantCallback == null) requestExtras()
            "wake" -> if (data.optBoolean("enabled")) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            "preferences" -> applyOptions(data)
            "stop" -> {
                resolving = null
                pendingPlan = null
                readyPlan = null
                TripSession.waiting = null
                service?.finishJourney()
                publish(true)
            }
            "confirm" -> if (data.optString("stage") == service?.frame?.stage?.name) service.confirm()
            "undo" -> service?.undo()
            "correct" -> if (data.optString("key") == service?.frame?.ride?.key)
                service.correct(data.optInt("index", -1))
            "transit.v1" -> {
                if (resolving != null || pendingPlan != null || readyPlan != null || TripSession.plan != null) return
                val request = runCatching { TransitRequest.fromWeb(data, now()) }.getOrNull() ?: return
                resolving = request
                publish(true)
                repo.resolveRun(request) { plan ->
                    if (resolving !== request) return@resolveRun
                    resolving = null
                    if (isDestroyed || isFinishing) return@resolveRun
                    publish(true)
                    if (!lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return@resolveRun
                    if (plan == null || TripSession.plan != null) {
                        toast(tr("Départ indisponible. Vérifie la connexion et les horaires."))
                    } else {
                        applyOptions(data)
                        begin(plan, data.optBoolean("aboard"))
                    }
                }
            }
            "journey.v1" -> {
                if (resolving != null) return
                val table = repo.timetable
                val plan = table?.let { runCatching { Plan.fromWeb(raw, it) }.getOrNull() }
                if (plan == null) {
                    repo.refresh()
                    toast(tr("Horaires en cours d’actualisation. Réessaie dans un instant."))
                    return
                }
                val aboard = data.optBoolean("aboard") && plan.rides.isNotEmpty()
                if (service != null) {
                    val ride = plan.rides.firstOrNull()
                    if (ride != null && service.frame?.ride?.let {
                            it.key == ride.key && it.from == ride.from && it.to == ride.to
                        } == true) {
                        if (aboard && service.frame?.stage in listOf(Stage.WALK, Stage.WAIT)) service.correct(ride.from)
                    } else if (ride != null && service.changeDeparture(ride)) {
                        if (aboard) service.correct(ride.from)
                    } else {
                        toast(tr("Un trajet est déjà en cours. Termine-le avant d’en démarrer un autre."))
                        screen.send(JSONObject().put("type", "showTrip"))
                    }
                    return
                }
                if (pendingPlan != null || readyPlan != null || TripSession.waiting != null) return
                if (!plan.canStart(now()) || plan.rides.any { repo.live.timing(it, now()).disrupted }) {
                    toast(tr("Lance le suivi dans l’heure avant le départ et vérifie que le tram circule."))
                    return
                }
                applyOptions(data)
                begin(plan, aboard)
            }
        }
    }

    private fun applyOptions(data: JSONObject) {
        prefs.edit {
            for (key in listOf("voice", "sensors", "stops")) {
                if (data.opt(key) is Boolean) putBoolean(key, data.getBoolean(key))
            }
        }
        TripSession.active?.onPreferencesChanged()
    }

    fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    fun open(intent: Intent) {
        runCatching { startActivity(intent) }.onFailure { toast(tr("Cette option n’est pas disponible sur ce téléphone.")) }
    }
    fun appSettings() = open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:$packageName".toUri()))

    private fun explainLocation() {
        AlertDialog.Builder(this).setTitle(tr("Autoriser la localisation"))
            .setMessage(tr("Le suivi actif utilise la position pendant le trajet. Tu peux toujours consulter les horaires sans autorisation."))
            .setPositiveButton(tr("Réglages")) { _, _ -> appSettings() }.setNegativeButton(tr("Plus tard"), null).show()
    }

    fun requestLocation(callback: (Boolean) -> Unit) {
        if (canLocate()) { callback(true); return }
        if (grantCallback != null) { callback(false); return }
        grantCallback = callback
        if (pendingPlan != null) return
        permissions.launch(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION))
    }

    // The setup screen offers independent choices. No trip, sensor or GPS
    // session is started by accepting a permission here.
    private fun requestWelcomePermission(name: String) {
        when (name) {
            "locate" -> if (canLocate()) publish(true) else requestLocation { }
            "notify" -> when {
                canNotify() -> publish(true)
                Build.VERSION.SDK_INT >= 33 -> permissions.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
                else -> open(notificationSettings())
            }
            "motion" -> {
                if (Build.VERSION.SDK_INT >= 29 && !canDetect()) {
                    permissions.launch(arrayOf(Manifest.permission.ACTIVITY_RECOGNITION))
                } else publish(true)
            }
        }
    }

    fun requestExtras() {
        val needed = optionalPermissions()
        if (needed.isEmpty() || needed.all { !shouldShowRequestPermissionRationale(it) } && prefs.getBoolean("askedExtras", false))
            appSettings()
        else {
            prefs.edit { putBoolean("askedExtras", true) }
            permissions.launch(needed.toTypedArray())
        }
    }

    private fun optionalPermissions() = buildList {
        if (prefs.getBoolean("sensors", true) && Build.VERSION.SDK_INT >= 29 && !canDetect()) add(Manifest.permission.ACTIVITY_RECOGNITION)
        if (Build.VERSION.SDK_INT >= 33 && !canNotify()) add(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun begin(plan: Plan, aboard: Boolean) {
        if (!getSystemService(LocationManager::class.java).isLocationEnabled) {
            AlertDialog.Builder(this).setTitle(tr("Localisation désactivée"))
                .setMessage(tr("Active la localisation du téléphone puis redémarre le suivi."))
                .setPositiveButton(tr("Ouvrir les réglages")) { _, _ -> open(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)) }
                .setNegativeButton(tr("Annuler"), null).show()
            return
        }
        pendingBoarding = aboard
        if (grantCallback != null) { pendingPlan = plan; return }
        val ask = buildList {
            if (!canLocate()) {
                add(Manifest.permission.ACCESS_COARSE_LOCATION)
                add(Manifest.permission.ACCESS_FINE_LOCATION)
            }
            if (!prefs.getBoolean("askedExtras", false)) addAll(optionalPermissions())
        }
        if (ask.isEmpty()) {
            readyPlan = plan
            startWhenVisible()
        } else {
            pendingPlan = plan
            prefs.edit { putBoolean("askedExtras", true) }
            permissions.launch(ask.toTypedArray())
        }
    }

    private fun startWhenVisible() {
        val plan = readyPlan ?: return
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
        readyPlan = null
        if (!canLocate()) { explainLocation(); return }
        if (TripSession.plan != null) return
        if (!canNotify()) toast(tr("Notifications désactivées. Tu peux suivre le trajet dans l’application."))
        runCatching {
            TripSession.start(this, plan, pendingBoarding)
        }.onFailure { toast(tr("Démarrage impossible. Vérifie la localisation et le départ.")) }
    }

}
