package com.nxtaigen.mytec

import android.Manifest
import android.app.AlertDialog
import androidx.core.content.edit
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.provider.Settings
import android.view.View
import android.widget.Switch
import java.time.format.DateTimeFormatter

fun MainActivity.connectionText() = when (repo.connection) {
    Connection.ACCESS -> "Ouvre Carte 3D et connecte-toi pour les positions, les retards et les perturbations."
    Connection.ONLINE -> "Connexion au serveur MyTEC active. La disponibilité varie selon la rame."
    Connection.OFFLINE -> "Serveur indisponible. Le suivi utilise les capteurs et les horaires enregistrés."
    Connection.LIMITED -> "Données TEC partielles. Les estimations restent identifiées."
    else -> "Vérification de la connexion…"
}

private fun MainActivity.preference(box: Box, key: String, title: String, detail: String, default: Boolean) {
    val r = box.put(row().apply { inset(0, 10) })
    val label = r.put(column(), 0, HUG, 1f)
    label.text(title, 16, ink, true)
    label.copy(detail)
    val control = r.put(Switch(this).apply {
        isChecked = prefs.getBoolean(key, default)
        contentDescription = title
        minimumHeight = dp(50)
        minimumWidth = dp(50)
        setOnCheckedChangeListener { _, checked ->
            prefs.edit { putBoolean(key, checked) }
            TripSession.active?.onPreferencesChanged()
        }
    })
    label.setOnClickListener { control.toggle() }
}

