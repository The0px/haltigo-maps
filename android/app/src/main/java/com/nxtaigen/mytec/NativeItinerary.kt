package com.nxtaigen.mytec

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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.time.*
import java.time.format.DateTimeFormatter

internal fun dateLabel(time: Long): String {
    val date = Instant.ofEpochSecond(time).atZone(belgium)
    return date.format(
        DateTimeFormatter.ofPattern("EEE d MMM · HH:mm", AppLanguages.phrases.locale),
    )
}

internal fun metres(length: Int) =
    if (length < 1000) "$length\u00a0m"
    else String.format(AppLanguages.phrases.locale, "%.1f\u00a0km", length / 1000.0)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun WhenRow(model: NativeDashboard, allowArrival: Boolean = true) {
    var editing by remember { mutableIntStateOf(0) }
    var selected by remember { mutableStateOf(false) }
    val arrival = model.arriveBy && allowArrival
    val current = if (allowArrival) model.accessTime else model.boardTime
    if (!allowArrival) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                tr("Prochains départs"),
                modifier = Modifier.weight(1f),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
            )
            TextButton(
                onClick = {
                    selected = false
                    editing = 1
                },
                contentPadding = PaddingValues(3.dp),
            ) {
                Symbol(R.drawable.ht_clock_3, size = 16)
                Spacer(Modifier.width(6.dp))
                Text(
                    current?.let(::dateLabel) ?: tr("Maintenant"),
                    style = MaterialTheme.typography.labelLarge,
                )
            }
        }
    } else
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            for (arrive in listOf(false, true)) {
                val active = arrive == arrival
                Surface(
                    onClick = {
                        selected = arrive
                        editing = 1
                    },
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier.weight(1f),
                    color =
                        if (active) MaterialTheme.colorScheme.secondaryContainer
                        else MaterialTheme.colorScheme.surfaceContainerLow,
                ) {
                    Column(
                        Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Symbol(R.drawable.ht_clock_3, size = 16)
                            Text(
                                if (arrive) tr("Arriver avant") else tr("Départ"),
                                style = MaterialTheme.typography.labelLarge,
                            )
                        }
                        val time =
                            if (active && current != null) dateLabel(current)
                            else if (active && !arrive) tr("Maintenant") else tr("Choisir l’heure")
                        Text(
                            time,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
        }
    if (editing == 0) return
    val stamp = remember {
        Instant.ofEpochSecond(current ?: now() + if (selected) 3600 else 300).atZone(belgium)
    }
    val calendar =
        rememberDatePickerState(
            initialSelectedDateMillis = stamp.toLocalDate().toEpochDay() * 86400000L,
            initialDisplayMode = DisplayMode.Picker,
            selectableDates =
                object : SelectableDates {
                    override fun isSelectableDate(utcTimeMillis: Long): Boolean =
                        LocalDate.ofEpochDay(utcTimeMillis / 86400000L) >= LocalDate.now(belgium)
                },
        )
    val picker = rememberTimePickerState(stamp.hour, stamp.minute, is24Hour = true)
    val picked =
        calendar.selectedDateMillis?.let { day ->
            val local = LocalDate.ofEpochDay(day / 86400000L).atTime(picker.hour, picker.minute)
            val time = local.atZone(belgium)
            time.takeIf { it.toLocalDateTime() == local }?.toEpochSecond()
        }
    val past = picked == null || picked < now() - 55L
    val close = { editing = 0 }
    val head = if (selected) tr("Arriver avant") else tr("Départ")
    if (editing == 1) {
        AlertDialog(
            onDismissRequest = close,
            title = { Text(head) },
            text = {
                Column(
                    Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    FilledTonalButton(
                        onClick = { editing = 2 },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(Icons.Default.DateRange, null)
                        Spacer(Modifier.width(8.dp))
                        val days = (calendar.selectedDateMillis ?: 0L) / 86400000L
                        Text(
                            LocalDate.ofEpochDay(days)
                                .format(
                                    DateTimeFormatter.ofPattern(
                                        "EEE d MMM yyyy",
                                        AppLanguages.phrases.locale,
                                    ),
                                ),
                        )
                    }
                    TimeInput(picker, modifier = Modifier.fillMaxWidth())
                    if (past)
                        Text(
                            tr("Choisis une heure à venir."),
                            color = MaterialTheme.colorScheme.error,
                        )
                    TextButton(
                        onClick = {
                            model.schedule(null, false)
                            close()
                        },
                    ) {
                        Text(tr("Partir maintenant"))
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        model.schedule(picked, selected)
                        close()
                    },
                    enabled = !past,
                ) {
                    Text(tr("Appliquer"))
                }
            },
            dismissButton = { TextButton(onClick = close) { Text(tr("Annuler")) } },
        )
    } else {
        DatePickerDialog(
            onDismissRequest = { editing = 1 },
            confirmButton = {
                Button(onClick = { editing = 1 }, enabled = calendar.selectedDateMillis != null) {
                    Text(tr("Continuer"))
                }
            },
            dismissButton = { TextButton(onClick = close) { Text(tr("Annuler")) } },
        ) {
            DatePicker(calendar, title = null, headline = null, showModeToggle = true)
        }
    }
}

@Composable
internal fun PlannerSheet(model: NativeDashboard) {
    val from = model.origin
    val to = model.to
    val ready = !model.busy && from != null && to != null
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            ListRow(
                if (model.useGPS) tr("Ma position") else from?.name ?: tr("Départ"),
                detail =
                    if (model.useGPS && from == null) tr("Recherche du signal GPS…")
                    else from?.hint,
                icon = R.drawable.ht_locate_fixed,
                shape = rowShape(0, 2),
                onClick = { model.choose(Pick.FROM) },
            )
            ListRow(
                to?.name ?: tr("Où vas-tu ?"),
                to?.hint,
                R.drawable.ht_map_pin,
                shape = rowShape(1, 2),
                onClick = { model.choose(Pick.TO) },
            )
        }
        FilledTonalIconButton(onClick = model::swap) {
            Symbol(R.drawable.ht_arrow_down_up, label = tr("Inverser"))
        }
    }
    if (!model.useGPS && from == null)
        TextButton(onClick = model::fromGPS) {
            Symbol(R.drawable.ht_locate_fixed, size = 18)
            Spacer(Modifier.width(8.dp))
            Text(tr("Ma position"))
        }
    WhenRow(model)
    ListRow(
        model.filter.label().ifBlank { tr("Tous les réseaux") },
        icon = R.drawable.ht_sliders_horizontal,
        onClick = { model.show(Page.FILTERS) },
    )
    Primary(
        when {
            from == null -> tr("Choisir le départ")
            to == null -> tr("Choisir la destination")
            else -> tr("Calculer l’itinéraire")
        },
        icon = if (ready) R.drawable.ht_route else R.drawable.ht_map_pin,
        enabled = !model.busy,
        onClick = {
            when {
                from == null -> model.choose(Pick.FROM)
                to == null -> model.choose(Pick.TO)
                else -> model.planRoutes()
            }
        },
    )
    if (ready)
        FilledTonalButton(
            onClick = { model.openWalk() },
            enabled = ready,
            modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp),
        ) {
            Symbol(R.drawable.ht_footprints)
            Spacer(Modifier.width(8.dp))
            Text(tr("Tout à pied"))
        }
}

