package com.nxtaigen.mytec

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp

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
        val wide =
            maxWidth >= 740.dp || (maxHeight < 530.dp && maxWidth >= 590.dp && keyboard == 0.dp)
        val column = if (wide) (maxWidth * 0.43f).coerceIn(318.dp, 452.dp) else maxWidth
        val available = (maxHeight - top - feet).coerceAtLeast(150.dp)
        val expanded = model.sheet == Sheet.FULL
        val compact = model.sheet == Sheet.COMPACT
        val open = model.page
        val guiding = model.follow == Follow.DRIVER || open == Page.GUIDANCE
        val banner = if (open == Page.HOME || guiding) 76.dp else 0.dp
        val height =
            if (wide || expanded) available
            else if (compact) {
                if (open == Page.HOME) 108.dp else 100.dp
            } else {
                val partial = if (open == Page.HOME) 306.dp else 350.dp
                minOf(partial, available * 0.48f).coerceAtLeast(156.dp)
            }
        val slide by
            animateDpAsState(available - height, animationSpec = tween(240), label = "Panneau")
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
                Modifier.align(Alignment.TopStart).width(column).fillMaxHeight().offset {
                    IntOffset(0, if (wide) 0 else (top + slide).roundToPx())
                },
            shape =
                if (wide) RoundedCornerShape(0.dp)
                else RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
            color = MaterialTheme.colorScheme.surface,
            shadowElevation = 12.dp,
        ) {
            Column(
                Modifier.fillMaxWidth()
                    .padding(top = if (wide) top else 0.dp)
                    .height((height - 2.dp).coerceAtLeast(92.dp)),
            ) {
                if (!wide) SheetHandle(model)
                SheetHeader(model, compact && !wide)
                if (model.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                model.problem?.let {
                    Text(
                        it,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier =
                            Modifier.padding(horizontal = 20.dp, vertical = 5.dp).semantics {
                                liveRegion = LiveRegionMode.Polite
                            },
                    )
                }
                key(open) {
                    if (wide || !compact || open == Page.HOME) {
                        when (open) {
                            Page.HOME -> HomeSheet(model)
                            Page.SEARCH -> SearchSheet(model)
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
                                        Page.FILTERS -> FiltersSheet(model)
                                        Page.SETTINGS -> SettingsSheet(model)
                                        Page.ALERTS -> AlertsSheet(model)
                                        else -> Unit
                                    }
                                }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TopBar(model: NativeDashboard, modifier: Modifier) {
    Surface(
        modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(26.dp),
        shadowElevation = 4.dp,
    ) {
        Row(
            Modifier.heightIn(min = 64.dp)
                .padding(start = 14.dp, end = 6.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Brand(model.city.name, Modifier.weight(1f))
            SymbolButton(R.drawable.ht_star, tr("Favoris")) { model.show(Page.FAVORITES) }
            Box {
                SymbolButton(R.drawable.ht_bell, tr("Perturbations")) { model.show(Page.ALERTS) }
                if (model.alerts.isNotEmpty())
                    Badge(Modifier.align(Alignment.TopEnd).padding(end = 9.dp, top = 8.dp))
            }
            SymbolButton(R.drawable.ht_settings, tr("Paramètres")) { model.show(Page.SETTINGS) }
        }
    }
}

@Composable
private fun MapDock(model: NativeDashboard, modifier: Modifier, tall: Boolean) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (tall) {
            if (model.follow != Follow.DRIVER && model.follow != Follow.GUIDE)
                CircleControl {
                    SymbolButton(R.drawable.ht_compass, tr("Orienter au nord")) {
                        model.focus(model.center, model.zoom)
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
                IconButton(onClick = model::locate) {
                    Symbol(
                        R.drawable.ht_locate_fixed,
                        tr("Ma position"),
                        tint =
                            if (model.follow == Follow.USER) MaterialTheme.colorScheme.primary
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
            .height(29.dp)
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
            Modifier.width(42.dp)
                .height(5.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.outlineVariant),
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
        else Symbol(R.drawable.ht_star, tr("Ajouter aux favoris"))
    }
}

@Composable
internal fun HomeSheet(model: NativeDashboard) {
    val places =
        remember(model.area.stops, model.fix?.point, model.center) {
            val near = model.fix?.point?.takeIf { it.distance(model.center) < 1500 } ?: model.center
            model.area.stops
                .sortedBy { it.point.distance(near) }
                .distinctBy { it.pin to it.operator }
                .take(8)
        }
    LazyColumn(
        Modifier.fillMaxWidth(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, bottom = 24.dp, top = 2.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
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
            item("plan", "primary") {
                Primary(tr("Où vas-tu ?"), icon = R.drawable.ht_route) { model.choose(Pick.TO) }
            }
        item("actions", "actions") {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                HomeAction(R.drawable.ht_clock_3, tr("Horaires")) { model.choose(Pick.TIMETABLE) }
                HomeAction(
                    R.drawable.ht_sliders_horizontal,
                    model.filter.label().ifBlank { tr("Transports") },
                    selected = model.filter != MapFilter(),
                ) {
                    model.show(Page.FILTERS)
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
        item("close", "title") { Section(tr("Arrêts à proximité")) }
        if (places.isEmpty())
            item("none", "status") {
                Caption(if (model.offline) tr("Hors connexion") else tr("Aucun arrêt à proximité"))
            }
        items(places, key = { it.id }, contentType = { "station" }) { place ->
            StopRow(place, { model.openBoard(place) }) { StarButton(model, place) }
        }
    }
}

@Composable
private fun RowScope.HomeAction(
    @DrawableRes icon: Int,
    label: String,
    selected: Boolean = false,
    go: () -> Unit,
) {
    FilledTonalButton(
        onClick = go,
        modifier = Modifier.weight(1f).heightIn(min = 54.dp),
        colors =
            ButtonDefaults.filledTonalButtonColors(
                containerColor =
                    if (selected) MaterialTheme.colorScheme.primaryContainer
                    else MaterialTheme.colorScheme.surfaceContainerLow,
                contentColor =
                    if (selected) MaterialTheme.colorScheme.onPrimaryContainer
                    else MaterialTheme.colorScheme.onSurface,
            ),
        shape = RoundedCornerShape(19.dp),
        contentPadding = PaddingValues(6.dp, 12.dp),
    ) {
        Symbol(icon, size = 19)
        Spacer(Modifier.width(7.dp))
        Text(
            label,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Bold,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun GuidanceSign(model: NativeDashboard, modifier: Modifier) {
    val frame = model.frame.takeIf { model.page == Page.GUIDANCE }
    val bus = model.run?.service.takeIf { frame?.stage != Stage.WALK }
    val display = model.run?.display
    val time = model.time
    val call = display?.index?.let { model.run?.calls?.getOrNull(it) }
    val stop = if (frame == null && call != null) display.stopLabel(time) else null
    val top =
        when {
            model.inTunnel -> tr("Dans le tunnel")
            frame != null -> frame.warning ?: frame.source.label ?: frame.detail
            else -> listOfNotNull(stop, display?.label(time)).joinToString(" · ")
        }
    val title =
        when {
            frame != null -> frame.title
            stop != null && call != null -> call.stop.pin
            else -> bus?.destination ?: tr("Mon trajet")
        }
    val at =
        if (frame != null) frame.eta
        else if (call != null && stop != null) {
            if (display.index == 0) call.time.departure else call.time.arrival
        } else null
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
                        maxLines = 1,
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