fun MainActivity.settingsPanel(root: Box) {
    root.text("Réglages", 30, ink, true, 23)
    val live = root.card()
    live.kicker("Écran verrouillé", green)
    live.text("Mises à jour en direct", 20, ink, true, 9)
    live.copy(promotionStatus())
    if (Build.MANUFACTURER.equals("samsung", true)) {
        live.text("Samsung · Now Bar", 16, ink, true, 16)
        live.copy("Dans Paramètres, vérifie Écran de verrouillage et AOD → Now Bar → Contenu dynamique. Active MyTEC si One UI le propose. Vérifie aussi les notifications en direct.")
    }
    live.cta("Réglages des notifications", mint, green) { open(notificationSettings()) }
    live.cta("Canaux et sonneries", cloud) {
        open(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
    }
    val guide = root.card()
    guide.kicker("Pendant le trajet")
    preference(guide, "stops", "Chaque arrêt", "Reçois un avertissement au passage des stations. Les alertes de descente restent actives.", true)
    preference(guide, "voice", "Guide vocal", "Utilise une voix française installée sur ce téléphone. Pense aux écouteurs.", false)
    val location = root.card()
    location.kicker("Localisation et capteurs")
    location.option(when {
        allowed(Manifest.permission.ACCESS_FINE_LOCATION) -> "Position précise autorisée"
        canLocate() -> "Position approximative"
        else -> "Localisation non autorisée"
    }, "Pour mieux reconnaître la montée, active la position précise pendant l’utilisation.") { appSettings() }
    location.option(if (canDetect()) "Détection d’activité autorisée" else "Activer la détection d’activité",
        "La marche et les déplacements en véhicule complètent les positions GPS et TEC.") { requestExtras() }
    location.copy("Le suivi s’arrête à la fin du trajet ou lorsque tu appuies sur Arrêter. Aucune trace GPS n’est enregistrée.")
    val account = root.card()
    account.kicker("Données de transport")
    account.option("Carte et connexion TEC", connectionText()) { show(Page.MAP) }
    repo.timetable?.let { account.copy("Horaires embarqués jusqu’au " +
        it.validUntil.format(DateTimeFormatter.ofPattern("d MMMM uuuu", french)) + ".") }
    val update = root.card()
    update.kicker("Version ${BuildConfig.VERSION_NAME}")
    update.text("Mises à jour GitHub", 20, ink, true, 10)
    update.copy("MyTEC vérifie les versions une fois par jour après connexion. Utilise ton compte GitHub ayant accès au dépôt privé pour installer l’APK.")
    if (repo.checking) update.copy("Vérification en cours…")
    else {
        repo.checkMessage?.let { update.text(it, 14, green, true, 9) }
        update.cta("Vérifier maintenant", cloud) { releases.check(true) }
    }
    val latest = repo.available
    update.cta(if (latest == null) "Ouvrir GitHub" else "Télécharger la version ${latest.version}") { github(latest) }
    root.copy("Données LETEC et OpenStreetMap · MyTEC Charleroi")
}

private fun MainActivity.correctStation(ride: Ride, selected: Int?) {
    val names = (ride.from..ride.to).map { ride.stops[it].station.name }.toTypedArray()
    AlertDialog.Builder(this).setTitle("À quel arrêt es-tu ?")
        .setSingleChoiceItems(names, (selected ?: ride.from) - ride.from) { dialog, index ->
            val trip = TripSession.active
            if (trip?.frame?.ride == ride) trip.correct(ride.from + index)
            dialog.dismiss()
        }.setNegativeButton("Annuler", null).show()
}

private fun MainActivity.pickDeparture(ride: Ride) {
    val data = repo.timetable ?: return
    val at = now()
    val live = repo.live
    val options = data.routes(ride.line, ride.first.station.id, ride.last.station.id, at, live = live)
        .filter { it.key != ride.key && live.timing(it, at).depart(it.from) in at..(at + 3600) }
    if (options.isEmpty()) {
        toast("Aucun autre départ dans l’heure. Ton trajet est conservé.")
        return
    }
    val labels = options.map {
        val timing = live.timing(it, at)
        clock(timing.depart(it.from)) + " → " + clock(timing.arrive(it.to)) + " · " + it.pattern.direction
    }
    AlertDialog.Builder(this).setTitle("Autre départ · ${ride.line}")
        .setItems(labels.toTypedArray()) { _, index ->
            if (TripSession.active?.changeDeparture(options[index]) != true)
                toast("Ce départ ne permet plus de conserver le trajet ou sa correspondance.")
        }.setNegativeButton("Garder ma rame", null).show()
}

fun MainActivity.activePanel(root: Box, frame: Frame) {
    val ride = frame.ride
    val walking = frame.stage == Stage.WALK
    val color = if (walking || ride == null) green else lineColor(ride.line)
    val dark = frame.tunnel
    val titleColor = if (dark) white else ink
    val secondary = if (dark) Color.rgb(201, 213, 230) else muted
    val card = root.card(if (dark) ink else white, 19, 20)
    val head = card.put(row())
    head.glyph(if (walking) R.drawable.ic_walk else R.drawable.ic_tram, if (dark) sun else green, 22)
    head.gap(8)
    val mode = when (frame.stage) {
        Stage.WALK -> "À pied"
        Stage.WAIT -> if (frame.current == null) "Vers la station" else "À la station"
        Stage.RIDE -> if (frame.tunnel) "En tunnel" else "À bord"
        Stage.ALIGHT -> "Descente"
        Stage.DONE -> "Arrivée"
    }
    head.put(label(mode, 15, if (dark) sun else green, true), 0, HUG, 1f)
    if (ride != null) head.lineBadge(ride.line, lineColor(ride.line))
    card.text(frame.title, 26, titleColor, true, 16)
    card.text(frame.detail, 16, secondary, top = 7)
    if (ride != null && !walking) {
        card.put(RailDiagram(this, ride, color, if (frame.stage == Stage.WAIT) null else frame.progress), MATCH, dp(115), top = 10)
    }
    val source = card.put(row(), top = 14)
    val tone = if (frame.source.estimated) warning else green
    source.put(label(frame.source.label, 13, tone, true).apply {
        background = shape(if (frame.source.estimated) Color.rgb(255, 242, 210) else mint, 13)
        inset(11, 7)
    })
    frame.destinationTime?.let { eta ->
        val whenText = if (frame.source.estimated || frame.stage != Stage.DONE) "Arrivée prévue" else "Arrivée"
        card.text("$whenText à ${clock(eta)}", 19, titleColor, true, 14)
        frame.deadline?.let {
            card.text("Objectif · ${clock(it)}" + if (frame.late) " · retard possible" else "", 14, secondary, true, 5)
        }
    }
    frame.action?.let { card.cta(it) { TripSession.active?.confirm() } }
    if (frame.warning != null) root.card(Color.rgb(255, 244, 215), 15).text(frame.warning, 15, warning, true)
    if (!canNotify()) root.card().option("Activer les notifications", "Le suivi sur écran verrouillé est désactivé.") { requestExtras() }

    if (ride != null) {
        val controls = root.card(padding = 14)
        if (frame.stage == Stage.WALK || frame.stage == Stage.WAIT) {
            controls.option("Changer de départ", "Garder la ligne et la marche en cours.") { pickDeparture(ride) }
        }
        controls.option("Indiquer ma station", if (frame.stage in listOf(Stage.WALK, Stage.WAIT))
            "Déjà dans le tram ? Reprends le suivi à un arrêt." else "Recaler le suivi sur le bon arrêt.", R.drawable.ic_pin) {
            correctStation(ride, frame.index)
        }
        if (frame.stage in listOf(Stage.RIDE, Stage.ALIGHT)) {
            controls.cta("Je ne suis pas à bord", cloud) { TripSession.active?.undo() }
        }
        if (!walking) {
            val table = root.card()
            table.kicker("Vers ${ride.pattern.direction}")
            val timing = repo.live.timing(ride, now())
            for (i in ride.from..ride.to) {
                val current = frame.current == i
                val passed = !current && (frame.index ?: ride.from) >= i && frame.stage != Stage.WAIT
                val tone = if (current) green else if (passed) muted else ink
                val r = table.put(row(), top = 4).apply { inset(7, 9) }
                if (current) r.background = shape(mint, 13)
                r.put(View(this).apply { background = shape(if (passed) stroke else color, 12) }, dp(10), dp(10))
                r.gap(12)
                r.put(label(ride.stops[i].station.name, 15, tone, current || i == ride.to), 0, HUG, 1f)
                r.gap(6)
                r.text(if (i in timing.skipped) "Non desservi" else clock(if (i == ride.from) timing.depart(i) else timing.arrive(i)), 14, tone, current)
            }
        }
    }
    val tools = root.card(padding = 15)
    tools.kicker("Qualité du suivi")
    tools.copy(TripSession.active?.diagnostics() ?: "En attente…")
    tools.copy(connectionText())
    tools.cta(if (frame.stage == Stage.DONE) "Fermer" else "Arrêter le suivi", cloud, Color.rgb(177, 42, 48)) {
        TripSession.active?.finishJourney()
    }
}
