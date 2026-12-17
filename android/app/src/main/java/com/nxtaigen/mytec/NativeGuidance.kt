package com.nxtaigen.mytec

import android.content.Intent
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.*
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri

@Composable
internal fun VehicleHeading(
    model: NativeDashboard,
    run: MapRun,
    compact: Boolean,
    modifier: Modifier,
) {
    val service = run.service
    val line = service.line
    val sign = if (compact) run.stopSign(model.time) else null
    val sub =
        when {
            sign?.displayedAt != null ->
                displayTime(sign.displayedAt, sign.approximate) + " · " + sign.name
            sign != null -> sign.name
            compact && run.display != null -> run.display.label(model.time)
            else -> agencyName(line.operator) + " · " + modeTitle(line.mode)
        }
    Row(
        modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.widthIn(max = 96.dp)) {
            ServiceBadge(service.label, line.color)
        }
        Column(
            Modifier.weight(1f)
                .clickable(role = Role.Button, onClickLabel = tr("Voir le trajet")) {
                    model.sheet = if (model.sheet == Sheet.FULL) Sheet.PARTIAL else Sheet.FULL
                }
                .padding(vertical = 4.dp),
        ) {
            Text(
                service.destination,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                maxLines = if (compact) 1 else 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            Text(
                sub,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun NextPassage(model: NativeDashboard, run: MapRun) {
    val stamp = model.time
    val current = run.display
    val motion = current?.motion?.takeIf { it.fresh(stamp.toDouble()) && it.measured }
    val stop = current?.index?.let { run.calls.getOrNull(it) }
    val place = current?.stopLabel(stamp)
    val status = current?.label(stamp) ?: tr("D’après les horaires")
    val sign = run.stopSign(stamp)
    val estimate = stop?.time?.let { it.traffic(stamp, sign?.departing == true)?.label() }
    val color = MaterialTheme.colorScheme
    val live = motion != null && !motion.estimated(stamp.toDouble())
    Card(
        modifier = Modifier.fillMaxWidth().heightIn(min = 100.dp),
        shape = RoundedCornerShape(24.dp),
        colors =
            CardDefaults.cardColors(
                containerColor = if (usesNightPalette()) color.surfaceContainerHigh else Ink,
                contentColor = Color.White,
            ),
    ) {
        Column(
            Modifier.padding(horizontal = 16.dp, vertical = 13.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Box(
                    Modifier.size(9.dp)
                        .background(if (live) Color(0xFF66E6B0) else Sun, CircleShape),
                )
                Text(
                    status,
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.Bold,
                )
                if (motion != null)
                    Text(
                        tr("Signal il y a {0} s", (stamp - motion.time).coerceAtLeast(0)),
                        style = MaterialTheme.typography.labelSmall,
                        color = Color(0xFFDADEED),
                    )
            }
            if (sign != null && stop != null && place != null) {
                Text(place, style = MaterialTheme.typography.labelMedium, color = Color(0xFFC9CFDE))
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(
                        sign.name,
                        Modifier.weight(1f),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (sign.displayedAt != null) {
                        Text(
                            displayTime(sign.displayedAt, sign.approximate),
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = Sun,
                        )
                    }
                }
                val late =
                    when {
                        stop.time.cancelled -> stop.time.quality(sign.departing)
                        sign.displayedAt == null -> tr("Horaire à confirmer")
                        estimate != null -> estimate
                        stop.time.minutesLate(sign.departing) > 0 ->
                            stop.time.quality(sign.departing)
                        else -> null
                    }
                if (late != null)
                    Text(late, style = MaterialTheme.typography.labelMedium, color = Sun)
            } else if (current?.done != true) {
                Text(
                    tr("Retrouve les horaires ci-dessous. Le suivi reprendra au prochain signal."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = Color(0xFFE0E6F3),
                )
            } else {
                Text(
                    run.service.destination,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
            }
        }
    }
}

@Composable
private fun VehicleActions(model: NativeDashboard, run: MapRun, wide: Boolean) {
    val locked = model.follow == Follow.VEHICLE
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().height(IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        FilledTonalButton(
            onClick = {
                model.fit(run.path.points)
                model.sheet = Sheet.COMPACT
            },
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier.weight(1f).heightIn(min = 50.dp).fillMaxHeight(),
            colors =
                ButtonDefaults.filledTonalButtonColors(
                    containerColor = colors.surfaceContainer,
                    contentColor = colors.onSurface,
                ),
            contentPadding = PaddingValues(8.dp),
        ) {
            Text(tr("Tout le trajet"), fontWeight = FontWeight.Bold)
        }
        if (run.display?.done != true && !(wide && locked))
            Button(
                enabled = run.display?.motion?.fresh(model.time.toDouble()) == true,
                onClick = { model.followVehicle(compact = true) },
                modifier = Modifier.weight(1f).heightIn(min = 50.dp).fillMaxHeight(),
                colors = ButtonDefaults.buttonColors(containerColor = Sun, contentColor = Ink),
                shapes = ButtonDefaults.shapes(),
                contentPadding = PaddingValues(8.dp),
            ) {
                Symbol(if (locked) R.drawable.ht_map else R.drawable.ht_locate_fixed, size = 19)
                Spacer(Modifier.width(6.dp))
                Text(
                    if (locked) tr("Plein écran") else tr("Suivre"),
                    fontWeight = FontWeight.Bold,
                )
            }
    }
}

@Composable
internal fun VehicleSheet(model: NativeDashboard, wide: Boolean) {
    val run = model.run ?: return
    val current = run.display
    val time = model.time
    val index = current?.index
    val canBoard = run.canBoard(model.boarding, model.alighting, time)
    var choose by remember(run.key) { mutableIntStateOf(0) }
    val bus = run.service
    val start =
        remember(run.key) {
            if (current?.done == true) 0 else ((index ?: 0) - 1).coerceIn(0, run.calls.lastIndex)
        }
    var showPast by remember(run.key) { mutableStateOf(false) }
    val first = if (showPast) 0 else start
    val lineColor = serviceColor(bus.line.color)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = panelContent,
        verticalArrangement = panelGap,
    ) {
        item("status", "status") { NextPassage(model, run) }
        item("actions", "actions") { VehicleActions(model, run, wide) }
        item("line", "header") {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                TextButton(
                    onClick = { model.selectLine(bus.line) },
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(4.dp),
                    shapes = ButtonDefaults.shapes(),
                ) {
                    Symbol(iconFor(bus.line.mode), size = 19)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        tr("Ligne") + " " + bus.line.name,
                        style = MaterialTheme.typography.labelLarge,
                    )
                    Symbol(R.drawable.ht_chevron_right, size = 17)
                }
                if (bus.line.mode == "bus") {
                    FilterChip(
                        selected = model.roadTraffic,
                        onClick = { model.roadTraffic = !model.roadTraffic },
                        label = { Text(tr("Trafic")) },
                        leadingIcon = {
                            if (model.roadTraffic)
                                Icon(Icons.Default.Check, null, Modifier.size(17.dp))
                            else Symbol(R.drawable.ht_layers, size = 17)
                        },
                        modifier = Modifier.semantics { contentDescription = tr("Trafic routier") },
                    )
                }
            }
            if (run.schematic) Caption(tr("Tracé indicatif"))
        }
        if (current?.done != true) {
            item("boarding", "choice") {
                ListRow(
                    tr("Départ"),
                    run.calls[model.boarding].stop.name,
                    R.drawable.ht_map_pin,
                    onClick = { choose = 1 },
                )
            }
            item("exit", "choice") {
                ListRow(
                    tr("Descendre à"),
                    run.calls[model.alighting].stop.name,
                    R.drawable.ht_flag,
                    onClick = { choose = 2 },
                )
            }
            if (canBoard && model.plan == null)
                item("sharing", "sharing") { SharingPanel(model, compact = true) }
            if (canBoard)
                item("begin", "primary") {
                    Primary(
                        tr("Je suis à bord"),
                        icon = iconFor(bus.line.mode),
                        enabled = !model.busy,
                    ) {
                        model.startRide(run, true)
                    }
                    if (run.calls[model.boarding].time.departure >= time - 120) {
                        TextButton(
                            onClick = { model.startRide(run, false) },
                            modifier = Modifier.fillMaxWidth(),
                            enabled = !model.busy,
                        ) {
                            Text(tr("Attendre à l’arrêt"))
                        }
                    }
                }
        }
        if (run.alerts.isNotEmpty()) item("alerts", "note") { AlertLink(model) }
        if (first > 0)
            item("past", "past") {
                TextButton(
                    onClick = { showPast = true },
                    modifier = Modifier.fillMaxWidth(),
                    shapes = ButtonDefaults.shapes(),
                ) {
                    Icon(Icons.Default.KeyboardArrowUp, null)
                    Spacer(Modifier.width(6.dp))
                    Text(tr("Arrêts précédents"))
                }
            }
        items(run.calls.size - first, key = { "call-" + (it + first) }, contentType = { "call" }) {
            row ->
            val i = row + first
            val v = run.calls[i]
            CallRow(
                v,
                arrival = i == run.calls.lastIndex,
                current = i == index,
                line = lineColor,
                first = row == 0,
                passed = index != null && i < index,
                liveTime = time,
            ) {
                model.openBoard(v.stop)
            }
        }
    }
    if (choose != 0)
        PassengerAlert(
            onDismissRequest = { choose = 0 },
            title = { Text(if (choose == 1) tr("Départ") else tr("Descendre à")) },
            text = {
                val options =
                    remember(run, choose, model.boarding, model.alighting) {
                        run.calls.indices.filter { i ->
                            val t = run.calls[i].time
                            !t.cancelled &&
                                if (choose == 1) t.board && i < model.alighting
                                else t.alight && i > model.boarding
                        }
                    }
                LazyColumn(Modifier.heightIn(max = 414.dp), verticalArrangement = panelGap) {
                    items(options, key = { it }, contentType = { "call" }) { i ->
                        val call = run.calls[i]
                        ListRow(
                            call.stop.name,
                            clock(if (choose == 1) call.time.departure else call.time.arrival),
                            chosen = i == if (choose == 1) model.boarding else model.alighting,
                            onClick = {
                                if (choose == 1) model.boarding = i else model.alighting = i
                                choose = 0
                            },
                        )
                    }
                }
            },
            confirmButton = { TextButton(onClick = { choose = 0 }) { Text(tr("Fermer")) } },
        )
}

@Composable
internal fun GuidanceSheet(model: NativeDashboard) {
    val frame = model.frame ?: return
    val ride = frame.ride
    var stop by remember { mutableStateOf(false) }
    val service = TripSession.active
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = panelContent,
        verticalArrangement = panelGap,
    ) {
        item("progress", "guide") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    frame.detail,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                )
                LinearWavyProgressIndicator(
                    progress = { frame.progress / 1000f },
                    modifier = Modifier.fillMaxWidth().height(9.dp),
                )
                Caption(
                    listOfNotNull(
                            frame.source.label,
                            if (frame.tunnel) tr("Dans le tunnel") else null,
                        )
                        .joinToString(" · "),
                )
                frame.destinationTime?.let {
                    Text(tr("Arrivée") + " · " + clock(it), fontWeight = FontWeight.Bold)
                }
                frame.warning?.let { NoticeBox(it, error = true) }
            }
        }
        if (frame.action != null)
            item("action", "primary") {
                Primary(frame.action, icon = R.drawable.ht_navigation) {
                    if (service?.frame?.stage == frame.stage) service.confirm()
                }
            }
        if (ride != null && (frame.canShare || frame.stage == Stage.WAIT))
            item("help", "help") { SharingPanel(model) }
        item("audio", "toggle") {
            Option(tr("Guidage vocal"), model.voice, icon = R.drawable.ht_audio_lines) {
                model.setOption("voice", it)
            }
        }
        if (ride != null && frame.stage in listOf(Stage.RIDE, Stage.ALIGHT)) {
            item("correction", "section") { Section(tr("Indiquer mon arrêt")) }
            items((ride.from..ride.to).toList(), key = { it }, contentType = { "stop" }) { i ->
                ListRow(
                    ride.stops[i].station.name,
                    chosen = frame.current == i,
                    onClick = { if (service?.frame?.ride === ride) service.correct(i) },
                )
            }
            item("undo", "undo") {
                TextButton(onClick = { service?.undo() }) { Text(tr("Je ne suis pas à bord")) }
            }
        }
        item("finish", "stop") {
            OutlinedButton(onClick = { stop = true }, modifier = Modifier.fillMaxWidth()) {
                Text(tr("Arrêter le suivi"))
            }
        }
    }
    if (stop)
        PassengerAlert(
            onDismissRequest = { stop = false },
            title = { Text(tr("Arrêter le suivi ?")) },
            confirmButton = {
                Button(
                    onClick = {
                        stop = false
                        model.endJourney()
                    },
                ) {
                    Text(tr("Arrêter"))
                }
            },
            dismissButton = { TextButton(onClick = { stop = false }) { Text(tr("Annuler")) } },
        )
}

