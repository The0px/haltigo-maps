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
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.time.*
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

internal fun dateLabel(time: Long): String {
    val date = Instant.ofEpochSecond(time).atZone(belgium)
    return date.format(
        DateTimeFormatter.ofPattern("EEE d MMM · HH:mm", AppLanguages.phrases.locale),
    )
}

internal fun metres(length: Int) =
    if (length < 1000) "$length\u00a0m"
    else String.format(AppLanguages.phrases.locale, "%.1f\u00a0km", length / 1000.0)

@Composable
internal fun ScheduleChoices(
    arrival: Boolean,
    current: Long? = null,
    sample: String? = null,
    compact: Boolean = false,
    pick: (Boolean) -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val width = maxWidth.value / androidx.compose.ui.platform.LocalDensity.current.fontScale
        val short = compact || width < if (AppLanguages.phrases.language == "fr") 265f else 313f
        Row(
            Modifier.fillMaxWidth().height(IntrinsicSize.Min),
            horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
        ) {
            for (arrive in listOf(false, true)) {
                val active = arrive == arrival
                val shape =
                    if (arrive) RoundedCornerShape(6.dp, 23.dp, 23.dp, 6.dp)
                    else RoundedCornerShape(23.dp, 6.dp, 6.dp, 23.dp)
                ToggleButton(
                    checked = active,
                    onCheckedChange = { pick(arrive) },
                    shapes =
                        ToggleButtonShapes(
                            shape,
                            RoundedCornerShape(13.dp),
                            RoundedCornerShape(23.dp),
                        ),
                    modifier =
                        Modifier.weight(1f)
                            .fillMaxHeight()
                            .heightIn(min = if (compact) 48.dp else 56.dp),
                    colors =
                        ToggleButtonDefaults.colors(
                            containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                            contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            checkedContainerColor = MaterialTheme.colorScheme.secondaryContainer,
                            checkedContentColor = MaterialTheme.colorScheme.onSecondaryContainer,
                        ),
                    contentPadding =
                        PaddingValues(
                            horizontal = if (compact) 7.dp else if (width < 300f) 10.dp else 13.dp,
                            vertical = if (compact) 4.dp else 7.dp,
                        ),
                ) {
                    val label =
                        if (!arrive) tr("Départ")
                        else if (width < 208f || compact && width < 248f) tr("Arrivée")
                        else tr("Arriver avant")
                    val symbol = if (arrive) R.drawable.ht_flag else R.drawable.ht_clock_3
                    val time =
                        when {
                            active && arrive && sample != null -> sample
                            active && current != null && short ->
                                if (day(current) == day(now())) clock(current)
                                else travelDay(current) + " · " + clock(current)
                            active && current != null -> dateLabel(current)
                            active && !arrive -> tr("Maintenant")
                            short -> tr("Choisir")
                            else -> tr("Choisir l’heure")
                        }

                    if (compact) {
                        if (width >= 276f || active && current != null) {
                            Symbol(symbol, label = if (active) label else null, size = 16)
                            Spacer(Modifier.width(6.dp))
                        }
                        Text(
                            if (active) time else label,
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                        )
                    } else {
                        Column(
                            Modifier.fillMaxWidth(),
                            verticalArrangement =
                                Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                if (width >= 319f) Symbol(symbol, size = 16)
                                Text(label, style = MaterialTheme.typography.labelLarge)
                            }
                            Text(
                                time,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun WhenRow(
    model: NativeDashboard,
    allowArrival: Boolean = true,
    compact: Boolean = false,
) {
    var editing by androidx.compose.runtime.saveable.rememberSaveable { mutableIntStateOf(0) }
    var selected by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(false) }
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
        ScheduleChoices(arrival, current, compact = compact) {
            selected = it
            editing = 1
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
        PassengerAlert(
            onDismissRequest = close,
            title = { Text(head) },
            keyboardAction = {
                val focus = LocalFocusManager.current
                FilledTonalIconButton(onClick = { focus.clearFocus() }) {
                    Icon(Icons.Default.Done, tr("Continuer"))
                }
            },
            text = {
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val typing =
                        maxHeight < 228.dp &&
                            WindowInsets.ime.asPaddingValues().calculateBottomPadding() > 0.dp
                    val short = maxHeight < 260.dp
                    val scroller = rememberScrollState()
                    LaunchedEffect(typing) { scroller.scrollTo(0) }
                    Column(
                        Modifier.verticalScroll(scroller),
                        verticalArrangement = Arrangement.spacedBy(if (short) 4.dp else 10.dp),
                    ) {
                        if (!typing)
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
                        Box(
                            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            contentAlignment = Alignment.Center,
                        ) {
                            TimeInput(picker)
                        }
                        if (!typing && past)
                            Text(
                                tr("Choisis une heure à venir."),
                                color = MaterialTheme.colorScheme.error,
                            )
                        if (!typing)
                            TextButton(
                                onClick = {
                                    model.schedule(null, false)
                                    close()
                                },
                            ) {
                                Text(tr("Partir maintenant"))
                            }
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
        val confirm =
            @Composable {
                Button(onClick = { editing = 1 }, enabled = calendar.selectedDateMillis != null) {
                    Text(tr("Continuer"))
                }
            }
        val cancel = @Composable { TextButton(onClick = close) { Text(tr("Annuler")) } }
        val paneDialog = needsPaneDialog()
        val dates =
            @Composable {
                DatePicker(
                    calendar,
                    title = null,
                    headline = null,
                    showModeToggle = !paneDialog,
                )
            }
        if (paneDialog) {
            PassengerAlert(
                onDismissRequest = { editing = 1 },
                confirmButton = confirm,
                dismissButton = cancel,
                text = {
                    BoxWithConstraints(Modifier.fillMaxWidth()) {
                        // The fixed seven-column Material picker clips Sundays on
                        // a narrow screen. Keep a full-width day target instead.
                        if (maxWidth < 360.dp || maxHeight < 240.dp) {
                            DayList(calendar)
                        } else {
                            Column(Modifier.verticalScroll(rememberScrollState())) { dates() }
                        }
                    }
                },
            )
        } else
            DatePickerDialog(
                onDismissRequest = { editing = 1 },
                confirmButton = confirm,
                dismissButton = cancel,
            ) {
                dates()
            }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DayList(calendar: DatePickerState) {
    val locale = AppLanguages.phrases.locale
    val current = YearMonth.from(LocalDate.now(belgium))
    val shown =
        YearMonth.from(Instant.ofEpochMilli(calendar.displayedMonthMillis).atZone(ZoneOffset.UTC))
            .coerceAtLeast(current)
    val days =
        remember(shown) {
            (1..shown.lengthOfMonth()).map(shown::atDay).filter {
                calendar.selectableDates.isSelectableDate(it.toEpochDay() * 86400000L)
            }
        }
    fun shift(by: Long) {
        calendar.displayedMonthMillis = shown.plusMonths(by).atDay(1).toEpochDay() * 86400000L
    }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { shift(-1) }, enabled = shown > current) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, tr("Mois précédent"))
            }
            Text(
                shown.format(DateTimeFormatter.ofPattern("LLLL yyyy", locale)),
                modifier = Modifier.weight(1f).semantics { heading() },
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                style = MaterialTheme.typography.titleSmall,
            )
            IconButton(
                onClick = { shift(1) },
                enabled = shown.plusMonths(1).year in calendar.yearRange,
            ) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, tr("Mois suivant"))
            }
        }
        key(shown) {
            val selected = calendar.selectedDateMillis
            val start =
                days.indexOfFirst { it.toEpochDay() * 86400000L == selected }.coerceAtLeast(0)
            val formatter = remember(locale) { DateTimeFormatter.ofPattern("EEEE d MMM", locale) }
            LazyColumn(
                state = rememberLazyListState(start),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                itemsIndexed(days, key = { _, day -> day.toEpochDay() }) { index, day ->
                    val utc = day.toEpochDay() * 86400000L
                    val active = utc == selected
                    ListRow(
                        day.format(formatter),
                        chosen = active,
                        onClick = { calendar.selectedDateMillis = utc },
                        shape = rowShape(index, days.size),
                    ) {
                        RadioButton(selected = active, onClick = null)
                    }
                }
            }
        }
    }
}

@Composable
private fun RouteFields(model: NativeDashboard) {
    JourneyFields(
        if (model.useGPS) tr("Ma position") else model.origin?.name,
        model.to?.name,
        { model.choose(Pick.FROM) },
        { model.choose(Pick.TO) },
        model::swap,
        model::fromGPS,
    )
}

@Composable
internal fun JourneyFields(
    origin: String?,
    destination: String?,
    pickStart: (() -> Unit)?,
    pickEnd: (() -> Unit)?,
    swap: () -> Unit,
    locate: (() -> Unit)? = null,
) {
    val palette = MaterialTheme.colorScheme
    val scale = androidx.compose.ui.platform.LocalDensity.current.fontScale
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(26.dp),
        color = palette.surfaceContainerLow,
        border = BorderStroke(1.dp, palette.outlineVariant.copy(alpha = 0.6f)),
    ) {
        Row(
            Modifier.padding(start = 16.dp, end = 8.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            BoxWithConstraints(Modifier.weight(1f)) {
                val narrow =
                    maxWidth.value / scale <
                        if (AppLanguages.phrases.language == "fr") 218f else 245f
                Column(Modifier.fillMaxWidth()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        PlaceButton(
                            name = origin,
                            start = true,
                            modifier = Modifier.weight(1f),
                            onClick = pickStart,
                        )
                        if (locate != null && origin == null) {
                            FilledTonalButton(
                                onClick = locate,
                                modifier = if (narrow) Modifier.width(48.dp) else Modifier,
                                shapes = ButtonDefaults.shapes(),
                                colors =
                                    ButtonDefaults.filledTonalButtonColors(
                                        containerColor = palette.primaryContainer,
                                        contentColor = palette.onPrimaryContainer,
                                    ),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                            ) {
                                Symbol(
                                    R.drawable.ht_locate_fixed,
                                    size = 18,
                                    label = if (narrow) tr("Ma position") else null,
                                )
                                if (!narrow) {
                                    Spacer(Modifier.width(6.dp))
                                    Text(
                                        tr("Ma position"),
                                        style = MaterialTheme.typography.labelLarge,
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                            }
                        }
                    }
                    // The connector follows the actual divider, including for multi-line addresses.
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
                        HorizontalDivider(
                            Modifier.padding(start = 32.dp),
                            color = palette.outlineVariant,
                        )
                        androidx.compose.foundation.Canvas(Modifier.width(20.dp).height(1.dp)) {
                            for (i in 0..3) drawCircle(
                                color = palette.onSurfaceVariant.copy(alpha = 0.7f),
                                radius = 1.5.dp.toPx(),
                                center = center.copy(y = center.y + (i - 1.5f) * 6.dp.toPx()),
                            )
                        }
                    }
                    PlaceButton(
                        name = destination,
                        start = false,
                        modifier = Modifier.fillMaxWidth(),
                        onClick = pickEnd,
                    )
                }
            }
            FilledIconButton(
                onClick = swap,
                colors =
                    IconButtonDefaults.filledIconButtonColors(
                        containerColor = palette.onSurface,
                        contentColor = palette.surface,
                    ),
                shapes = IconButtonDefaults.shapes(),
            ) {
                Symbol(R.drawable.ht_arrow_down_up, label = tr("Inverser"), size = 20)
            }
        }
    }
}

@Composable
private fun PlaceButton(name: String?, start: Boolean, modifier: Modifier, onClick: (() -> Unit)?) {
    val palette = MaterialTheme.colorScheme
    val caption = tr(if (start) "Départ" else "Destination")
    Row(
        modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(16.dp))
            .then(
                if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick)
                else Modifier,
            )
            .semantics { if (name != null) contentDescription = caption }
            .padding(vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (start)
            Box(Modifier.size(20.dp), contentAlignment = Alignment.Center) {
                Box(
                    Modifier.size(14.dp)
                        .background(palette.surface, CircleShape)
                        .border(2.dp, palette.primary, CircleShape),
                )
            }
        else Symbol(R.drawable.ht_map_pin, size = 20, tint = palette.onSurface)
        Text(
            name ?: if (start) tr("Départ") else tr("Où vas-tu ?"),
            color = if (name == null) palette.onSurfaceVariant else palette.onSurface,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = if (name == null) FontWeight.Medium else FontWeight.SemiBold,
            maxLines = 2,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
        )
    }
}

@Composable
internal fun PlannerSheet(model: NativeDashboard, short: Boolean = false) {
    val from = model.origin
    val to = model.to
    val enabled = !model.busy && model.pendingMetro == null
    PassengerColumns(
        if (short) 5.dp else 10.dp,
        first = {
            RouteFields(model)
            if (model.useGPS && from == null) Caption(tr("Recherche du signal GPS…"))
            WhenRow(model, compact = short)
            Primary(
                tr("Calculer l’itinéraire"),
                icon = R.drawable.ht_route,
                enabled = enabled,
                onClick = {
                    when {
                        from == null -> model.choose(Pick.FROM)
                        to == null -> model.choose(Pick.TO)
                        else -> model.planRoutes()
                    }
                },
            )
            if (model.offersDirectWalk)
                FilledTonalButton(
                    onClick = { model.openWalk() },
                    enabled = enabled,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp),
                ) {
                    Symbol(R.drawable.ht_footprints)
                    Spacer(Modifier.width(8.dp))
                    Text(tr("Tout à pied"))
                }
        },
    ) {
        FiltersSheet(model, inline = true)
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

internal fun travelDay(time: Long, today: LocalDate = day(now())): String {
    val date = day(time)
    return when (date) {
        today -> tr("Aujourd’hui")
        today.plusDays(1) -> tr("Demain")
        else -> date.format(DateTimeFormatter.ofPattern("EEE d MMM", AppLanguages.phrases.locale))
    }
}

@Composable
private fun JourneyTimes(route: Journey, opens: Boolean = false) {
    val start = route.leaveAt
    val end = route.arriveAt
    val palette = MaterialTheme.colorScheme
    val whenLabel =
        if (day(start) == day(end)) travelDay(start) else travelDay(start) + " → " + travelDay(end)
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(
            whenLabel,
            style = MaterialTheme.typography.labelLarge,
            color = palette.primary,
            fontWeight = FontWeight.SemiBold,
        )
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(9.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Text(
                clock(start) + "  →  " + clock(end),
                Modifier.align(Alignment.CenterVertically),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
            )
            Row(
                Modifier.weight(1f).align(Alignment.CenterVertically),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    journeyDuration(end - start),
                    Modifier.background(palette.secondaryContainer, RoundedCornerShape(14.dp))
                        .padding(horizontal = 11.dp, vertical = 6.dp),
                    color = palette.onSecondaryContainer,
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.Bold,
                )
                if (opens) Symbol(R.drawable.ht_chevron_right, size = 18)
            }
        }
    }
}

@Composable
internal fun ResultsSheet(model: NativeDashboard) {
    PassengerColumns(
        10.dp,
        first = {
            Summary(model)
            WhenRow(model)
        },
    ) {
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
                    JourneyTimes(route, opens = true)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(9.dp),
                        verticalArrangement = Arrangement.spacedBy(5.dp),
                        itemVerticalAlignment = Alignment.CenterVertically,
                    ) {
                        route.legs.forEach { leg ->
                            ServiceBadge(
                                leg.service.label,
                                leg.service.line.color,
                                leg.service.line.mode,
                            )
                            if (route.legs.size == 1)
                                Text(
                                    leg.service.destination,
                                    Modifier.weight(1f),
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold,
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
}

@Composable
private fun WalkLink(model: NativeDashboard, route: Journey, index: Int) {
    val link = route.link(index, model.origin, model.to) ?: return
    val duration = route.paths[index]?.foot?.duration ?: link.next?.walk ?: route.walk
    val length = route.paths[index]?.distance ?: link.next?.metres ?: route.metres
    ListRow(
        tr("À pied") + " · " + minutes(duration.toLong()) + " · " + metres(length),
        link.start.name + " → " + link.end.name,
        R.drawable.ht_footprints,
        onClick = { if (!model.busy) model.openWalk(link) },
    )
}

@Composable
internal fun RouteSheet(model: NativeDashboard) {
    val route = model.route ?: return
    PassengerColumns(
        10.dp,
        first = {
            Summary(model)
            JourneyTimes(route)
            val deadline = model.accessTime
            if (model.arriveBy && deadline != null) {
                val gap = deadline - route.arriveAt
                val label =
                    when {
                        gap < 0L -> minutes(-gap) + " " + tr("de retard")
                        gap < 60L -> tr("Aucune marge à l’arrivée")
                        else -> minutes(gap / 60 * 60) + " " + tr("d’avance")
                    }
                val palette = MaterialTheme.colorScheme
                Text(
                    tr("Arriver avant") + " " + clock(deadline) + " · " + label,
                    Modifier.fillMaxWidth()
                        .background(
                            if (gap < 0) palette.errorContainer else palette.tertiaryContainer,
                            RoundedCornerShape(18.dp),
                        )
                        .padding(14.dp),
                    color = if (gap < 0) palette.onErrorContainer else palette.onTertiaryContainer,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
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
        },
    ) {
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
                        ServiceBadge(
                            leg.service.label,
                            leg.service.line.color,
                            leg.service.line.mode,
                        )
                        Text(
                            leg.service.destination,
                            Modifier.weight(1f),
                            fontWeight = FontWeight.Bold,
                        )
                        Symbol(R.drawable.ht_chevron_right, size = 18)
                    }
                    val ink = serviceColor(leg.service.line.color)
                    Column {
                        CallRow(leg.from, false, false, line = ink)
                        CallRow(leg.to, true, false, line = ink)
                    }
                }
            }
        }
        WalkLink(model, route, route.legs.size)
        TextButton(
            onClick = {
                model.fit(route.overview(0, model.origin, model.to))
                model.sheet = Sheet.COMPACT
            },
        ) {
            Text(tr("Tout le trajet"))
        }
    }
}

internal val Cue.icon: Int
    get() =
        when (direction) {
            "left" -> R.drawable.ht_corner_up_left
            "right" -> R.drawable.ht_corner_up_right
            "slight left" -> R.drawable.ht_arrow_up_left
            "slight right" -> R.drawable.ht_arrow_up_right
            "sharp left" -> R.drawable.ht_corner_left_down
            "sharp right" -> R.drawable.ht_corner_right_down
            "straight" -> R.drawable.ht_arrow_up
            "roundabout" -> R.drawable.ht_rotate_cw
            "uturn" -> R.drawable.ht_undo_2
            "end" -> R.drawable.ht_flag
            else -> R.drawable.ht_footprints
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
    val deadline = model.accessTime.takeIf { model.arriveBy }
    val start = path.plannedStart ?: deadline?.minus(path.foot.duration)
    if (start != null) {
        val arrival = start + path.foot.duration
        NoticeBox(
            tr("Départ") + " · " + dateLabel(start),
            if (path.plannedStart != null) tr("Arrivée") + " · " + clock(arrival)
            else tr("Arriver avant") + " " + clock(arrival),
            start < now() - 60 ||
                arrival > (path.next?.from?.time?.departure ?: deadline ?: Long.MAX_VALUE),
        )
    }
    Primary(tr("Démarrer la marche"), icon = R.drawable.ht_navigation, enabled = !model.busy) {
        model.startWalk(path)
    }
    if (path.google) WalkingWarning()
    path.foot.cues.forEachIndexed { index, cue ->
        ListRow(
            cue.text,
            if (index == 0) tr("Départ") else metres(cue.offset.roundToInt()),
            cue.icon,
        )
    }
}

@Composable
internal fun CallRow(
    call: Call,
    arrival: Boolean,
    current: Boolean,
    line: Color,
    first: Boolean = !arrival,
    passed: Boolean = false,
    liveTime: Long? = null,
    onClick: (() -> Unit)? = null,
) {
    val time = call.time
    val extra = liveTime?.let { time.forecastDelay(it, !arrival) } ?: 0L
    val stamp = (if (arrival) time.arrival else time.departure) + extra
    val colors = MaterialTheme.colorScheme
    val tint =
        when {
            time.cancelled -> colors.error
            current -> colors.primary
            passed -> colors.onSurfaceVariant
            else -> colors.onSurface
        }
    val rail = if (passed) colors.outlineVariant else line
    val active = onClick != null
    Row(
        Modifier.fillMaxWidth()
            .then(
                if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick)
                else Modifier,
            )
            .drawBehind {
                val x = if (active) 11.dp.toPx() else 6.5.dp.toPx()
                val gap = if (active) (panelSpacing / 2 + 0.5.dp).toPx() else 0f
                if (!first)
                    drawLine(
                        if (current) colors.outlineVariant else rail,
                        Offset(x, -gap),
                        Offset(x, center.y),
                        strokeWidth = 3.dp.toPx(),
                    )
                if (!arrival)
                    drawLine(
                        rail,
                        Offset(x, center.y),
                        Offset(x, size.height + gap),
                        strokeWidth = 3.dp.toPx(),
                    )
                val point = Offset(x, center.y)
                if (current) drawCircle(Sun, 11.dp.toPx(), point)
                drawCircle(if (current) Ink else rail, 6.5.dp.toPx(), point)
                drawCircle(if (current) Sun else colors.surface, 3.5.dp.toPx(), point)
            }
            .heightIn(min = if (active) 54.dp else 0.dp)
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Spacer(Modifier.width(if (active) 22.dp else 13.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                call.stop.name,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = if (passed) FontWeight.Medium else FontWeight.Bold,
                color = tint,
            )
            if (
                time.platform.isNotBlank() ||
                    time.minutesLate(!arrival) > 0 ||
                    time.estimated ||
                    time.cancelled ||
                    time.status == "updated" ||
                    liveTime?.let { time.traffic(it, !arrival) } != null ||
                    current
            )
                Caption(time.caption(liveTime ?: now(), !arrival))
        }
        Text(
            displayTime(stamp, time.estimated || extra > 0),
            fontWeight = if (passed) FontWeight.Medium else FontWeight.Bold,
            style = MaterialTheme.typography.titleSmall,
            color = tint,
        )
        if (active) Symbol(R.drawable.ht_chevron_right, size = 17, tint = tint)
    }
}

@Composable
private fun WalkingWarning() {
    Caption(tr("Itinéraire à pied en version bêta. Certains trottoirs et chemins peuvent manquer."))
}
