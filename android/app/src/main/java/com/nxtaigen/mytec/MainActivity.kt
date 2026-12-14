package com.nxtaigen.mytec

import android.Manifest
import android.app.AlertDialog
import android.content.Intent
import android.location.LocationManager
import androidx.core.net.toUri
import androidx.core.content.edit
import android.os.*
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.*
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle

enum class Page { TRIP, MAP, SETTINGS }

class MainActivity : ComponentActivity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var body: FrameLayout
    private lateinit var tabs: Box
    private lateinit var scroll: ScrollView
    private lateinit var map: PrivateMap
    val releases = ReleaseProbe(this)
    private val planner by lazy { Planner(this) }
    private var page = Page.TRIP
    private var pendingPlan: Plan? = null
    private var readyPlan: Plan? = null
    private var grantCallback: ((Boolean) -> Unit)? = null
    private var sessionWasActive = false
    private var lastKey: List<Any?>? = null
    private var rendering = false
    private val observer: () -> Unit = { scheduleRender() }
    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            if (page == Page.MAP && map.goBack()) return
            show(Page.TRIP)
        }
    }

    private val timer = object : Runnable {
        override fun run() {
            if (page == Page.TRIP && TripSession.plan == null) repo.refresh()
            scheduleRender()
            handler.postDelayed(this, 10000)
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
        display(true)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = column().apply { setBackgroundColor(cloud) }
        body = root.put(FrameLayout(this), MATCH, 0, 1f)
        scroll = ScrollView(this).apply { isFillViewport = true; isVerticalScrollBarEnabled = false }
        body.addView(scroll, FrameLayout.LayoutParams(MATCH, MATCH))
        tabs = root.put(row().apply { setBackgroundColor(white); inset(7, 6) })
        map = PrivateMap(this, body)
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            tabs.visibility = if (insets.isVisible(WindowInsetsCompat.Type.ime())) View.GONE else View.VISIBLE
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, back)
        intent = Intent(this, MainActivity::class.java)
        planner.restore(savedInstanceState)
        show(if (TripSession.plan != null) Page.TRIP else
            Page.entries.getOrNull(savedInstanceState?.getInt("page") ?: 0) ?: Page.TRIP)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(Intent(this, MainActivity::class.java))
        show(Page.TRIP)
    }
    override fun onSaveInstanceState(outState: Bundle) {
        outState.putInt("page", page.ordinal)
        planner.save(outState)
        super.onSaveInstanceState(outState)
    }
    override fun onStart() {
        super.onStart()
        repo.observe(observer)
        TripSession.observe(observer)
        handler.post(timer)
        display(true)
    }
    override fun onPostResume() {
        super.onPostResume()
        if (page == Page.MAP) map.resume()
        // The lifecycle reaches RESUMED after onPostResume on recent Android releases.
        handler.post { startWhenVisible() }
        display(true)
    }
    override fun onPause() {
        map.pause()
        super.onPause()
    }
    override fun onStop() {
        repo.remove(observer)
        TripSession.remove(observer)
        handler.removeCallbacksAndMessages(null)
        rendering = false
        super.onStop()
    }
    override fun onDestroy() {
        releases.close()
        map.destroy()
        planner.destroy()
        super.onDestroy()
    }

    private fun scheduleRender() {
        if (rendering || isDestroyed) return
        rendering = true
        handler.postDelayed({
            rendering = false
            display()
        }, 130)
    }

    fun show(target: Page) {
        page = target
        back.isEnabled = target != Page.TRIP
        scroll.visibility = if (target == Page.MAP) View.GONE else View.VISIBLE
        if (target == Page.MAP) map.show() else map.hide()
        if (target != Page.MAP) scroll.scrollTo(0, 0)
        drawTabs()
        display(true)
    }

    private fun drawTabs() {
        tabs.removeAllViews()
        sessionWasActive = TripSession.plan != null
        for ((target, title, icon) in listOf(
            Triple(Page.TRIP, if (sessionWasActive) "En route" else "Trajet", R.drawable.ic_tram),
            Triple(Page.MAP, "Carte 3D", R.drawable.ic_map),
            Triple(Page.SETTINGS, "Réglages", R.drawable.ic_settings)
        )) {
            val selected = target == page
            val tile = tabs.put(column(), 0, HUG, 1f)
            tile.gravity = Gravity.CENTER
            tile.inset(2, 8)
            tile.glyph(icon, if (selected) green else muted, 23)
            tile.text(title, 12, if (selected) green else muted, true, 4).gravity = Gravity.CENTER
            tile.isSelected = selected
            tile.press(if (selected) mint else white, 17) { show(target) }
        }
    }

    fun display(force: Boolean = false) {
        if (isDestroyed || isFinishing) return
        if (sessionWasActive != (TripSession.plan != null)) {
            drawTabs()
            scroll.scrollTo(0, 0)
        }
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) &&
            (repo.connection == Connection.ONLINE || repo.connection == Connection.LIMITED)) releases.check(false)
        if (page == Page.MAP) return
        val frame = TripSession.frame
        val data = repo.timetable
        val key = listOf(page, data, repo.connection, repo.available, repo.checkMessage, repo.checking,
            repo.loadingError, TripSession.plan, frame?.title, frame?.stage, frame?.liveText, frame?.progress?.div(4),
            frame?.destinationTime?.div(60), frame?.warning, now() / 30,
            if (frame == null && page == Page.TRIP) repo.live else null)
        if (!force && lastKey == key) return
        lastKey = key
        val position = scroll.scrollY
        val panel = column().apply { inset(18, 19) }
        val header = panel.put(row())
        header.put(ImageView(this).apply { setImageResource(R.drawable.app_icon) }, dp(36), dp(36))
        header.gap(9)
        header.put(label("MyTEC", 23, ink, true), 0, HUG, 1f)
        val online = repo.connection == Connection.ONLINE
        val badge = if (page == Page.SETTINGS) "Android" else when (repo.connection) {
            Connection.ONLINE -> "TEC connecté"
            Connection.LIMITED -> "TEC partiel"
            Connection.OFFLINE -> "Hors ligne"
            Connection.CONNECTING -> "Connexion…"
            else -> "Horaires"
        }
        header.text(badge, 12, if (online) green else muted, true).apply {
            background = shape(if (online) mint else white, 16)
            inset(12, 7)
        }
        when {
            page == Page.SETTINGS -> settingsPanel(panel)
            frame != null -> activePanel(panel, frame)
            TripSession.plan != null -> panel.card().text("Démarrage du suivi…")
            data == null -> {
                val card = panel.card()
                card.text(if (repo.loadingError) "Horaires indisponibles" else "Ouverture des horaires…")
                if (repo.loadingError) card.cta("Ouvrir la carte") { show(Page.MAP) }
            }
            else -> planner.draw(panel, data)
        }
        panel.gap(14)
        scroll.removeAllViews()
        scroll.addView(panel, FrameLayout.LayoutParams(MATCH, HUG))
        scroll.post { if (panel.parent === scroll) scroll.scrollTo(0, position) }
    }

    fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    fun open(intent: Intent) {
        runCatching { startActivity(intent) }.onFailure { toast("Cette option n’est pas disponible sur ce téléphone.") }
    }
    fun appSettings() = open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:$packageName".toUri()))
    fun github(update: Update? = null) =
        open(Intent(Intent.ACTION_VIEW, (update?.url ?: Update.RELEASES + "/latest").toUri()))

    private fun explainLocation() {
        AlertDialog.Builder(this).setTitle("Autoriser la localisation")
            .setMessage("Le suivi actif utilise la position pendant le trajet. Tu peux toujours consulter les horaires sans autorisation.")
            .setPositiveButton("Réglages") { _, _ -> appSettings() }.setNegativeButton("Plus tard", null).show()
    }

    fun requestLocation(callback: (Boolean) -> Unit) {
        if (canLocate()) { callback(true); return }
        if (grantCallback != null || pendingPlan != null) { callback(false); return }
        grantCallback = callback
        permissions.launch(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION))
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
        if (Build.VERSION.SDK_INT >= 29 && !canDetect()) add(Manifest.permission.ACTIVITY_RECOGNITION)
        if (Build.VERSION.SDK_INT >= 33 && !canNotify()) add(Manifest.permission.POST_NOTIFICATIONS)
    }

    fun preview(plan: Plan) {
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) || isFinishing) return
        if (TripSession.plan != null) {
            toast("Un trajet est déjà en cours. Arrête-le avant d’en démarrer un autre.")
            show(Page.TRIP)
            return
        }
        val info = plan.rides.joinToString("\n") { r ->
            val timing = repo.live.timing(r, now())
            "${r.line} · ${clock(timing.depart(r.from))} → ${clock(timing.arrive(r.to))} · vers ${r.pattern.direction}"
        }
        val message = buildList {
            if (info.isNotBlank()) add(info)
            plan.before?.let { add("Marche · ${minutes(it.duration.toLong())}") }
            plan.after?.let { add("Marche finale · ${minutes(it.duration.toLong())}") }
            plan.deadline?.let { add("Arrivée souhaitée à ${clock(it)}") }
        }.joinToString("\n")
        val enabled = plan.canStart(now()) && plan.rides.none { repo.live.timing(it, now()).disrupted }
        val explanation = if (enabled)
            "Pendant ce trajet, MyTEC utilise ta position précise et tes mouvements, même écran verrouillé. Les données des capteurs restent sur ce téléphone. Autorise les notifications pour voir les arrêts."
        else "Lance le suivi à partir d’une heure avant le départ. Vérifie aussi que le tram circule toujours."
        val dialog = AlertDialog.Builder(this).setTitle(plan.title)
            .setMessage(message + "\n\n" + explanation).setNegativeButton("Fermer", null)
        if (enabled) dialog.setPositiveButton("Démarrer") { _, _ -> begin(plan) }
        dialog.show()
    }

    private fun begin(plan: Plan) {
        if (!getSystemService(LocationManager::class.java).isLocationEnabled) {
            AlertDialog.Builder(this).setTitle("Localisation désactivée")
                .setMessage("Active la localisation du téléphone puis redémarre le suivi.")
                .setPositiveButton("Ouvrir les réglages") { _, _ -> open(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)) }
                .setNegativeButton("Annuler", null).show()
            return
        }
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
        if (!canNotify()) toast("Notifications désactivées. Tu peux suivre le trajet dans l’application.")
        runCatching {
            TripSession.start(this, plan)
            show(Page.TRIP)
        }.onFailure { toast("Démarrage impossible. Vérifie la localisation et le départ.") }
    }
}