@Composable
private fun SharingPanel(model: NativeDashboard, compact: Boolean = false) {
    val state = model.helpers
    val aboard = model.frame?.canShare == true
    val participating = if (aboard) state != null else model.shareNextRide
    var explanation by remember(aboard, model.plan) { mutableStateOf(false) }
    val text =
        tr(
            "Ta progression entre les arrêts aide les voyageurs du même véhicule. Haltigo la partage par Internet et Bluetooth, sans nom ni coordonnées GPS. Le partage s’arrête à la descente.",
        )
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Option(
            tr("Aide entre voyageurs"),
            participating,
            if (aboard) tr("Partager pour ce trajet") else tr("Participer au prochain trajet"),
            icon = R.drawable.ht_users,
        ) { enabled ->
            if (enabled) explanation = true else model.participate(false)
        }
        if (!compact && state == null)
            Caption(
                if (participating) tr("Le partage démarrera à bord et s’arrêtera à la descente.")
                else tr("Le partage est facultatif. Ton GPS reste privé."),
            )
        if (explanation) {
            PassengerAlert(
                onDismissRequest = { explanation = false },
                icon = { Symbol(R.drawable.ht_users) },
                title = { Text(tr("Aide entre voyageurs")) },
                text = {
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        Text(text)
                        Spacer(Modifier.height(10.dp))
                        Caption(
                            tr(
                                "Si tu refuses le Bluetooth, le partage passe uniquement par Internet.",
                            ),
                        )
                    }
                },
                confirmButton = {
                    Button(
                        onClick = {
                            explanation = false
                            model.participate(true)
                        },
                    ) {
                        Text(tr("Participer"))
                    }
                },
                dismissButton = {
                    TextButton(onClick = { explanation = false }) { Text(tr("Annuler")) }
                },
            )
        }
        if (state != null) {
            val label =
                when {
                    !state.ready -> tr("Connexion nécessaire pour démarrer le relais.")
                    state.radio -> tr("Relais Bluetooth actif")
                    state.network -> tr("Partage par Internet uniquement")
                    else -> tr("Partage en pause")
                }
            val count =
                state.count?.let {
                    if (it == 1) tr("1 voyageur à proximité")
                    else tr("{0} voyageurs à proximité", it)
                }
            fun time(at: Long) = clock(at) + ":" + (at % 60).toString().padStart(2, '0')
            val detail =
                listOfNotNull(
                    count,
                    if (state.radio && state.ready && state.receipt?.received == null)
                        tr("En attente d’un message de ce trajet…")
                    else null,
                    state.receipt?.received?.let { tr("Message Bluetooth reçu à {0}", time(it)) },
                    state.receipt?.screenOff?.let { tr("Reçu écran éteint à {0}", time(it)) },
                )
            NoticeBox(label, detail.joinToString("\n"))
        }
        if (!compact) {
            var instructions by
                androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(false) }
            TextButton(onClick = { instructions = !instructions }) {
                Box(Modifier.rotate(if (instructions) -90f else 90f)) {
                    Symbol(R.drawable.ht_chevron_right, size = 18)
                }
                Spacer(Modifier.width(6.dp))
                Text(tr("Tester avec deux téléphones"))
            }
            if (instructions) {
                Caption(
                    "1. " +
                        tr(
                            "Sur les deux téléphones, active l’aide et autorise le Bluetooth. Avec Internet, choisis le même départ et touche « Je suis à bord ».",
                        ),
                )
                Caption(
                    "2. " +
                        tr(
                            "Dans le suivi, attends « Message Bluetooth reçu » sur chaque téléphone. Coupe le Wi-Fi et les données mobiles des deux. Garde le Bluetooth activé.",
                        ),
                )
                Caption(
                    "3. " +
                        tr(
                            "Note l’heure et verrouille les deux écrans une minute. Au retour, regarde sur chacun si un message a été reçu pendant cette minute.",
                        ),
                )
                Caption(
                    tr(
                        "L’heure reste visible cinq minutes, tant que le partage est actif. Elle confirme l’échange, même sans signal GPS.",
                    ),
                )
            }
        }
    }
}

