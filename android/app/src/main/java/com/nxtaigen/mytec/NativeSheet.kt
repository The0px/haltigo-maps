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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.*
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

@Composable
internal fun MapScreen(model: NativeDashboard) {
    val density = LocalDensity.current
    val insets = WindowInsets.safeDrawing
    val top = insets.asPaddingValues().calculateTopPadding()
    val nav = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val keyboard = WindowInsets.ime.asPaddingValues().calculateBottomPadding()
    val feet = maxOf(nav, keyboard, insets.asPaddingValues().calculateBottomPadding())
    BoxWithConstraints(
        Modifier.fillMaxSize().windowInsetsPadding(insets.only(WindowInsetsSides.Horizontal)),
    ) {
        val usable = (maxHeight - top - feet).coerceAtLeast(0.dp)
        val split = passengerSplit(insets.asPaddingValues(), usable)
        val book = split?.takeIf { it.vertical }
        val table = split?.takeIf { !it.vertical }
        val wide =
            book != null ||
                (table == null &&
                    (maxWidth >= 640.dp || (maxHeight < 530.dp && maxWidth >= 590.dp)))
        val fixed = wide || table != null
        val upperEditor = table?.useFirst == true
        val available =
            when {
                table == null -> usable
                upperEditor -> table.first
                else -> table.second
            }
        val mapHeight = table?.first ?: (maxHeight - top - nav).coerceAtLeast(0.dp)
        val cover = !fixed && available < 470.dp
        // Give the four filter choices a full row on an unfolded phone, without
        // crowding the map or changing its width when switching tabs.
        val planner = (280.dp * density.fontScale + 40.dp).coerceIn(320.dp, 384.dp)
        val column =
            book?.first
                ?: if (wide) {
                    (maxWidth * 0.43f).coerceIn(
                        minOf(planner, maxWidth - 300.dp).coerceAtLeast(318.dp),
                        452.dp,
                    )
                } else maxWidth
        val mapWidth = book?.second ?: if (wide) maxWidth - column else maxWidth
        val expanded = model.sheet == Sheet.FULL || keyboard > 0.dp
        val compact = model.sheet == Sheet.COMPACT && !expanded
        val open = model.page
        val inlineSearch = open == Page.SEARCH && keyboard > 0.dp && available < 250.dp
        // The outer display has room for the dock on the map. Give the
        // destination its scrolling room back once it has its own Back action.
        val shortPanel = available < 334.dp
        val tab =
            model.mainTab?.takeIf {
                keyboard == 0.dp &&
                    available >= 184.dp &&
                    (!shortPanel || open == Page.HOME && !expanded)
            }
        val quickHome = cover && !expanded && open == Page.HOME
        val miniMap = quickHome && available < 374.dp
        val textScale = density.fontScale.coerceIn(1f, 1.6f)
        val menuHeight = if (tab == null) 0.dp else 84.dp + 12.dp * (textScale - 1f)
        val guiding = open == Page.GUIDANCE
        val banner = if (miniMap) 44.dp else if (open == Page.HOME || guiding) 66.dp else 0.dp
        val requested =
            if (fixed) available
            else if (open == Page.FILTERS) 562.dp + menuHeight + 180.dp * (textScale - 1f)
            else if (expanded || shortPanel && open != Page.HOME && !compact) available
            else if (quickHome) 62.dp + menuHeight
            else if (compact) {
                val titleHeight =
                    when (open) {
                        Page.HOME -> 148.dp
                        Page.ROUTE,
                        Page.LINE,
                        Page.WALK -> if (shortPanel) 60.dp else 86.dp
                        else -> 105.dp
                    }
                titleHeight + menuHeight + 42.dp * (textScale - 1f)
            } else {
                val partial =
                    when (open) {
                        Page.HOME ->
                            276.dp +
                                menuHeight +
                                98.dp * (textScale - 1f) +
                                if (model.offersDirectWalk) 60.dp else 0.dp
                        Page.VEHICLE -> 346.dp + 185.dp * (textScale - 1f)
                        else -> 350.dp
                    }
                val fraction = if (open == Page.HOME || open == Page.VEHICLE) 0.57f else 0.51f
                minOf(partial, available * (fraction + 0.36f * (textScale - 1f)))
                    .coerceAtLeast(minOf(available, 110.dp + menuHeight))
            }
        val height = minOf(requested, available)
        val currentHeight by
            animateDpAsState(
                height,
                animationSpec = MaterialTheme.motionScheme.defaultSpatialSpec(),
                label = "Panneau",
            )
        val depth = if (fixed || keyboard > 0.dp) available else minOf(available, currentHeight)
        val compactHeader = available < 250.dp
        // A full-width confirmation row can cover the line picker on a folded
        // display or at a large text size. Keep it reachable in the toolbar.
        val headerApply =
            open == Page.FILTERS &&
                (height - menuHeight < 546.dp + 175.dp * (textScale - 1f) ||
                    column < 320.dp * textScale)
        // The GL map keeps its size when opening a sheet or the keyboard.
        // Its geographic anchor only moves after the target changes.
        val insetBottom =
            if (table != null) 0.dp
            else if (wide) nav
            else if (expanded) nav + minOf(282.dp, available * 0.42f) else feet + height
        val pad =
            if (table != null) 10.dp
            else if (wide) nav + 20.dp else feet + height + if (cover) 6.dp else 14.dp
        val room = mapHeight + (if (table == null) nav else 0.dp) - pad - banner
        val hasTools = (fixed || !expanded) && (miniMap || room >= 56.dp)
        val verticalTools = room > if (cover) 238.dp else 195.dp
        // Reserve the toolbar row when fitting a route on a shallow display.
        // Leave the map's touch area and the sheet's measured height unchanged.
        val overviewBottom =
            if (hasTools && !miniMap && !verticalTools && model.target.bounds.size > 1)
                maxOf(insetBottom, pad + if (mapWidth >= 300.dp) 64.dp else 52.dp)
            else insetBottom
        val toolFrame = remember { mutableStateOf<Rect?>(null) }
        val measuredTools = Modifier.onGloballyPositioned { toolFrame.value = it.boundsInWindow() }
        Box(
            Modifier.fillMaxSize()
                .padding(
                    start = maxWidth - mapWidth,
                    bottom = if (table == null) 0.dp else maxHeight - top - mapHeight,
                ),
        ) {
            TransportMap(
                model,
                with(density) { (top + banner).roundToPx() },
                with(density) { overviewBottom.roundToPx() },
                Modifier.fillMaxSize(),
                tools = { if (hasTools) toolFrame.value else null },
            )
            // Protect the system clock and signal icons from moving map labels.
            if (top > 0.dp) {
                val sky = MaterialTheme.colorScheme.surface
                Spacer(
                    Modifier.fillMaxWidth()
                        .height(top + 6.dp)
                        .background(
                            Brush.verticalGradient(
                                0f to sky.copy(alpha = 0.96f),
                                0.65f to sky.copy(alpha = 0.85f),
                                1f to sky.copy(alpha = 0f),
                            ),
                        ),
                )
            }
            if (fixed || !expanded) {
                val header =
                    Modifier.align(Alignment.TopCenter)
                        .padding(top = top + 10.dp, start = 12.dp, end = 12.dp)
                if (miniMap) {
                    // Leave the middle of an outer display free for the map.
                    TopBar(
                        model,
                        Modifier.align(Alignment.TopEnd).padding(top = top + 6.dp, end = 10.dp),
                        true,
                    )
                    MapDock(
                        model,
                        Modifier.align(Alignment.TopStart)
                            .padding(top = top + 8.dp, start = 10.dp)
                            .then(measuredTools),
                        tall = false,
                        roomForRow = false,
                    )
                } else if (open == Page.HOME) TopBar(model, header)
                else if (guiding) GuidanceSign(model, header)
                if (!miniMap && hasTools)
                    MapDock(
                        model,
                        Modifier.align(Alignment.BottomEnd)
                            .padding(bottom = pad, end = 14.dp)
                            .then(measuredTools),
                        verticalTools,
                        mapWidth >= 300.dp,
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
                    .padding(bottom = if (upperEditor) maxHeight - top - available else 0.dp)
                    .width(if (inlineSearch && book == null) maxWidth else column)
                    .height(depth + (if (upperEditor) 0.dp else feet) + if (wide) top else 0.dp),
            shape =
                if (fixed) RoundedCornerShape(0.dp)
                else if (cover) RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp)
                else RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
            color = MaterialTheme.colorScheme.surface,
            shadowElevation = 7.dp,
        ) {
            Column(
                Modifier.fillMaxSize()
                    .padding(
                        top = if (wide) top else 0.dp,
                        bottom = if (upperEditor) 0.dp else feet,
                    ),
            ) {
                if (
                    !fixed &&
                        !quickHome &&
                        !compactHeader &&
                        (!shortPanel || open == Page.HOME) &&
                        keyboard == 0.dp &&
                        (tab == null || tab == Page.HOME)
                )
                    SheetHandle(model)
                if (!inlineSearch) SheetHeader(model, compact && !fixed, headerApply)
                model.problem
                    ?.takeUnless { compact && !fixed || quickHome || inlineSearch }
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
                            if (fixed || keyboard > 0.dp || tab != null && tab != Page.HOME)
                                Modifier
                            else Modifier.nestedScroll(rememberSheetScroll(model)),
                        ),
                ) {
                    key(open) {
                        if (quickHome) {
                            Primary(
                                if (model.plan == null) tr("Où vas-tu ?") else tr("Mon trajet"),
                                Modifier.align(Alignment.Center).padding(horizontal = 16.dp),
                                icon = R.drawable.ht_route,
                            ) {
                                if (model.plan == null) model.sheet = Sheet.FULL
                                else model.showCurrent()
                            }
                        } else if (
                            fixed || !compact || open == Page.HOME || depth > height + 1.dp
                        ) {
                            when (open) {
                                Page.HOME ->
                                    HomeSheet(
                                        model,
                                        short =
                                            (cover && shortPanel) ||
                                                (fixed &&
                                                    available - menuHeight <
                                                        246.dp + 60.dp * (textScale - 1f)),
                                    )
                                Page.SEARCH -> SearchSheet(model, inlineSearch)
                                Page.BOARD -> BoardSheet(model)
                                Page.VEHICLE -> VehicleSheet(model, fixed)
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
                                        verticalArrangement =
                                            Arrangement.spacedBy(if (headerApply) 6.dp else 10.dp),
                                    ) {
                                        when (open) {
                                            Page.PLANNER -> PlannerSheet(model)
                                            Page.RESULTS -> ResultsSheet(model)
                                            Page.ROUTE -> RouteSheet(model)
                                            Page.WALK -> WalkSheet(model)
                                            Page.FAVORITES -> FavoritesSheet(model)
                                            Page.FILTERS -> FiltersSheet(model)
                                            Page.SETTINGS -> SettingsSheet(model)
                                            Page.ALERTS -> AlertsSheet(model)
                                            else -> Unit
                                        }
                                    }
                            }
                        }
                    }
                    // Overlay instead of adding/removing a layout row on each keystroke.
                    if (model.busy) {
                        BusyWave(Modifier.align(Alignment.TopCenter).padding(horizontal = 24.dp))
                    }
                }
                if (open == Page.FILTERS && !headerApply)
                    ApplyFilters(model, Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
                if (tab != null)
                    PassengerDock(model, tab, column.value / textScale < 315, menuHeight)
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
    PassengerAlert(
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
private fun TopBar(model: NativeDashboard, modifier: Modifier, compact: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    Surface(
        modifier = if (compact) modifier else modifier.widthIn(max = 468.dp).fillMaxWidth(),
        shape = RoundedCornerShape(26.dp),
        border = if (usesNightPalette()) BorderStroke(1.dp, colors.outlineVariant) else null,
        color = colors.surfaceContainerLowest,
        shadowElevation = 4.dp,
    ) {
        Row(
            Modifier.padding(
                start = if (compact) 5.dp else 10.dp,
                end = 5.dp,
                top = 4.dp,
                bottom = 4.dp,
            ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            if (!compact) Brand(model.city.name, Modifier.weight(1f))
            Box {
                SymbolButton(R.drawable.ht_bell, tr("Perturbations")) {
                    model.show(Page.ALERTS)
                }
                if (model.alerts.isNotEmpty())
                    Badge(Modifier.align(Alignment.TopEnd).padding(end = 9.dp, top = 8.dp))
            }
            FilledTonalIconButton(
                onClick = { model.show(Page.SETTINGS) },
                shapes = IconButtonDefaults.shapes(),
                colors =
                    IconButtonDefaults.filledTonalIconButtonColors(
                        containerColor = colors.surfaceContainerLow,
                        contentColor = colors.onSurface,
                    ),
            ) {
                Symbol(R.drawable.ht_settings, label = tr("Paramètres"))
            }
        }
    }
}

@Composable
private fun BusyWave(modifier: Modifier = Modifier) {
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        kotlinx.coroutines.delay(180)
        visible = true
    }
    if (visible) LinearWavyProgressIndicator(modifier.fillMaxWidth())
}

@Composable
private fun MapDock(
    model: NativeDashboard,
    modifier: Modifier,
    tall: Boolean,
    roomForRow: Boolean,
) {
    val palette = MaterialTheme.colorScheme
    val guidance = model.page == Page.GUIDANCE && model.follow != Follow.GUIDE
    val vehicle =
        model.page == Page.VEHICLE &&
            model.follow == Follow.NONE &&
            model.sheet == Sheet.COMPACT &&
            model.run?.display?.motion?.fresh(model.time.toDouble()) == true
    val centered = model.follow == Follow.HEADING || model.follow == Follow.USER
    val locate =
        @Composable { size: Modifier ->
            FloatingActionButton(
                onClick = {
                    when {
                        guidance -> model.showCurrent()
                        vehicle -> model.followVehicle(compact = true)
                        else -> model.locate()
                    }
                },
                modifier = size,
                shape = CircleShape,
                containerColor =
                    if (vehicle || guidance) Sun
                    else if (centered) palette.primary else palette.onSurface,
                contentColor =
                    if (vehicle || guidance) Ink
                    else if (centered) palette.onPrimary else palette.surface,
            ) {
                Symbol(
                    if (guidance || vehicle) R.drawable.ht_navigation
                    else R.drawable.ht_locate_fixed,
                    label =
                        if (vehicle) tr("Suivre sur la carte")
                        else if (guidance) tr("Recentrer") else tr("Ma position"),
                    size = 24,
                )
            }
        }
    val colors =
        FloatingToolbarDefaults.standardFloatingToolbarColors(
            toolbarContainerColor = palette.surfaceContainerLowest,
            toolbarContentColor = palette.onSurface,
        )
    val tools =
        @Composable {
            if (model.follow != Follow.GUIDE) {
                val along = model.follow == Follow.HEADING
                IconToggleButton(
                    checked = along,
                    onCheckedChange = { enable ->
                        model.locate(if (enable) Follow.HEADING else Follow.USER)
                    },
                    modifier = Modifier.size(48.dp),
                ) {
                    Symbol(
                        if (along) R.drawable.ht_navigation else R.drawable.ht_compass,
                        label =
                            if (along) tr("Orienter au nord") else tr("Dans le sens de la marche"),
                        tint = if (along) palette.primary else palette.onSurface,
                        size = 24,
                    )
                }
                if (tall) HorizontalDivider(Modifier.width(48.dp).padding(horizontal = 7.dp))
                else VerticalDivider(Modifier.height(48.dp).padding(vertical = 7.dp))
            }
            IconButton(
                onClick = { model.setOption("tilt", !model.tilt) },
                modifier = Modifier.size(48.dp),
            ) {
                Text(
                    if (model.tilt) "2D" else "3D",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                )
            }
        }
    when {
        tall ->
            VerticalFloatingToolbar(
                expanded = true,
                modifier = modifier,
                floatingActionButton = { locate(Modifier.fillMaxSize()) },
                contentPadding = PaddingValues(4.dp),
                colors = colors,
            ) {
                tools()
            }
        roomForRow ->
            HorizontalFloatingToolbar(
                expanded = true,
                modifier = modifier,
                floatingActionButton = { locate(Modifier.fillMaxSize()) },
                contentPadding = PaddingValues(4.dp),
                colors = colors,
            ) {
                tools()
            }
        else -> locate(modifier.size(52.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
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
            .height(26.dp)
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
        BottomSheetDefaults.DragHandle(
            modifier = Modifier.wrapContentHeight(unbounded = true).clearAndSetSemantics {},
            width = 38.dp,
            height = 5.dp,
            color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.43f),
        )
    }
}

@Composable
private fun SheetHeader(model: NativeDashboard, compact: Boolean, headerApply: Boolean) {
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
        if (page == Page.VEHICLE && model.run != null) {
            VehicleHeading(model, model.run!!, compact, Modifier.weight(1f))
        } else
            Column(
                Modifier.weight(1f)
                    .then(
                        if (model.mainTab != null || page == Page.FILTERS) Modifier
                        else
                            Modifier.clickable {
                                model.sheet =
                                    if (model.sheet == Sheet.FULL) Sheet.PARTIAL else Sheet.FULL
                            },
                    ),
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
        if (headerApply) ApplyFilters(model, inHeader = true)
        else if (compact)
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
    FavoriteStar(active) { model.star(stop) }
}

@Composable
internal fun FavoriteStar(active: Boolean, onClick: () -> Unit) {
    IconButton(onClick = onClick) {
        if (active) Icon(Icons.Default.Star, tr("Retirer des favoris"), tint = Color(0xFFD59B00))
        else Symbol(R.drawable.ht_star, label = tr("Ajouter aux favoris"))
    }
}

@Composable
internal fun HomeSheet(model: NativeDashboard, short: Boolean) {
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
        } else
            item("plan", "planner") {
                PlannerSheet(model, short)
                HorizontalDivider(
                    Modifier.padding(top = 20.dp),
                    color = MaterialTheme.colorScheme.outlineVariant,
                )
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
                if (model.loadingArea) BusyWave()
                else
                    Caption(
                        if (model.offline) tr("Hors connexion") else tr("Aucun arrêt à proximité"),
                    )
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
