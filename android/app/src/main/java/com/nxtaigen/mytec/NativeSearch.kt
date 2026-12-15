package com.nxtaigen.mytec

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.*
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.graphics.toColorInt

internal val panelGap = Arrangement.spacedBy(9.dp)
internal val panelContent = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 22.dp)

@Composable
internal fun StopRow(
    place: Place,
    pick: () -> Unit,
    nearby: Boolean = false,
    metresAway: Int? = null,
    shape: RoundedCornerShape = RoundedCornerShape(22.dp),
    trailing: (@Composable () -> Unit)? = null,
) {
    val agency = place.operator?.let { agencyName(it) }
    val modes = place.modes.joinToString(", ") { modeTitle(it) }
    val detail =
        listOfNotNull(
                agency,
                modes.takeIf { it.isNotBlank() },
                place.hint,
                metresAway?.let(::metres),
            )
            .joinToString(" · ")
    ListRow(
        if (nearby) place.pin else place.name,
        detail,
        iconFor(place.modes.firstOrNull()),
        onClick = pick,
        shape = shape,
        trailing = trailing,
    )
}

@Composable
internal fun SearchSheet(model: NativeDashboard) {
    val input = model.searchText
    val matches = model.matches
    val field = model.selection
    val focus = remember { FocusRequester() }
    val keyboard = LocalFocusManager.current
    LaunchedEffect(field) {
        if (field == Pick.TO || field == Pick.FROM || field == Pick.LINE) focus.requestFocus()
    }
    val stops = if (input.isBlank()) model.area.stops else matches.stops
    val list = remember(stops, model.center) { stops.distinctBy { it.id }.take(18) }
    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(
            input,
            model::lookup,
            Modifier.padding(horizontal = 18.dp, vertical = 5.dp)
                .fillMaxWidth()
                .focusRequester(focus),
            singleLine = true,
            shape = RoundedCornerShape(22.dp),
            placeholder = {
                Text(
                    when (field) {
                        Pick.LINE -> tr("Numéro de ligne")
                        Pick.TIMETABLE -> tr("Gare, arrêt ou ligne")
                        else -> tr("Gare, arrêt ou adresse")
                    },
                )
            },
            leadingIcon = { Icon(Icons.Default.Search, null) },
            trailingIcon =
                if (input.isNotEmpty()) {
                    {
                        IconButton(onClick = { model.lookup("") }) {
                            Icon(Icons.Default.Clear, tr("Effacer"))
                        }
                    }
                } else null,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { keyboard.clearFocus() }),
        )
        key(field, input) {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = panelContent,
                verticalArrangement = panelGap,
            ) {
                if (field == Pick.FROM && input.isBlank())
                    item("gps", "gps") {
                        ListRow(
                            tr("Ma position"),
                            icon = R.drawable.ht_locate_fixed,
                            onClick = model::fromGPS,
                        )
                    }
                if (input.isBlank() && field != Pick.LINE && model.stars.isNotEmpty()) {
                    item("favorites", "heading") { Section(tr("Favoris")) }
                    items(model.stars, key = { "star-" + it.id }, contentType = { "station" }) {
                        place ->
                        StopRow(place, { model.pick(place) }) { StarButton(model, place) }
                    }
                }
                val first =
                    if (
                        input.isNotBlank() &&
                            field == Pick.TIMETABLE &&
                            matches.lines.none { it.name.equals(input.trim(), ignoreCase = true) }
                    )
                        4
                    else 0
                items(
                    list.take(first),
                    key = { "station-" + it.id },
                    contentType = { "station" },
                ) { place ->
                    StopRow(place, { model.pick(place) })
                }
                if (field == Pick.LINE || field == Pick.TIMETABLE) {
                    items(
                        matches.lines.distinctBy { it.id },
                        key = { "line-" + it.id },
                        contentType = { "line" },
                    ) { line ->
                        LineRow(line, label = line.title, onClick = { model.selectLine(line) })
                    }
                }
                if (field != Pick.LINE) {
                    if (input.isBlank())
                        item("stops", "heading") { Section(tr("Arrêts à proximité")) }
                    val others = list.drop(first)
                    val priority = if (matches.addresses.isEmpty()) others.size else 3
                    items(
                        others.take(priority),
                        key = { "near-" + it.id },
                        contentType = { "station" },
                    ) { place ->
                        StopRow(place, { model.pick(place) })
                    }
                    items(
                        matches.addresses.distinctBy { it.id },
                        key = { "address-" + it.id },
                        contentType = { "address" },
                    ) { place ->
                        StopRow(place, { model.pick(place) })
                    }
                    items(
                        others.drop(priority),
                        key = { "extra-" + it.id },
                        contentType = { "station" },
                    ) { place ->
                        StopRow(place, { model.pick(place) })
                    }
                }
                if (
                    input.isNotBlank() &&
                        !model.busy &&
                        model.problem == null &&
                        (field == Pick.LINE || list.isEmpty()) &&
                        matches.addresses.isEmpty() &&
                        (field !in listOf(Pick.TIMETABLE, Pick.LINE) || matches.lines.isEmpty())
                ) {
                    item("none", "empty") { Caption(tr("Aucun résultat")) }
                }
            }
        }
    }
}

