package com.nxtaigen.mytec

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class DockItem(val page: Page, val icon: Int, val title: String)

internal fun dockIndex(
    x: Float,
    y: Float,
    width: Int,
    height: Int,
    count: Int,
    rtl: Boolean = false,
): Int? {
    if (width <= 0 || height <= 0 || count <= 0 || !x.isFinite() || !y.isFinite()) return null
    if (
        x < -height * 0.25f || x > width + height * 0.25f || y < -height * 0.4f || y > height * 1.4f
    )
        return null
    val index = (count * x / width).toInt().coerceIn(0, count - 1)
    return if (rtl) count - 1 - index else index
}

internal fun dockLeft(index: Float, width: Float, count: Int, rtl: Boolean): Float {
    if (count < 2 || width <= 0f) return 0f
    val position = index.coerceIn(0f, count - 1f)
    return (if (rtl) count - 1 - position else position) * (width / count)
}

@Composable
internal fun PassengerDock(model: NativeDashboard, selected: Page, narrow: Boolean, height: Dp) {
    val language = model.language
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val entries =
        remember(narrow, language) {
            listOf(
                DockItem(Page.HOME, R.drawable.ht_map, tr("Carte")),
                DockItem(
                    Page.SEARCH,
                    R.drawable.ht_clock_3,
                    if (language == "nl") tr("Départs") else tr("Horaires"),
                ),
                DockItem(Page.FAVORITES, R.drawable.ht_star, tr("Favoris")),
                DockItem(
                    Page.FILTERS,
                    R.drawable.ht_sliders_horizontal,
                    when {
                        narrow -> tr("Filtres")
                        language == "de" -> tr("Transport")
                        else -> tr("Transports")
                    },
                ),
            )
        }
    val palette = MaterialTheme.colorScheme
    val haptics = LocalHapticFeedback.current
    // Keep the full label at large system scales. Auto-size picks the largest
    // fitting size, but a scaled 9sp floor can itself exceed a cover-screen tab.
    val minimumLabel = with(LocalDensity.current) { minOf(9f, 10.dp.toSp().value).sp }
    var preview by remember(selected) { mutableStateOf<Int?>(null) }
    val current = entries.indexOfFirst { it.page == selected }.coerceAtLeast(0)
    val highlighted = preview ?: current
    // Keep progress in tab units so the highlight stays aligned through a fold or resize.
    val slot by
        animateFloatAsState(
            highlighted.toFloat(),
            animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
            label = "Dock",
        )
    Box(
        Modifier.fillMaxWidth().height(height).padding(horizontal = if (narrow) 10.dp else 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Surface(
            modifier = Modifier.widthIn(max = 426.dp).fillMaxWidth().height(height - 16.dp),
            color = palette.surfaceContainerLowest,
            border =
                androidx.compose.foundation.BorderStroke(
                    1.dp,
                    palette.outlineVariant.copy(alpha = .68f),
                ),
            shape = CircleShape,
            shadowElevation = 7.dp,
        ) {
            // The sheet already handles the system navigation inset. Keep Material’s
            // tab semantics, pressed feedback and sizing, and slide one shared highlight.
            ShortNavigationBar(
                containerColor = Color.Transparent,
                windowInsets = WindowInsets(0, 0, 0, 0),
                modifier =
                    Modifier.fillMaxSize()
                        .padding(4.dp)
                        // The bar measures each item against its own minimum width.
                        // Let items share the bounded space inside the full-width Surface.
                        .wrapContentWidth()
                        .pointerInput(
                            model,
                            selected,
                            rtl,
                        ) {
                            fun previewAt(x: Float, y: Float) {
                                val next =
                                    dockIndex(x, y, size.width, size.height, entries.size, rtl)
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
                                            model.openTab(entries[index].page)
                                    },
                                ) { change, _ ->
                                    change.consume()
                                    previewAt(change.position.x, change.position.y)
                                }
                            } finally {
                                preview = null
                            }
                        }
                        .drawBehind {
                            val cell = Size(size.width / entries.size, size.height)
                            drawRoundRect(
                                color = Sun,
                                topLeft = Offset(dockLeft(slot, size.width, entries.size, rtl), 0f),
                                size = cell,
                                cornerRadius =
                                    CornerRadius(minOf(cell.minDimension / 2f, 27.dp.toPx())),
                            )
                        },
            ) {
                entries.forEachIndexed { index, (key, icon, title) ->
                    val active = index == highlighted
                    val ink = if (active) Ink else palette.onSurfaceVariant
                    ShortNavigationBarItem(
                        selected = index == current,
                        onClick = { model.openTab(key) },
                        modifier = Modifier.fillMaxHeight(),
                        colors =
                            ShortNavigationBarItemDefaults.colors(
                                selectedIndicatorColor = Color.Transparent,
                            ),
                        icon = {
                            BadgedBox(
                                badge = {
                                    if (key == Page.FILTERS && model.filter != MapFilter()) {
                                        val name = model.filter.line?.name
                                        if (name != null && name.length <= 4 && !narrow) {
                                            Badge(
                                                containerColor = Ink,
                                                contentColor =
                                                    androidx.compose.ui.graphics.Color.White,
                                            ) {
                                                Text(
                                                    name,
                                                    fontSize = 10.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    maxLines = 1,
                                                )
                                            }
                                        } else Badge(containerColor = palette.primary)
                                    }
                                },
                            ) {
                                Symbol(icon, size = 23, tint = ink)
                            }
                        },
                        label = {
                            Text(
                                title,
                                modifier = Modifier.padding(horizontal = 4.dp),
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
                        },
                    )
                }
            }
        }
    }
}
