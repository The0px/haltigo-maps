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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp

internal val panelSpacing = 9.dp
internal val panelGap = Arrangement.spacedBy(panelSpacing)
internal val panelContent = PaddingValues(start = 18.dp, end = 18.dp, top = 6.dp, bottom = 22.dp)

@Composable
internal fun StopRow(
    place: Place,
    pick: () -> Unit,
    nearby: Boolean = false,
    metresAway: Int? = null,
    shape: ListItemShapes = rowShape(0, 1),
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
internal fun SearchSheet(model: NativeDashboard, inline: Boolean) {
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
    // The IME can leave less than 90 dp of height in landscape. Keep the
    // same input node (and focus) while moving the results beside it.
    Layout(
        modifier = Modifier.fillMaxSize(),
        content = {
            val scheme = MaterialTheme.colorScheme
            TextField(
                input,
                model::lookup,
                Modifier.padding(
                        horizontal = if (inline) 8.dp else 18.dp,
                        vertical = if (inline) 0.dp else 5.dp,
                    )
                    .fillMaxWidth()
                    .focusRequester(focus),
                singleLine = true,
                shape = CircleShape,
                colors =
                    TextFieldDefaults.colors(
                        focusedIndicatorColor = Color.Transparent,
                        unfocusedIndicatorColor = Color.Transparent,
                        focusedContainerColor = scheme.surfaceContainerHigh,
                        unfocusedContainerColor = scheme.surfaceContainerLow,
                    ),
                placeholder = {
                    Text(
                        when (field) {
                            Pick.LINE -> tr("Numéro de ligne")
                            Pick.TIMETABLE -> tr("Gare, arrêt ou ligne")
                            else -> tr("Gare, arrêt ou adresse")
                        },
                        maxLines = if (inline) 1 else 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
                leadingIcon = {
                    if (inline)
                        IconButton(onClick = model::back) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Retour"))
                        }
                    else Icon(Icons.Default.Search, null)
                },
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
                    contentPadding = if (inline) PaddingValues(horizontal = 6.dp) else panelContent,
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    if (inline)
                        model.problem?.let { problem ->
                            item("problem", "status") { Caption(problem) }
                        }
                    if (field == Pick.TIMETABLE && model.filter != MapFilter()) {
                        item("filter", "status") {
                            Row(
                                Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    model.filter.label(),
                                    Modifier.weight(1f),
                                    style = MaterialTheme.typography.labelLarge,
                                )
                                TextButton(
                                    onClick = {
                                        model.chooseFilter(MapFilter())
                                        model.lookup(input)
                                    },
                                ) {
                                    Text(tr("Tout afficher"))
                                }
                            }
                        }
                    }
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
                        itemsIndexed(
                            model.stars,
                            key = { _, p -> "star-" + p.id },
                            contentType = { _, _ -> "station" },
                        ) { index, place ->
                            StopRow(
                                place,
                                { model.pick(place) },
                                shape = rowShape(index, model.stars.size),
                            ) {
                                StarButton(model, place)
                            }
                        }
                    }
                    val first =
                        if (
                            input.isNotBlank() &&
                                field == Pick.TIMETABLE &&
                                matches.lines.none {
                                    it.name.equals(input.trim(), ignoreCase = true)
                                }
                        )
                            4
                        else 0
                    fun LazyListScope.results(places: List<Place>, group: String) {
                        itemsIndexed(
                            places,
                            key = { _, place -> group + place.id },
                            contentType = { _, _ -> "station" },
                        ) { index, place ->
                            StopRow(
                                place,
                                { model.pick(place) },
                                shape = rowShape(index, places.size),
                            )
                        }
                    }
                    results(list.take(first), "station-")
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
                        if (input.isBlank() && !inline)
                            item("stops", "heading") { Section(tr("Arrêts à proximité")) }
                        val others = list.drop(first)
                        val priority = if (matches.addresses.isEmpty()) others.size else 3
                        results(others.take(priority), "near-")
                        results(matches.addresses.distinctBy { it.id }, "address-")
                        results(others.drop(priority), "extra-")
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
        },
    ) { elements, limits ->
        val width = limits.maxWidth
        val height = limits.maxHeight
        val across = inline && width >= 480.dp.roundToPx()
        val fieldWidth = if (across) (width * .46f).toInt() else width
        val inputBox = elements[0].measure(Constraints(maxWidth = fieldWidth, maxHeight = height))
        val x = if (across) fieldWidth else 0
        // A soft keyboard can leave just the field on a cover screen.
        // Never show a clipped first suggestion. IME Search reveals the list.
        val y =
            when {
                across -> 0
                inline && height - inputBox.height < 48.dp.roundToPx() -> height
                else -> inputBox.height
            }
        val results = elements[1].measure(Constraints.fixed(width - x, height - y))
        layout(width, height) {
            inputBox.placeRelative(0, if (across) (height - inputBox.height) / 2 else 0)
            results.placeRelative(x, y)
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
    approximate: Boolean = false,
    onClick: () -> Unit,
) {
    Surface(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).clickable(onClick = onClick),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth().padding(13.dp)) {
            val stacked =
                maxWidth.value / LocalDensity.current.fontScale <
                    (238 + (badge.length - 3).coerceAtLeast(0) * 9)
            val direction: @Composable (Modifier) -> Unit = { modifier ->
                Column(modifier, verticalArrangement = Arrangement.spacedBy(3.dp)) {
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
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(11.dp),
                ) {
                    Box(if (stacked) Modifier.weight(1f) else Modifier) {
                        ServiceBadge(badge, line.color, line.mode)
                    }
                    if (!stacked) direction(Modifier.weight(1f))
                    if (time != null)
                        Text(
                            displayTime(time, approximate),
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
                if (stacked) direction(Modifier.fillMaxWidth())
            }
        }
    }
}

internal fun displayTime(time: Long, approximate: Boolean) =
    if (approximate) "≈ " + clock(time) else clock(time)

internal fun ServiceTime.caption(at: Long = now(), departing: Boolean = true) =
    listOfNotNull(
            platform.takeIf { it.isNotBlank() }?.let { tr("Voie {0}", it) },
            traffic(at, departing)?.label() ?: quality(departing),
        )
        .joinToString(" · ")

@Composable
internal fun BoardSheet(model: NativeDashboard) {
    val board = model.board
    val current = model.selectedStop
    val rows =
        board?.departures.orEmpty().filter {
            it.time.road == null || it.time.passage(model.time, departing = true) != null
        }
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
            val extra = row.time.forecastDelay(model.time)
            LineRow(
                row.service.line,
                row.service.destination,
                row.service.label,
                row.time.caption(model.time),
                row.time.departure + extra,
                row.time.cancelled,
                approximate = row.time.estimated || extra > 0,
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
    // Update the star in place so a second tap always undoes the same
    // action. Regroup the rows next time the passenger opens Favorites.
    val starred = remember(model) { model.stars }
    val nearby =
        remember(model.area.stops, starred) {
            val saved = starred.map { it.id }.toSet()
            model.area.stops.distinctBy { it.id }.filterNot { it.id in saved }.take(5)
        }
    if (starred.isEmpty()) {
        Surface(
            color = MaterialTheme.colorScheme.secondaryContainer,
            shape = RoundedCornerShape(26.dp),
        ) {
            Row(
                Modifier.fillMaxWidth().padding(18.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier.size(48.dp).background(Sun, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    if (model.stars.isEmpty()) Symbol(R.drawable.ht_star, size = 28, tint = Ink)
                    else Icon(Icons.Default.Star, null, Modifier.size(28.dp), tint = Ink)
                }
                // Keep both translations measured so the star stays put when
                // the instruction wraps but the confirmation fits on one line.
                Box(contentAlignment = Alignment.CenterStart) {
                    val empty = model.stars.isEmpty()
                    val hidden = Modifier.alpha(0f).clearAndSetSemantics {}
                    Text(
                        tr("Ajoute un arrêt à tes favoris avec l’étoile."),
                        modifier = if (empty) Modifier else hidden,
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Text(
                        tr("Ajouté aux favoris"),
                        modifier = if (empty) hidden else Modifier,
                        style = MaterialTheme.typography.titleMedium,
                    )
                }
            }
        }
    }
    FilledTonalButton(
        onClick = { model.openTab(Page.SEARCH) },
        shapes = ButtonDefaults.shapes(),
    ) {
        Icon(Icons.Default.Search, null, Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(tr("Chercher un arrêt"))
    }
    if (starred.isNotEmpty()) FavoriteStops(model, starred)
    if (nearby.isNotEmpty()) {
        Section(tr("Arrêts à proximité"))
        FavoriteStops(model, nearby)
    }
}

@Composable
private fun FavoriteStops(model: NativeDashboard, places: List<Place>) {
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        places.forEachIndexed { index, place ->
            StopRow(place, { model.openBoard(place) }, shape = rowShape(index, places.size)) {
                StarButton(model, place)
            }
        }
    }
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
internal fun ApplyFilters(
    model: NativeDashboard,
    modifier: Modifier = Modifier,
    inHeader: Boolean = false,
) {
    val enabled = model.pendingMetro == null && !model.busy
    if (inHeader) {
        FilledIconButton(
            onClick = model::back,
            modifier = modifier.size(48.dp),
            enabled = enabled,
            colors =
                IconButtonDefaults.filledIconButtonColors(containerColor = Sun, contentColor = Ink),
        ) {
            Icon(Icons.Default.Check, tr("Appliquer"))
        }
    } else
        Primary(
            tr("Appliquer"),
            modifier = modifier,
            enabled = enabled,
            onClick = model::back,
        )
}

internal fun metroTone(key: String) =
    when (key) {
        "M2" -> Color(0xff008657)
        "M3" -> Color(0xffffa31a)
        "M4" -> Color(0xff0666da)
        else -> null
    }

@Composable
internal fun MetroChoices(name: String, onPick: (String) -> Unit) =
    ChoiceStrip(
        listOf("" to tr("Toutes")) + charleroiLines.map { it to it },
        name,
        allowClear = true,
        lineTint = ::metroTone,
        onPick = onPick,
    )

@Composable
internal fun FiltersSheet(model: NativeDashboard, inline: Boolean = false) {
    val f = model.filter
    val hasLinePicker =
        model.city.id == "charleroi" &&
            (f.operator == null || f.operator == "tec") &&
            (f.mode == null || f.mode == "metro")
    val filtered = f != MapFilter() || model.pendingMetro != null
    val palette = MaterialTheme.colorScheme
    val networks =
        remember(model.language) {
            listOf("sncb", "tec", "stib", "delijn").map { it to agencyName(it) }
        }
    val modes =
        remember(model.language) {
            listOf("train", "bus", "tram", "metro").map { it to modeTitle(it) }
        }
    PassengerColumns(
        8.dp,
        allowSplit = !inline,
        first = { split ->
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    tr(if (inline) "Transports" else "Réseau"),
                    modifier = Modifier.weight(1f).semantics { heading() },
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
                if (filtered)
                    TextButton(
                        onClick = { model.chooseFilter(MapFilter()) },
                        contentPadding = PaddingValues(horizontal = 4.dp),
                    ) {
                        Text(tr("Tout afficher"))
                    }
                else
                    Text(
                        tr("Tous les réseaux"),
                        Modifier.heightIn(min = 48.dp).wrapContentHeight().padding(end = 4.dp),
                        color = palette.onSurfaceVariant,
                        style = MaterialTheme.typography.labelLarge,
                    )
            }
            ChoiceStrip(
                networks,
                f.operator,
                allowClear = true,
                icon = { key, _ ->
                    Box(Modifier.size(9.dp).background(networkColor(key), CircleShape))
                },
            ) {
                model.chooseFilter(f.operator(it))
            }
            if (!inline && !split) Section(tr("Transport"))
            ChoiceStrip(
                modes,
                f.mode,
                allowClear = true,
                stackIcons = true,
                icon = { mode, selected ->
                    Symbol(
                        iconFor(mode),
                        size = 21,
                        tint = if (selected) palette.onPrimaryContainer else palette.onSurface,
                    )
                },
            ) {
                model.chooseFilter(f.mode(it))
            }
        },
    ) { split ->
        if (hasLinePicker) {
            Text(
                tr("Métro léger de Charleroi"),
                modifier =
                    Modifier.heightIn(min = if (split) 48.dp else 0.dp)
                        .wrapContentHeight()
                        .padding(top = if (split) 0.dp else 6.dp)
                        .semantics { heading() },
                style =
                    if (inline) MaterialTheme.typography.labelLarge
                    else MaterialTheme.typography.titleMedium,
                color = if (inline) palette.onSurfaceVariant else palette.onSurface,
                fontWeight = FontWeight.Bold,
            )
            MetroChoices(model.pendingMetro ?: f.line?.name.orEmpty()) { name ->
                if (name.isEmpty()) model.chooseFilter(f.copy(line = null))
                else model.pickMetro(name)
            }
        }
        if (!inline || !hasLinePicker || model.metroFailed)
            ListRow(
                tr("Choisir une ligne"),
                when {
                    model.metroFailed -> tr("Recherche indisponible")
                    f.line == null -> tr("Toutes les lignes")
                    f.line.operator == "tec" && f.line.mode == "metro" -> f.label()
                    else -> f.line.title
                },
                R.drawable.ht_list_filter,
                onClick = { model.choose(Pick.LINE) },
            )
    }
}

internal fun networkColor(key: String) =
    when (key) {
        "sncb" -> Color(0xff1166b1)
        "tec" -> Color(0xffdc372d)
        "stib" -> Color(0xff1984c0)
        else -> Color(0xffe6ad04)
    }
