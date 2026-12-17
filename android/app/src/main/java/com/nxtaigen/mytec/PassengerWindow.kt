package com.nxtaigen.mytec

import android.view.Window
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker

// Activity and dialog windows have independent insets controllers. Both
// must use the passenger's palette even when it differs from Android's.
@Composable
internal fun PassengerBars(
    window: Window? = (LocalView.current.parent as? DialogWindowProvider)?.window,
    dark: Boolean = usesNightPalette(),
) {
    val configuration = LocalConfiguration.current
    LaunchedEffect(window, dark, configuration) {
        if (window != null) {
            WindowCompat.getInsetsController(window, window.decorView).apply {
                isAppearanceLightStatusBars = !dark
                isAppearanceLightNavigationBars = !dark
            }
        }
    }
}

// WindowManager reports a line as well as a non-zero-width physical hinge.
// Keep these coordinates in window pixels until the safe insets are known.
internal data class WindowFold(val vertical: Boolean, val from: Int, val to: Int, val extent: Int)

internal val LocalWindowFold = compositionLocalOf<WindowFold?> { null }

@Composable
internal fun windowFold(activity: ComponentActivity): WindowFold? {
    val fold by
        produceState<WindowFold?>(null, activity) {
            activity.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
                WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).collect { layout
                    ->
                    val feature =
                        layout.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull {
                            it.isSeparating ||
                                it.state == FoldingFeature.State.HALF_OPENED ||
                                it.occlusionType == FoldingFeature.OcclusionType.FULL
                        }
                    value = feature?.let {
                        val b = it.bounds
                        if (it.orientation == FoldingFeature.Orientation.VERTICAL)
                            WindowFold(true, b.left, b.right, b.height())
                        else WindowFold(false, b.top, b.bottom, b.width())
                    }
                }
            }
        }
    return fold
}

internal data class PaneSplit(val vertical: Boolean, val first: Dp, val second: Dp) {
    // When the keyboard fills the lower screen, keep the controls above it.
    val useFirst
        get() = second < 156.dp && first > second
}

internal fun WindowFold.split(
    width: Dp,
    height: Dp,
    left: Dp,
    top: Dp,
    density: Density,
): PaneSplit? =
    with(density) {
        val edge = if (vertical) left else top
        val length = if (vertical) width else height
        // Rotation may deliver a layout for the previous window for one frame.
        if (to < from || extent.toDp() < (if (vertical) height else width) - 2.dp) return null
        val before = from.toDp() - edge
        val after = length - (to.toDp() - edge)
        if (before < 112.dp || after <= 0.dp) return null
        val gap = if (vertical) 8.dp else 10.dp
        PaneSplit(vertical, before - gap, (after - gap).coerceAtLeast(0.dp))
    }

@Composable
internal fun BoxWithConstraintsScope.passengerSplit(
    insets: PaddingValues,
    height: Dp = maxHeight,
): PaneSplit? =
    LocalWindowFold.current?.split(
        maxWidth,
        height,
        insets.calculateLeftPadding(LayoutDirection.Ltr),
        insets.calculateTopPadding(),
        LocalDensity.current,
    )

// Keep a readable card on one physical half for single-task screens. If there
// is an example, use the other half to show it beside or above the controls.
@Composable
internal fun ReadingPane(
    example: (@Composable () -> Unit)? = null,
    leadWithExample: Boolean = false,
    content: @Composable (divided: Boolean, compact: Boolean) -> Unit,
) {
    val insets = WindowInsets.safeDrawing.asPaddingValues()
    val size = LocalWindowInfo.current.containerDpSize
    // Keep progress, the exercise and its action together on a flat tablet.
    // On a hinged device the split is measured against the entire window.
    val frame =
        if (LocalWindowFold.current == null && size.width >= 760.dp && size.height >= 740.dp)
            Modifier.padding(24.dp)
                .wrapContentSize()
                .sizeIn(
                    maxWidth = if (example == null) 580.dp else 948.dp,
                    maxHeight = if (LocalDensity.current.fontScale > 1.2f) 776.dp else 610.dp,
                )
                .fillMaxSize()
                .clip(MaterialTheme.shapes.extraLarge)
                .background(MaterialTheme.colorScheme.surfaceContainerLow)
        else Modifier
    BoxWithConstraints(
        Modifier.fillMaxSize().padding(insets).then(frame),
        contentAlignment = Alignment.Center,
    ) {
        val split =
            passengerSplit(insets)
                ?: if (example != null && maxWidth >= 712.dp && maxHeight >= 280.dp)
                    PaneSplit(true, maxWidth / 2 - 8.dp, maxWidth / 2 - 8.dp)
                else null
        val lead = leadWithExample && split?.vertical == true && !split.useFirst
        val primary =
            when {
                split == null -> Modifier
                lead -> Modifier.align(Alignment.CenterEnd).width(split.second)
                split.vertical -> Modifier.align(Alignment.CenterStart).width(split.first)
                split.useFirst -> Modifier.align(Alignment.TopCenter).height(split.first)
                else -> Modifier.align(Alignment.BottomCenter).height(split.second)
            }
        val aside =
            when {
                split == null || split.useFirst || example == null -> null
                lead -> Modifier.align(Alignment.CenterStart).width(split.first)
                split.vertical -> Modifier.align(Alignment.CenterEnd).width(split.second)
                else -> Modifier.align(Alignment.TopCenter).height(split.first)
            }
        val readingHeight =
            if (split != null && !split.vertical) {
                if (split.useFirst) split.first else split.second
            } else maxHeight
        val short = readingHeight < (416.dp * LocalDensity.current.fontScale.coerceIn(1f, 1.4f))
        Box(primary.fillMaxSize(), contentAlignment = Alignment.Center) {
            content(aside != null, short)
        }
        if (aside != null && example != null) {
            Box(aside.fillMaxSize(), contentAlignment = Alignment.Center) { example() }
        }
    }
}