@Composable
private fun Summary(model: NativeDashboard) {
    val start = model.origin?.name ?: tr("Départ")
    val end = model.to?.name ?: tr("Destination")
    Text(
        start + "  →  " + end,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.Bold,
    )
}

@Composable
internal fun ResultsSheet(model: NativeDashboard) {
    Summary(model)
    WhenRow(model)
    if (model.routes.isEmpty()) NoticeBox(tr("Aucun trajet pour cette sélection."))
    model.routes.forEach { route ->
        Surface(
            onClick = { model.openRoute(route) },
            shape = RoundedCornerShape(24.dp),
            color = MaterialTheme.colorScheme.surfaceContainerLow,
        ) {
            Column(
                Modifier.fillMaxWidth().padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        clock(route.departure) + "  →  " + clock(route.arrival),
                        Modifier.weight(1f),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        minutes(route.arrival - route.departure),
                        style = MaterialTheme.typography.labelLarge,
                    )
                    Symbol(R.drawable.ht_chevron_right, size = 18)
                }
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    route.legs.forEach { leg ->
                        ServiceBadge(
                            leg.service.label,
                            leg.service.line.color,
                            leg.service.line.mode,
                        )
                    }
                }
                if (route.walkingSeconds > 0)
                    Caption(
                        tr("À pied") +
                            " · " +
                            minutes(route.walkingSeconds.toLong()) +
                            " · " +
                            metres(route.walkingMetres),
                    )
                else if (route.legs.size == 1) Caption(tr("Trajet direct"))
                else
                    Caption(
                        tr("Correspondance") +
                            " · " +
                            route.legs.drop(1).joinToString(", ") { it.from.stop.pin },
                    )
            }
        }
    }
    OutlinedButton(onClick = model::back, modifier = Modifier.fillMaxWidth()) {
        Text(tr("Modifier le trajet"))
    }
}