internal fun AppStatus.riderStatus(): String =
    when {
        phase == "CHECKING" -> tr("Vérification des mises à jour…")
        phase == "VERIFYING" -> tr("Vérification du fichier et de sa signature…")
        phase == "DOWNLOADING" && percent > 0 ->
            tr("Téléchargement ·") + " " + percent.coerceAtMost(100) + " %"
        phase == "DOWNLOADING" -> tr("Téléchargement…")
        message.isNotBlank() -> message
        version.isNotBlank() ->
            tr("La version") +
                " " +
                version +
                " " +
                tr(if (phase == "READY") "est prête." else "est disponible.")
        else -> tr("Vérifie si une mise à jour est disponible.")
    }

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun UpdatePanel(model: NativeDashboard) {
    val info = model.appStatus
    val link =
        when (info.phase) {
            "READY" ->
                if (info.permitted) "installUpdate" to tr("Installer la mise à jour")
                else "allowUpdates" to tr("Autoriser l’installation")
            "DOWNLOADING" -> "cancelUpdate" to tr("Annuler le téléchargement")
            "CHECKING",
            "VERIFYING" -> null
            else ->
                if (info.version.isNotBlank()) "downloadUpdate" to tr("Télécharger la mise à jour")
                else "check" to tr("Vérifier les mises à jour")
        }
    Section(tr("Haltigo Maps · Bêta") + " · " + BuildConfig.VERSION_NAME)
    val checking = info.phase == "CHECKING" || info.phase == "VERIFYING"
    val activeDownload = info.phase == "DOWNLOADING"
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Caption(
            info.riderStatus(),
            Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        )
        if (activeDownload) {
            if (info.percent > 0)
                LinearWavyProgressIndicator(
                    progress = { info.percent.coerceIn(0, 100) / 100f },
                    modifier = Modifier.fillMaxWidth(),
                )
            else LinearWavyProgressIndicator(Modifier.fillMaxWidth())
        }
        FilledTonalButton(
            enabled = link != null,
            onClick = { link?.let { model.activity.updateAction(it.first) } },
            modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp),
            shapes = ButtonDefaults.shapes(),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (checking) LoadingIndicator(Modifier.size(26.dp))
                else if (info.phase == "IDLE" && info.version.isBlank())
                    Icon(Icons.Default.Refresh, null, Modifier.size(21.dp))
                Text(link?.second ?: tr("Vérification en cours…"))
            }
        }
    }
}