// The lower half of a tabletop device is often as wide as a tablet but only
// as tall as a small phone in landscape. Give each task a readable column.
@Composable
internal fun PassengerColumns(
    gap: Dp,
    allowSplit: Boolean = true,
    first: @Composable (Boolean) -> Unit,
    second: @Composable (Boolean) -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val split =
            allowSplit && maxWidth >= 622.dp * LocalDensity.current.fontScale.coerceAtLeast(1f)
        val currentFirst by rememberUpdatedState(first)
        val currentSecond by rememberUpdatedState(second)
        // Keep the open date/time editor alive when the controls change column.
        val leading = remember { movableContentOf<Boolean> { currentFirst(it) } }
        val trailing = remember { movableContentOf<Boolean> { currentSecond(it) } }
        if (split) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(gap)) {
                    leading(true)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(gap)) {
                    trailing(true)
                }
            }
        } else {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gap)) {
                leading(false)
                trailing(false)
            }
        }
    }
}

@Composable
internal fun needsPaneDialog(): Boolean {
    val size = LocalWindowInfo.current.containerDpSize
    return LocalWindowFold.current != null || size.width < 370.dp || size.height < 520.dp
}

// A centred platform window can sit directly on a dividing hinge. Keep the
// Material controls together on a single panel with the actions always in reach.
@Composable
internal fun PassengerAlert(
    onDismissRequest: () -> Unit,
    confirmButton: @Composable () -> Unit,
    title: (@Composable () -> Unit)? = null,
    icon: (@Composable () -> Unit)? = null,
    text: (@Composable () -> Unit)? = null,
    dismissButton: (@Composable () -> Unit)? = null,
    keyboardAction: (@Composable () -> Unit)? = null,
) {
    if (!needsPaneDialog()) {
        AlertDialog(
            onDismissRequest = onDismissRequest,
            confirmButton = confirmButton,
            modifier = Modifier.widthIn(max = 394.dp),
            title = title,
            text = text,
            icon = icon,
            dismissButton = dismissButton,
        )
        return
    }
    Dialog(
        onDismissRequest = onDismissRequest,
        properties =
            DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        PassengerBars()
        Box(Modifier.fillMaxSize()) {
            Box(
                Modifier.matchParentSize()
                    .clearAndSetSemantics {}
                    .clickable(
                        interactionSource = null,
                        indication = null,
                        onClick = onDismissRequest,
                    ),
            )
            ReadingPane { _, _ ->
                BoxWithConstraints(Modifier.widthIn(max = 410.dp)) {
                    val panelHeight = maxHeight
                    val editing =
                        keyboardAction != null &&
                            panelHeight < 228.dp &&
                            WindowInsets.ime.asPaddingValues().calculateBottomPadding() > 0.dp
                    val edge = if (maxWidth < 384.dp || maxHeight < 320.dp) 0.dp else 10.dp
                    val padded =
                        if (editing) 6.dp
                        else if (title == null) 0.dp else if (maxWidth < 350.dp) 12.dp else 18.dp
                    Surface(
                        Modifier.padding(edge).fillMaxWidth(),
                        shape = AlertDialogDefaults.shape,
                        color = AlertDialogDefaults.containerColor,
                    ) {
                        Column(
                            Modifier.padding(
                                horizontal = padded,
                                vertical =
                                    if (editing) 0.dp else if (maxHeight < 340.dp) 4.dp else 10.dp,
                            ),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            if (
                                title != null &&
                                    !editing &&
                                    (panelHeight >=
                                        (if (keyboardAction == null) 235.dp else 334.dp) ||
                                        text == null)
                            ) {
                                Row(
                                    Modifier.fillMaxWidth().padding(vertical = 4.dp),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    icon?.invoke()
                                    ProvideTextStyle(MaterialTheme.typography.titleLarge, title)
                                }
                            }
                            if (text != null) {
                                // Keep exactly the same input node as the IME animates.
                                // In a short window place its Done action to the side.
                                Row(
                                    Modifier.weight(1f, fill = false).fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Box(
                                        Modifier.weight(1f),
                                        contentAlignment = Alignment.TopCenter,
                                    ) {
                                        ProvideTextStyle(MaterialTheme.typography.bodyMedium, text)
                                    }
                                    if (editing) keyboardAction?.invoke()
                                }
                            }
                            if (!editing)
                                FlowRow(
                                    Modifier.fillMaxWidth()
                                        .padding(horizontal = if (padded == 0.dp) 10.dp else 0.dp),
                                    horizontalArrangement =
                                        Arrangement.spacedBy(6.dp, Alignment.End),
                                    itemVerticalAlignment = Alignment.CenterVertically,
                                ) {
                                    dismissButton?.invoke()
                                    confirmButton()
                                }
                        }
                    }
                }
            }
        }
    }
}
