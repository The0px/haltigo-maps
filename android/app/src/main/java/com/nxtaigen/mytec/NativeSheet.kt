package com.nxtaigen.mytec

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt

@Composable
internal fun MapScreen(model: NativeDashboard) {
    val density = LocalDensity.current
    val insets = WindowInsets.safeDrawing
    val top = insets.asPaddingValues().calculateTopPadding()
    val nav = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val keyboard = WindowInsets.ime.asPaddingValues().calculateBottomPadding()
    val feet = maxOf(nav, keyboard)
    BoxWithConstraints(
        Modifier.fillMaxSize().windowInsetsPadding(insets.only(WindowInsetsSides.Horizontal)),
    ) {
        val wide = maxWidth >= 740.dp || (maxHeight < 530.dp && maxWidth >= 590.dp)
        val column = if (wide) (maxWidth * 0.43f).coerceIn(318.dp, 452.dp) else maxWidth
        val available = (maxHeight - top - feet).coerceAtLeast(0.dp)
        val expanded = model.sheet == Sheet.FULL || keyboard > 0.dp
        val compact = model.sheet == Sheet.COMPACT && !expanded
        val open = model.page
        val inlineSearch = open == Page.SEARCH && keyboard > 0.dp && available < 250.dp
        val tab = model.mainTab?.takeIf { keyboard == 0.dp && available >= 195.dp }
        val textScale = density.fontScale.coerceIn(1f, 1.6f)
        val menuHeight = if (tab == null) 0.dp else 82.dp + 10.dp * (textScale - 1f)
        val guiding = model.follow == Follow.DRIVER || open == Page.GUIDANCE
        val banner = if (open == Page.HOME || guiding) 70.dp else 0.dp
        val requested =
            if (wide || expanded) available
            else if (compact) {
                105.dp + menuHeight + 66.dp * (textScale - 1f)
            } else {
                val partial =
                    if (open == Page.HOME) 214.dp + menuHeight + 164.dp * (textScale - 1f)
                    else 350.dp
                minOf(partial, available * (0.49f + 0.28f * (textScale - 1f)))
                    .coerceAtLeast(minOf(available, 110.dp + menuHeight))
            }
        val height = minOf(requested, available)
        val currentHeight by
            animateDpAsState(
                height,
                animationSpec = MaterialTheme.motionScheme.defaultSpatialSpec(),
                label = "Panneau",
            )
        val depth = if (wide || keyboard > 0.dp) available else minOf(available, currentHeight)
        val compactHeader = available < 250.dp
        val dockApply = open == Page.FILTERS && height - menuHeight >= 325.dp && !compact
        // The GL map keeps its size when opening a sheet or the keyboard.
        // Its geographic anchor only moves after the target changes.
        val insetBottom =
            if (wide) nav
            else if (expanded) nav + minOf(282.dp, available * 0.42f) else feet + height
        Box(Modifier.fillMaxSize().padding(start = if (wide) column else 0.dp)) {
            TransportMap(
                model,
                with(density) { (top + banner).roundToPx() },
                with(density) { insetBottom.roundToPx() },
                Modifier.fillMaxSize(),
            )
            if (wide || !expanded) {
                val header =
                    Modifier.align(Alignment.TopCenter)
                        .padding(top = top + 10.dp, start = 12.dp, end = 12.dp)
                if (open == Page.HOME) TopBar(model, header)
                else if (guiding) GuidanceSign(model, header)
                val pad = if (wide) nav + 32.dp else feet + height + 14.dp
                if (available + feet - pad - banner >= 56.dp)
                    MapDock(
                        model,
                        Modifier.align(Alignment.BottomEnd).padding(bottom = pad, end = 14.dp),
                        available + feet - pad - banner > 162.dp,
                    )
                if (model.offline) {
                    Surface(
                        Modifier.align(Alignment.TopStart)
                            .padding(start = 14.dp, top = top + banner + 12.dp),
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.secondaryContainer,
                    ) {
                        Text(
                            tr("Hors connexion"),
                            Modifier.padding(12.dp, 8.dp),
                            style = MaterialTheme.typography.labelLarge,
                        )
                    }
                }
            }
        }
        Surface(
            modifier =
                // The scroll child must be measured only within the visible
                // viewport. Translating a full-height sheet hides its last rows.
                Modifier.align(Alignment.BottomStart)
                    .width(if (inlineSearch) maxWidth else column)
                    .height(depth + feet + if (wide) top else 0.dp),
            shape =
                if (wide) RoundedCornerShape(0.dp)
                else RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
            color = MaterialTheme.colorScheme.surface,
            shadowElevation = 7.dp,
        ) {
            Column(
                Modifier.fillMaxSize().padding(top = if (wide) top else 0.dp, bottom = feet),
            ) {
                if (
                    !wide && !compactHeader && keyboard == 0.dp && (tab == null || tab == Page.HOME)
                )
                    SheetHandle(model)
                if (!inlineSearch) SheetHeader(model, compact && !wide || compactHeader)
                if (model.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                model.problem
                    ?.takeUnless { compact && !wide || inlineSearch }
                    ?.let {
                        Text(
                            it,
                            color = MaterialTheme.colorScheme.error,
                            style = MaterialTheme.typography.bodyMedium,
                            maxLines = if (compactHeader) 1 else 3,
                            overflow = TextOverflow.Ellipsis,
                            modifier =
                                Modifier.padding(horizontal = 20.dp, vertical = 5.dp).semantics {
                                    liveRegion = LiveRegionMode.Polite
                                },
                        )
                    }
                Box(
                    Modifier.fillMaxWidth()
                        .weight(1f)
                        .then(
                            if (wide || keyboard > 0.dp || tab != null && tab != Page.HOME) Modifier
                            else Modifier.nestedScroll(rememberSheetScroll(model)),
                        ),
                ) {
                    key(open) {
                        if (wide || !compact || open == Page.HOME) {
                            when (open) {
                                Page.HOME -> HomeSheet(model)
                                Page.SEARCH -> SearchSheet(model, inlineSearch)
                                Page.BOARD -> BoardSheet(model)
                                Page.VEHICLE -> VehicleSheet(model)
                                Page.LINE -> LineSheet(model)
                                Page.GUIDANCE -> GuidanceSheet(model)
                                else ->
                                    Column(
                                        Modifier.fillMaxWidth()
                                            .verticalScroll(rememberScrollState())
                                            .padding(
                                                start = 20.dp,
                                                end = 20.dp,
                                                bottom = 20.dp,
                                                top = 6.dp,
                                            ),
                                        verticalArrangement = Arrangement.spacedBy(10.dp),
                                    ) {
                                        when (open) {
                                            Page.PLANNER -> PlannerSheet(model)
                                            Page.RESULTS -> ResultsSheet(model)
                                            Page.ROUTE -> RouteSheet(model)
                                            Page.WALK -> WalkSheet(model)
                                            Page.FAVORITES -> FavoritesSheet(model)
                                            Page.FILTERS -> FiltersSheet(model, dockApply)
                                            Page.SETTINGS -> SettingsSheet(model)
                                            Page.ALERTS -> AlertsSheet(model)
                                            else -> Unit
                                        }
                                    }
                            }
                        }
                    }
                }
                if (dockApply)
                    ApplyFilters(model, Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
                if (tab != null) MainNavigation(model, tab, column.value / textScale < 297)
            }
        }
        VehicleChooser(model)
    }
}

@Composable
private fun VehicleChooser(model: NativeDashboard) {
    val items = model.nearbyServices
    if (items.isEmpty()) return
    val close = { model.nearbyServices = emptyList<PublicService>() }
    AlertDialog(
        onDismissRequest = close,
        title = { Text(tr("Quel véhicule veux-tu suivre ?")) },
        text = {
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (service in items) {
                    Surface(
                        onClick = {
                            close()
                            model.openRun(service.id)
                        },
                        modifier = Modifier.fillMaxWidth(),
                        color = MaterialTheme.colorScheme.surface,
                        shape = RoundedCornerShape(18.dp),
                    ) {
                        Column(
                            Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                ServiceBadge(service.label, service.line.color, service.line.mode)
                                Text(
                                    agencyName(service.line.operator),
                                    Modifier.weight(1f),
                                    style = MaterialTheme.typography.labelMedium,
                                )
                                Symbol(R.drawable.ht_chevron_right, size = 18)
                            }
                            Text(
                                service.destination,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = close) { Text(tr("Fermer")) } },
    )
}

// Let a list scroll normally. Drag past its start/end to resize the sheet.
// A fling after reading the last item must not close it.
@Composable
private fun rememberSheetScroll(model: NativeDashboard): NestedScrollConnection {
    val threshold = with(LocalDensity.current) { 38.dp.toPx() }
    return remember(model, model.page, threshold) {
        object : NestedScrollConnection {
            private var drag = 0f

            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (
                    source != NestedScrollSource.UserInput ||
                        model.page != Page.HOME ||
                        model.sheet == Sheet.FULL ||
                        available.y >= 0f
                )
                    return Offset.Zero
                // Expand before scrolling short lists, to keep the search field in reach.
                drag = minOf(drag, 0f) + available.y
                return Offset(0f, available.y)
            }

            override fun onPostScroll(
                consumed: Offset,
                available: Offset,
                source: NestedScrollSource,
            ): Offset {
                if (source != NestedScrollSource.UserInput) return Offset.Zero
                if (consumed.y != 0f || drag * available.y < 0f) drag = 0f
                if (
                    available.y > 0 && model.sheet != Sheet.COMPACT ||
                        available.y < 0 && model.sheet != Sheet.FULL
                ) {
                    drag += available.y
                    return Offset(0f, available.y)
                }
                return Offset.Zero
            }

            override suspend fun onPreFling(available: Velocity): Velocity {
                val change =
                    when {
                        drag < -threshold -> 1
                        drag > threshold -> -1
                        else -> 0
                    }
                drag = 0f
                if (change == 0) return Velocity.Zero
                model.sheet =
                    Sheet.entries[
                            (model.sheet.ordinal + change).coerceIn(0, Sheet.entries.lastIndex)]
                return Velocity(0f, available.y)
            }
        }
    }
}

@Composable
private fun TopBar(model: NativeDashboard, modifier: Modifier) {
    val colors = MaterialTheme.colorScheme
    Row(
        modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Box(Modifier.weight(1f).padding(end = 14.dp)) {
            Surface(
                Modifier.widthIn(max = 212.dp),
                color = colors.surfaceContainerLowest,
                shape = CircleShape,
                shadowElevation = 3.dp,
            ) {
                Brand(
                    model.city.name,
                    Modifier.padding(start = 9.dp, end = 16.dp, top = 7.dp, bottom = 7.dp),
                )
            }
        }
        Surface(
            shape = CircleShape,
            color = colors.surfaceContainerLowest,
            shadowElevation = 3.dp,
        ) {
            Row(Modifier.padding(2.dp), verticalAlignment = Alignment.CenterVertically) {
                Box {
                    SymbolButton(R.drawable.ht_bell, tr("Perturbations")) {
                        model.show(Page.ALERTS)
                    }
                    if (model.alerts.isNotEmpty())
                        Badge(Modifier.align(Alignment.TopEnd).padding(end = 9.dp, top = 8.dp))
                }
                SymbolButton(R.drawable.ht_settings, tr("Paramètres")) { model.show(Page.SETTINGS) }
            }
        }
    }
}

@Composable
private fun MainNavigation(model: NativeDashboard, selected: Page, narrow: Boolean) {
    val palette = MaterialTheme.colorScheme
    val entries =
        listOf(
            Triple(Page.HOME, R.drawable.ht_map, tr("Carte")),
            Triple(
                Page.SEARCH,
                R.drawable.ht_clock_3,
                if (model.language == "nl") tr("Départs") else tr("Horaires"),
            ),
            Triple(Page.FAVORITES, R.drawable.ht_star, tr("Favoris")),
            Triple(
                Page.FILTERS,
                R.drawable.ht_sliders_horizontal,
                when {
                    narrow -> tr("Filtres")
                    model.language == "de" -> tr("Transport")
                    else -> tr("Transports")
                },
            ),
        )
    NavigationBar(
        containerColor = palette.surfaceContainerLow,
        tonalElevation = 0.dp,
        windowInsets = WindowInsets(0, 0, 0, 0),
    ) {
        for ((key, icon, title) in entries) {
            val current = selected == key
            NavigationBarItem(
                selected = current,
                onClick = { model.openTab(key) },
                icon = {
                    BadgedBox(
                        badge = { if (key == Page.FILTERS && model.filter != MapFilter()) Badge() },
                    ) {
                        Symbol(icon, size = 23)
                    }
                },
                label = {
                    Text(
                        title,
                        maxLines = 1,
                        style = MaterialTheme.typography.labelMedium,
                        textAlign = TextAlign.Center,
                        fontWeight = if (current) FontWeight.Bold else FontWeight.Medium,
                        autoSize =
                            androidx.compose.foundation.text.TextAutoSize.StepBased(
                                minFontSize = 8.sp,
                                maxFontSize = if (narrow) 12.sp else 13.sp,
                                stepSize = 0.5.sp,
                            ),
                    )
                },
                colors =
                    NavigationBarItemDefaults.colors(
                        indicatorColor = Sun,
                        selectedIconColor = Ink,
                        selectedTextColor = palette.onSurface,
                        unselectedIconColor = palette.onSurfaceVariant,
                        unselectedTextColor = palette.onSurfaceVariant,
                    ),
            )
        }
    }
}

@Composable
private fun MapDock(model: NativeDashboard, modifier: Modifier, tall: Boolean) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (tall) {
            if (model.follow != Follow.DRIVER && model.follow != Follow.GUIDE)
                CircleControl {
                    val along = model.follow == Follow.HEADING
                    FilledIconToggleButton(
                        checked = along,
                        onCheckedChange = { enable ->
                            model.locate(if (enable) Follow.HEADING else Follow.USER)
                        },
                        modifier = Modifier.size(48.dp),
                        colors =
                            IconButtonDefaults.filledIconToggleButtonColors(
                                containerColor = MaterialTheme.colorScheme.surface,
                                contentColor = MaterialTheme.colorScheme.onSurface,
                                checkedContainerColor = Ocean,
                                checkedContentColor = Color.White,
                            ),
                    ) {
                        Symbol(
                            if (along) R.drawable.ht_navigation else R.drawable.ht_compass,
                            label =
                                if (along) tr("Orienter au nord")
                                else tr("Dans le sens de la marche"),
                        )
                    }
                }
            if (model.follow != Follow.DRIVER)
                CircleControl {
                    TextButton(
                        onClick = { model.setOption("tilt", !model.tilt) },
                        contentPadding = PaddingValues(0.dp),
                    ) {
                        Text(
                            if (model.tilt) "2D" else "3D",
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                    }
                }
        }
        if (model.follow == Follow.DRIVER) {
            CircleControl {
                SymbolButton(R.drawable.ht_navigation, tr("Suivre sur la carte")) {
                    model.followVehicle(false)
                }
            }
        } else if (model.page == Page.GUIDANCE && model.follow != Follow.GUIDE) {
            CircleControl {
                SymbolButton(R.drawable.ht_navigation, tr("Recentrer")) { model.showCurrent() }
            }
        } else if (
            model.page == Page.VEHICLE &&
                model.follow == Follow.NONE &&
                model.run?.display?.motion != null
        ) {
            CircleControl {
                SymbolButton(R.drawable.ht_navigation, tr("Recentrer")) {
                    model.followVehicle(false)
                }
            }
        } else {
            CircleControl {
                IconButton(onClick = { model.locate() }) {
                    Symbol(
                        R.drawable.ht_locate_fixed,
                        label = tr("Ma position"),
                        tint =
                            if (model.follow == Follow.USER || model.follow == Follow.HEADING)
                                MaterialTheme.colorScheme.primary
                            else MaterialTheme.colorScheme.onSurface,
                    )
                }
            }
        }
    }
}

@Composable
private fun CircleControl(content: @Composable () -> Unit) {
    Surface(Modifier.size(48.dp), shape = CircleShape, shadowElevation = 5.dp, content = content)
}

@Composable
private fun SheetHandle(model: NativeDashboard) {
    val focus = LocalFocusManager.current
    val delta = remember { mutableFloatStateOf(0f) }
    val threshold = with(LocalDensity.current) { 22.dp.toPx() }
    val drag = rememberDraggableState { delta.floatValue += it }
    val full = model.sheet == Sheet.FULL
    val label = if (full) tr("Réduire") else tr("Agrandir")
    Box(
        Modifier.fillMaxWidth()
            .height(30.dp)
            .draggable(
                drag,
                Orientation.Vertical,
                onDragStarted = { delta.floatValue = 0f },
                onDragStopped = { velocity ->
                    focus.clearFocus()
                    val n =
                        when {
                            velocity < -900 || delta.floatValue < -threshold -> 1
                            velocity > 900 || delta.floatValue > threshold -> -1
                            else -> 0
                        }
                    model.sheet = Sheet.entries[(model.sheet.ordinal + n).coerceIn(0, 2)]
                },
            )
            .clickable(role = Role.Button, onClickLabel = label) {
                focus.clearFocus()
                model.sheet = if (full) Sheet.PARTIAL else Sheet.FULL
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier.width(36.dp)
                .height(4.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.46f)),
        )
    }
}

@Composable
private fun SheetHeader(model: NativeDashboard, compact: Boolean) {
    val page = model.page
    if (page == Page.HOME) return
    val title =
        when (page) {
            Page.SEARCH ->
                when (model.selection) {
                    Pick.FROM -> tr("Départ")
                    Pick.TO -> tr("Destination")
                    Pick.TIMETABLE -> tr("Horaires")
                    Pick.LINE -> tr("Choisir une ligne")
                }
            Page.VEHICLE -> model.run?.service?.destination ?: tr("Voir le trajet")
            Page.ROUTE -> tr("Mon itinéraire")
            Page.RESULTS -> tr("Itinéraires")
            Page.GUIDANCE -> model.frame?.title ?: tr("Mon trajet")
            Page.WALK -> tr("À pied")
            Page.PLANNER -> tr("Itinéraire")
            Page.BOARD ->
                model.board?.stop?.name ?: model.selectedStop?.name ?: tr("Prochains départs")
            Page.LINE -> model.line?.line?.name ?: tr("Ligne")
            Page.SETTINGS -> tr("Paramètres")
            Page.ALERTS -> tr("Perturbations")
            Page.FAVORITES -> tr("Favoris")
            Page.FILTERS -> tr("Transports")
            else -> ""
        }
    Row(
        Modifier.padding(start = 5.dp, end = 10.dp, bottom = 4.dp)
            .heightIn(min = 50.dp)
            .fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        IconButton(onClick = model::back) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Retour"))
        }
        Column(
            Modifier.weight(1f).clickable {
                model.sheet = if (model.sheet == Sheet.FULL) Sheet.PARTIAL else Sheet.FULL
            },
        ) {
            Text(
                title,
                fontWeight = FontWeight.Bold,
                style = MaterialTheme.typography.titleLarge,
                maxLines = if (compact) 1 else 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            if (compact) {
                val detail =
                    when (page) {
                        Page.VEHICLE ->
                            model.run?.let {
                                if (model.follow == Follow.DRIVER) tr("Vue du conducteur")
                                else
                                    it.service.label +
                                        " · " +
                                        (it.display?.label(model.time) ?: tr("Prévu"))
                            }
                        Page.GUIDANCE -> model.frame?.detail
                        else -> null
                    }
                if (detail != null)
                    Text(
                        detail,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
            }
        }
        if (page == Page.BOARD) {
            if (!model.board?.alerts.isNullOrEmpty()) {
                BadgedBox(badge = { Badge() }) {
                    SymbolButton(R.drawable.ht_bell, tr("Perturbations")) {
                        model.show(Page.ALERTS)
                    }
                }
            }
            model.selectedStop?.let { StarButton(model, it) }
        }
        if (compact)
            IconButton(onClick = { model.sheet = Sheet.PARTIAL }) {
                Icon(Icons.Default.KeyboardArrowUp, tr("Agrandir"))
            }
        else if (page != Page.GUIDANCE && model.canClose)
            IconButton(onClick = model::home) { Icon(Icons.Default.Close, tr("Fermer")) }
    }
}

@Composable
internal fun StarButton(model: NativeDashboard, stop: Place) {
    val active = model.stars.any { it.id == stop.id }
    IconButton(onClick = { model.star(stop) }) {
        if (active) Icon(Icons.Default.Star, tr("Retirer des favoris"), tint = Color(0xFFD59B00))
        else Symbol(R.drawable.ht_star, label = tr("Ajouter aux favoris"))
    }
}

@Composable
internal fun HomeSheet(model: NativeDashboard) {
    val places =
        remember(model.area.stops, model.fix?.point, model.center) {
            val near = model.fix?.point?.takeIf { it.distance(model.center) < 1500 } ?: model.center
            model.area.stops
                .sortedBy { it.point.distance(near) }
                .distinctBy { it.name to it.operator }
                .take(8)
        }
    LazyColumn(
        Modifier.fillMaxWidth(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, bottom = 24.dp, top = 2.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        if (model.plan != null) {
            item("resume", "primary") {
                Primary(
                    model.frame?.title ?: tr("Mon trajet"),
                    icon = R.drawable.ht_navigation,
                    onClick = model::showCurrent,
                )
            }
        } else item("plan", "primary") { DestinationSearch { model.choose(Pick.TO) } }
        if (model.filter != MapFilter() && model.plan == null) {
            item("filter", "applied") {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(
                        onClick = { model.openTab(Page.FILTERS) },
                        modifier = Modifier.weight(1f),
                    ) {
                        Symbol(R.drawable.ht_sliders_horizontal, size = 18)
                        Spacer(Modifier.width(6.dp))
                        Text(model.filter.label(), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    TextButton(onClick = { model.chooseFilter(MapFilter()) }) {
                        Text(tr("Tout afficher"))
                    }
                }
            }
        }
        if (model.route != null && model.plan == null)
            item("return", "route") {
                ListRow(
                    tr("Voir ma correspondance"),
                    model.route?.legs?.joinToString(" → ") { it.service.label },
                    R.drawable.ht_route,
                    onClick = { model.show(Page.ROUTE, Sheet.PARTIAL) },
                )
            }
        if (model.hasNews && model.plan == null) item("news", "edition") { NewsRow(model, true) }
        item("close", "title") { Section(tr("Arrêts à proximité")) }
        if (places.isEmpty())
            item("none", "status") {
                if (model.loadingArea) LinearProgressIndicator(Modifier.fillMaxWidth())
                else Caption(if (model.offline) tr("Hors connexion") else tr("Aucun arrêt à proximité"))
            }
        itemsIndexed(places, key = { _, p -> p.id }, contentType = { _, _ -> "station" }) {
            index,
            place ->
            val gap = model.fix?.point?.distance(place.point)
            StopRow(
                place,
                { model.openBoard(place) },
                nearby =
                    places.none { other ->
                        other.id != place.id && other.pin == place.pin && other.name != place.name
                    },
                metresAway = gap?.roundToInt(),
                shape = rowShape(index, places.size),
            ) {
                StarButton(model, place)
            }
        }
    }
}

@Composable
private fun DestinationSearch(onClick: () -> Unit) {
    val palette = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.fillMaxWidth(),
        onClick = onClick,
        color = if (isSystemInDarkTheme()) palette.surfaceContainerHigh else Ink,
        contentColor = Color.White,
        shape = CircleShape,
    ) {
        Row(
            Modifier.heightIn(min = 60.dp)
                .padding(start = 9.dp, end = 19.dp, top = 8.dp, bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(44.dp).background(Sun, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Default.Search, null, Modifier.size(26.dp), tint = Ink)
            }
            Text(
                tr("Où vas-tu ?"),
                Modifier.weight(1f),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = (-0.4).sp,
            )
            Symbol(R.drawable.ht_arrow_up_right, size = 21, tint = Color.White)
        }
    }
}

@Composable
private fun GuidanceSign(model: NativeDashboard, modifier: Modifier) {
    val frame = model.frame.takeIf { model.page == Page.GUIDANCE }
    val bus = model.run?.service.takeIf { frame?.stage != Stage.WALK }
    val display = model.run?.display
    val time = model.time
    val stop = if (frame == null) model.run?.stopSign(time) else null
    val top =
        when {
            model.inTunnel -> tr("Dans le tunnel")
            frame != null -> frame.warning ?: frame.source.label ?: frame.detail
            else -> stop?.caption ?: display?.label(time).orEmpty()
        }
    val title =
        when {
            frame != null -> frame.title
            stop != null -> stop.name
            else -> bus?.destination ?: tr("Mon trajet")
        }
    val at = if (frame != null) frame.signTime else stop?.at
    Surface(
        modifier.widthIn(max = 510.dp).fillMaxWidth(),
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(24.dp),
        shadowElevation = 4.dp,
    ) {
        Row(
            Modifier.heightIn(min = 65.dp).padding(horizontal = 14.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (bus != null) ServiceBadge(bus.label, bus.line.color, bus.line.mode)
            else
                Symbol(
                    if (frame?.stage == Stage.WALK) R.drawable.ht_footprints
                    else R.drawable.ht_navigation,
                    tint = MaterialTheme.colorScheme.primary,
                    size = 26,
                )
            Column(Modifier.weight(1f)) {
                if (top.isNotBlank())
                    Text(
                        top,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        style = MaterialTheme.typography.labelMedium,
                    )
                Text(
                    title,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
            }
            if (at != null)
                Text(
                    clock(at),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
        }
    }
}
