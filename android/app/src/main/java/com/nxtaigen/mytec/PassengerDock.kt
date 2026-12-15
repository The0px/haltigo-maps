package com.nxtaigen.mytec

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal fun dockIndex(x: Float, y: Float, width: Int, height: Int, count: Int): Int? {
    if (width <= 0 || height <= 0 || count <= 0 || !x.isFinite() || !y.isFinite()) return null
    if (
        x < -height * 0.25f || x > width + height * 0.25f || y < -height * 0.4f || y > height * 1.4f
    )
        return null
    return (count * x / width).toInt().coerceIn(0, count - 1)
}

@Composable
internal fun PassengerDock(model: NativeDashboard, selected: Page, narrow: Boolean, height: Dp) {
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
    val palette = MaterialTheme.colorScheme
    val haptics = LocalHapticFeedback.current
    // Keep the full label at large system scales. Auto-size picks the largest
    // fitting size, but a scaled 9sp floor can itself exceed a cover-screen tab.
    val minimumLabel = with(LocalDensity.current) { minOf(9f, 10.dp.toSp().value).sp }
    var preview by remember(selected) { mutableStateOf<Int?>(null) }
    val current = entries.indexOfFirst { it.first == selected }.coerceAtLeast(0)
    val highlighted = preview ?: current
    Box(
        Modifier.fillMaxWidth().height(height).padding(horizontal = if (narrow) 10.dp else 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Surface(
            modifier = Modifier.widthIn(max = 426.dp).fillMaxWidth().height(height - 16.dp),
            color = palette.surfaceContainer,
            shape = CircleShape,
            shadowElevation = 5.dp,
            tonalElevation = 2.dp,
        ) {
            BoxWithConstraints(
                Modifier.fillMaxSize().padding(5.dp).selectableGroup().pointerInput(
                    model,
                    selected,
                ) {
                    fun previewAt(x: Float, y: Float) {
                        val next = dockIndex(x, y, size.width, size.height, entries.size)
                        if (next != null && next != (preview ?: current))
                            haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                        preview = next
                    }
                    // A drag previews the target. Commit once on release so a
                    // swipe cannot start a stack of searches or move the sheet.
                    try {
                        detectHorizontalDragGestures(
                            onDragStart = { previewAt(it.x, it.y) },
                            onDragCancel = { preview = null },
                            onDragEnd = {
                                val index = preview
                                preview = null
                                if (index != null && index != current)
                                    model.openTab(entries[index].first)
                            },
                        ) { change, _ ->
                            change.consume()
                            previewAt(change.position.x, change.position.y)
                        }
                    } finally {
                        preview = null
                    }
                },
            ) {
                val slot = maxWidth / entries.size
                val left by
                    animateDpAsState(
                        slot * highlighted,
                        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
                        label = "Dock",
                    )
                Box(
                    Modifier.offset(x = left)
                        .width(slot)
                        .fillMaxHeight()
                        .background(Sun, CircleShape),
                )
                Row(Modifier.fillMaxSize()) {
                    entries.forEachIndexed { index, (key, icon, title) ->
                        val active = index == highlighted
                        val ink = if (active) Ink else palette.onSurfaceVariant
                        Column(
                            modifier =
                                Modifier.weight(1f)
                                    .fillMaxHeight()
                                    .clip(CircleShape)
                                    .selectable(
                                        selected = index == current,
                                        role = Role.Tab,
                                        onClick = { model.openTab(key) },
                                    )
                                    .padding(horizontal = 4.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement =
                                Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                        ) {
                            BadgedBox(
                                badge = {
                                    if (key == Page.FILTERS && model.filter != MapFilter()) Badge()
                                },
                            ) {
                                Symbol(icon, size = 22, tint = ink)
                            }
                            Text(
                                title,
                                color = ink,
                                maxLines = 1,
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                autoSize =
                                    TextAutoSize.StepBased(
                                        minFontSize = minimumLabel,
                                        maxFontSize = if (narrow) 12.sp else 13.sp,
                                        stepSize = 0.5.sp,
                                    ),
                            )
                        }
                    }
                }
            }
        }
    }
}