@Composable
internal fun LineRow(
    line: Line,
    label: String,
    badge: String = line.name,
    detail: String = agencyName(line.operator),
    time: Long? = null,
    cancelled: Boolean = false,
    onClick: () -> Unit,
) {
    Surface(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).clickable(onClick = onClick),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Row(
            Modifier.padding(13.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(11.dp),
        ) {
            ServiceBadge(badge, line.color, line.mode)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    label,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    detail,
                    style = MaterialTheme.typography.labelMedium,
                    color =
                        if (cancelled) MaterialTheme.colorScheme.error
                        else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (time != null)
                Text(
                    clock(time),
                    fontWeight = FontWeight.Bold,
                    style = MaterialTheme.typography.titleMedium,
                )
            else
                Symbol(
                    R.drawable.ht_chevron_right,
                    size = 18,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
        }
    }
}

internal fun ServiceTime.caption() =
    listOfNotNull(
            platform.takeIf { it.isNotBlank() }?.let { tr("Voie {0}", it) },
            quality,
        )
        .joinToString(" · ")

@Composable
internal fun BoardSheet(model: NativeDashboard) {
    val board = model.board
    val current = model.selectedStop
    val rows = board?.departures.orEmpty()
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = panelContent,
        verticalArrangement = panelGap,
    ) {
        if (current != null)
            item("station", "actions") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilledTonalButton(
                        onClick = { model.chooseFrom(current) },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(tr("D’ici"))
                    }
                    FilledTonalButton(
                        onClick = { model.chooseTo(current) },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(tr("Vers ici"))
                    }
                }
            }
        item("at", "time") { WhenRow(model, allowArrival = false) }
        if (model.filter != MapFilter())
            item("filter", "filter") {
                ListRow(
                    model.filter.label(),
                    icon = R.drawable.ht_sliders_horizontal,
                    onClick = { model.show(Page.FILTERS) },
                )
            }
        if (board?.offline == true)
            item("offline", "note") {
                NoticeBox(tr("Hors connexion"), tr("Horaires prévus uniquement"))
            }
        if (rows.isEmpty() && !model.busy)
            item("empty", "empty") {
                if (model.problem == null) Caption(tr("Aucun départ pour cette sélection."))
                OutlinedButton(onClick = { model.reloadBoard(true) }) { Text(tr("Réessayer")) }
            }
        items(rows, key = { it.service.id.id + "-" + it.index }, contentType = { "departure" }) {
            row ->
            LineRow(
                row.service.line,
                row.service.destination,
                row.service.label,
                row.time.caption(),
                row.time.departure,
                row.time.cancelled,
            ) {
                if (board?.offline == true) model.activity.toast(tr("Horaires prévus uniquement"))
                else model.openRun(row.service.id, row.index)
            }
        }
        if (!board?.alerts.isNullOrEmpty()) item("alerts", "note") { AlertLink(model) }
        if (!board?.nearby.isNullOrEmpty()) {
            item("near", "heading") { Section(tr("Autres arrêts")) }
            items(
                board?.nearby.orEmpty().distinctBy { it.id },
                key = { "other-" + it.id },
                contentType = { "station" },
            ) { item ->
                StopRow(item, { model.openBoard(item) })
            }
        }
    }
}