@Composable
internal fun SettingsSheet(model: NativeDashboard) {
    Section(tr("Apparence"))
    ChoiceStrip(
        Appearance.entries.map { it to tr(it.title) },
        model.appearance,
        onPick = model::chooseAppearance,
    )
    var selection by remember { mutableIntStateOf(0) }
    val gap = Arrangement.spacedBy(3.dp)
    Column(verticalArrangement = gap) {
        ListRow(
            tr("Langue"),
            when (model.language) {
                "de" -> "Deutsch"
                "nl" -> "Nederlands"
                else -> "Français"
            },
            R.drawable.ht_languages,
            shape = rowShape(0, 2),
            onClick = { selection = 1 },
        )
        ListRow(
            tr("Ville de départ"),
            model.city.name,
            R.drawable.ht_map_pin,
            shape = rowShape(1, 2),
            onClick = { selection = 2 },
        )
    }
    SharingPanel(model)
    Section(tr("Carte"))
    Column(verticalArrangement = gap) {
        Option(
            tr("Bâtiments 3D"),
            model.buildings,
            icon = R.drawable.ht_building_complex,
            shape = rowShape(0, 3),
        ) {
            model.setOption("buildings", it)
        }
        Option(
            tr("Véhicules 3D"),
            model.vehicles3d,
            icon = R.drawable.ht_layers,
            shape = rowShape(1, 3),
        ) {
            model.setOption("fleet", it)
        }
        ListRow(
            tr("Visite 3D"),
            tr("Stations 3D"),
            R.drawable.ht_box,
            shape = rowShape(2, 3),
            onClick = {
                model.activity.open(Intent(model.activity, ImmersiveActivity::class.java))
            },
        )
    }
    Section(tr("Mon trajet"))
    Column(verticalArrangement = gap) {
        Option(
            tr("Guidage vocal"),
            model.voice,
            icon = R.drawable.ht_audio_lines,
            shape = rowShape(0, 4),
        ) {
            model.setOption("voice", it)
        }
        Option(
            tr("Notifications à chaque arrêt"),
            model.stops,
            icon = R.drawable.ht_bell,
            shape = rowShape(1, 4),
        ) {
            model.setOption("stops", it)
        }
        Option(
            tr("Capteurs du téléphone"),
            model.sensors,
            icon = R.drawable.ht_smartphone,
            shape = rowShape(2, 4),
        ) {
            model.setOption("sensors", it)
        }
        ListRow(
            tr("Autorisations"),
            model.activity.promotionStatus(),
            R.drawable.ht_shield_check,
            shape = rowShape(3, 4),
            onClick = { selection = 3 },
        )
    }
    Section(tr("Vitesse de marche"))
    ChoiceStrip(
        listOf("relaxed" to tr("Tranquille"), "normal" to tr("Normale"), "brisk" to tr("Rapide")),
        selected = model.pace,
        onPick = model::pace,
    )
    Section(tr("Marge avant le départ"))
    ChoiceStrip(
        listOf(0, 60, 120, 300).map { it to ((it / 60).toString() + "\u00a0" + tr("min")) },
        selected = model.margin,
        onPick = model::margin,
    )
    Section(tr("Aide et nouveautés"))
    ListRow(
        tr("Revoir le tutoriel"),
        icon = R.drawable.ht_book_open,
        onClick = { model.help = HelpPage.TOUR },
    )
    NewsRow(model)
    UpdatePanel(model)
    Section(tr("Sources"))
    Caption(
        "SNCB / NMBS · TEC · STIB / MIVB · De Lijn\nBelgian Mobility Company · Google Maps\n© OpenStreetMap contributors · SPW",
    )
    ListRow(
        tr("Données et confidentialité"),
        icon = R.drawable.ht_shield_check,
        onClick = { selection = 4 },
    )
    if (selection != 0)
        PassengerAlert(
            onDismissRequest = { selection = 0 },
            title = {
                Text(
                    when (selection) {
                        1 -> tr("Langue")
                        2 -> tr("Ville de départ")
                        3 -> tr("Autorisations")
                        else -> tr("Confidentialité")
                    },
                )
            },
            text = {
                Column(
                    Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                    verticalArrangement = panelGap,
                ) {
                    when (selection) {
                        1 -> LanguageList(model)
                        2 -> Regions(model)
                        3 -> PermissionList(model)
                        else -> PrivacyPanel(model)
                    }
                }
            },
            confirmButton = { TextButton(onClick = { selection = 0 }) { Text(tr("Fermer")) } },
        )
}