@Composable
private fun WalkLink(model: NativeDashboard, route: Journey, index: Int) {
    val link = route.link(index, model.origin, model.to) ?: return
    val duration = route.paths[index]?.foot?.duration ?: link.next?.walk ?: route.walk
    ListRow(
        tr("À pied") + " · " + minutes(duration.toLong()),
        link.start.name + " → " + link.end.name,
        R.drawable.ht_footprints,
        onClick = { if (!model.busy) model.openWalk(link.start, link.end, link.next) },
    )
}

@Composable
internal fun RouteSheet(model: NativeDashboard) {
    val route = model.route ?: return
    Summary(model)
    Text(
        clock(route.leaveAt) +
            "  →  " +
            clock(route.arriveAt) +
            " · " +
            minutes(route.arriveAt - route.leaveAt),
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.Bold,
    )
    val deadline = model.accessTime
    if (model.arriveBy && deadline != null) {
        Text(
            tr("Arriver avant") + " " + clock(deadline),
            color =
                if (route.arriveAt > deadline) MaterialTheme.colorScheme.error
                else MaterialTheme.colorScheme.primary,
            fontWeight = FontWeight.Bold,
        )
    }
    Primary(
        if (model.routeIndex > 0) tr("Continuer") else tr("Démarrer"),
        icon = R.drawable.ht_navigation,
        enabled = !model.busy,
        onClick = model::continueRoute,
    )
    if (route.paths.values.any { it.google }) WalkingWarning()
    if (route.alerts.isNotEmpty()) AlertLink(model)
    route.legs.forEachIndexed { index, leg ->
        if (index < model.routeIndex) return@forEachIndexed
        if (index > 0) Section(tr("Correspondance"))
        if (route.transferAtRisk(index, model.margin))
            NoticeBox(tr("Correspondance incertaine. Vérifie ton trajet."), error = true)
        WalkLink(model, route, index)
        Surface(
            onClick = { model.openRun(leg.service.id, leg.start, leg) },
            color = MaterialTheme.colorScheme.surfaceContainerLow,
            shape = RoundedCornerShape(22.dp),
        ) {
            Column(
                Modifier.fillMaxWidth().padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    ServiceBadge(leg.service.label, leg.service.line.color, leg.service.line.mode)
                    Text(leg.service.destination, Modifier.weight(1f), fontWeight = FontWeight.Bold)
                    Symbol(R.drawable.ht_chevron_right, size = 18)
                }
                CallRow(leg.from, false, false)
                CallRow(leg.to, true, false)
            }
        }
    }
    WalkLink(model, route, route.legs.size)
    TextButton(
        onClick = {
            model.fit(route.legs.flatMap { it.path })
            model.sheet = Sheet.COMPACT
        },
    ) {
        Text(tr("Tout le trajet"))
    }
}

@Composable
internal fun WalkSheet(model: NativeDashboard) {
    val path = model.pedestrian ?: return
    Text(
        path.destination.name,
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.Bold,
    )
    Caption(minutes(path.foot.duration.toLong()) + " · " + metres(path.distance))
    val deadline =
        if (path.next != null) path.next.from.time.departure
        else model.accessTime.takeIf { model.arriveBy }
    if (deadline != null) {
        val leave = deadline - path.foot.duration
        NoticeBox(
            tr("Départ") + " · " + dateLabel(leave),
            tr("Arriver avant") + " " + clock(deadline),
            leave < now() - 60,
        )
    }
    Primary(tr("Démarrer la marche"), icon = R.drawable.ht_navigation, enabled = !model.busy) {
        model.startWalk(path)
    }
    if (path.google) WalkingWarning()
    path.foot.cues.forEach { cue ->
        ListRow(cue.text, metres(cue.offset.toInt()), R.drawable.ht_footprints)
    }
}

@Composable
internal fun CallRow(
    call: Call,
    arrival: Boolean,
    current: Boolean,
    onClick: (() -> Unit)? = null,
) {
    val time = call.time
    val stamp = if (arrival) time.arrival else time.departure
    val tint =
        when {
            time.cancelled -> MaterialTheme.colorScheme.error
            current -> MaterialTheme.colorScheme.primary
            else -> MaterialTheme.colorScheme.onSurface
        }
    Row(
        Modifier.fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            clock(stamp),
            fontWeight = FontWeight.Bold,
            style = MaterialTheme.typography.titleMedium,
            color = tint,
        )
        Box(
            Modifier.size(13.dp)
                .clip(CircleShape)
                .background(if (current) Sun else tint)
                .padding(3.dp)
                .background(if (current) Ink else MaterialTheme.colorScheme.surface, CircleShape),
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                call.stop.name,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = tint,
            )
            Caption(time.caption())
        }
        if (onClick != null) Symbol(R.drawable.ht_chevron_right, size = 17, tint = tint)
    }
}

@Composable
private fun WalkingWarning() {
    Caption(tr("Itinéraire à pied en version bêta. Certains trottoirs et chemins peuvent manquer."))
}