@Composable
internal fun LineSheet(model: NativeDashboard) {
    val item = model.line ?: return
    val branch = item.variants.getOrNull(model.branch)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = panelContent,
        verticalArrangement = panelGap,
    ) {
        item("name", "agency") { Caption(agencyName(item.line.operator) + " · " + item.line.title) }
        item("apply", "primary") {
            Primary(tr("Choisir cette ligne"), icon = iconFor(item.line.mode)) {
                model.applyLine(item.line)
            }
        }
        if (item.alerts.isNotEmpty()) item("alerts", "note") { AlertLink(model) }
        itemsIndexed(
            item.variants,
            key = { n, b -> "dest-" + n + "-" + b.id.id },
            contentType = { _, _ -> "direction" },
        ) { i, other ->
            ListRow(
                other.name,
                chosen = i == model.branch,
                onClick = {
                    model.branch = i
                    model.fit(other.path)
                },
            )
        }
        if (branch != null) {
            item("show", "action") {
                OutlinedButton(
                    onClick = { model.openRun(branch.id) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(tr("Voir le trajet"))
                }
            }
            itemsIndexed(
                branch.stops,
                key = { i, p -> "stop-" + i + "-" + p.id },
                contentType = { _, _ -> "station" },
            ) { _, place ->
                StopRow(place, { model.openBoard(place) })
            }
        }
    }
}

@Composable
internal fun FavoritesSheet(model: NativeDashboard) {
    if (model.stars.isEmpty()) Caption(tr("Ajoute un arrêt à tes favoris avec l’étoile."))
    model.stars.forEach { place ->
        StopRow(place, { model.openBoard(place) }) { StarButton(model, place) }
    }
    Primary(tr("Horaires"), icon = R.drawable.ht_clock_3) { model.choose(Pick.TIMETABLE) }
}

@Composable
internal fun AlertLink(model: NativeDashboard) {
    ListRow(tr("Perturbations"), icon = R.drawable.ht_bell, onClick = { model.show(Page.ALERTS) })
}

@Composable
internal fun AlertsSheet(model: NativeDashboard) {
    val alerts = model.alerts
    if (alerts.isEmpty())
        Caption(if (model.offline) tr("Hors connexion") else tr("Aucune perturbation signalée"))
    alerts.forEach { a ->
        ListRow(a.title, a.detail.takeUnless { it == a.title }, R.drawable.ht_bell)
    }
}

@Composable
internal fun FiltersSheet(model: NativeDashboard) {
    val f = model.filter
    Section(tr("Réseau"))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf(
                "sncb" to 0xff1166b1,
                "tec" to 0xffd8352c,
                "stib" to 0xff1984c0,
                "delijn" to 0xffe6ad04,
            )
            .forEach { (key, dot) ->
                FilterChip(
                    selected = f.operator == key,
                    onClick = { model.chooseFilter(f.operator(key)) },
                    label = { Text(agencyName(key), fontWeight = FontWeight.Bold) },
                    shape = CircleShape,
                    leadingIcon = {
                        Box(Modifier.size(10.dp).clip(CircleShape).background(Color(dot)))
                    },
                )
            }
    }
    Section(tr("Transport"))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf("train", "bus", "tram", "metro").forEach { value ->
            FilterChip(
                selected = f.mode == value,
                onClick = { model.chooseFilter(f.mode(value)) },
                shape = CircleShape,
                label = { Text(modeTitle(value)) },
                leadingIcon = { Symbol(iconFor(value), size = 17) },
            )
        }
    }
    if (
        model.city.id == "charleroi" &&
            (f.operator == null || f.operator == "tec") &&
            (f.mode == null || f.mode == "metro")
    ) {
        Section(tr("Métro léger de Charleroi"))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            listOf("M2" to "#00895E", "M3" to "#FFA320", "M4" to "#1762DE").forEach { (name, color)
                ->
                val selected = f.line?.name == name
                FilterChip(
                    selected = selected,
                    modifier = Modifier.weight(1f),
                    onClick = {
                        if (!selected) model.pickMetro(name)
                        else model.chooseFilter(f.copy(line = null))
                    },
                    shape = RoundedCornerShape(14.dp),
                    label = { Text(name, fontWeight = FontWeight.Bold) },
                    leadingIcon =
                        if (selected) {
                            { Icon(Icons.Default.Check, null, Modifier.size(16.dp)) }
                        } else null,
                    colors =
                        FilterChipDefaults.filterChipColors(
                            labelColor =
                                if (name == "M3") MaterialTheme.colorScheme.secondary
                                else if (isSystemInDarkTheme()) MaterialTheme.colorScheme.primary
                                else Color(color.toColorInt()),
                        ),
                )
            }
        }
    }
    ListRow(
        f.line?.name ?: tr("Choisir une ligne"),
        f.line?.title,
        R.drawable.ht_list_filter,
        onClick = { model.choose(Pick.LINE) },
    )
    Primary(tr("Appliquer"), enabled = !model.busy, onClick = model::back)
    if (f != MapFilter())
        TextButton(
            onClick = { model.chooseFilter(MapFilter()) },
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(tr("Tout afficher"))
        }
}