@Composable
private fun PrivacyPanel(model: NativeDashboard) {
    Caption(
        tr(
            "Les favoris et les réglages restent sur ton téléphone. Pour calculer un trajet, Haltigo reçoit les points de départ et d’arrivée. La carte et certains itinéraires à pied utilisent Google Maps.",
        ),
    )
    Caption(
        tr(
            "Ta progression entre les arrêts aide les voyageurs du même véhicule. Haltigo la partage par Internet et Bluetooth, sans nom ni coordonnées GPS. Le partage s’arrête à la descente.",
        ),
    )
    Caption(tr("Le partage entre voyageurs est facultatif. Il s’arrête à la fin de chaque trajet."))
    var showLicense by remember { mutableStateOf(false) }
    val links =
        listOf(
            tr("Conditions de Google Maps") to "https://www.google.com/help/terms_maps/",
            tr("Confidentialité de Google") to "https://policies.google.com/privacy",
            "© OpenStreetMap · ODbL" to "https://www.openstreetmap.org/copyright",
            "Belgian Mobility Company" to "https://data.belgianmobility.io/",
        )
    links.forEach { (text, url) ->
        TextButton(onClick = { model.activity.open(Intent(Intent.ACTION_VIEW, url.toUri())) }) {
            Text(text)
        }
    }
    TextButton(onClick = { showLicense = !showLicense }) {
        Text("Lucide · ISC / MIT")
    }
    if (showLicense) {
        val notice by
            produceState("", model.activity) {
                value =
                    kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                        model.activity.resources
                            .openRawResource(R.raw.lucide_license)
                            .bufferedReader()
                            .use { it.readText() }
                    }
            }
        Caption(notice)
    }
}
