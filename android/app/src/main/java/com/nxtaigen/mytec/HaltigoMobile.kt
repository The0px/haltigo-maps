package com.nxtaigen.mytec

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.animation.*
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.toColorInt

internal val Sun = Color(0xFFFFCF26)
internal val Ink = Color(0xFF1C1D25)
internal val Paper = Color(0xFFF3F5F8)
internal val Ocean = Color(0xFF2055BB)

private val Light =
    lightColorScheme(
        primary = Ocean,
        onPrimary = Color.White,
        primaryContainer = Color(0xFFDCE7FF),
        onPrimaryContainer = Color(0xFF103D87),
        secondary = Color(0xFF655319),
        secondaryContainer = Color(0xFFFFF2C2),
        onSecondaryContainer = Color(0xFF433400),
        tertiary = Color(0xFF006B55),
        tertiaryContainer = Color(0xFFBDF5E0),
        onTertiaryContainer = Color(0xFF004635),
        background = Paper,
        onBackground = Ink,
        surface = Color(0xFFFFFFFF),
        onSurface = Ink,
        surfaceContainerLowest = Color.White,
        surfaceContainerLow = Paper,
        surfaceContainer = Color(0xFFECF0F6),
        surfaceContainerHigh = Color(0xFFE5EAF3),
        surfaceContainerHighest = Color(0xFFDCE3EF),
        surfaceVariant = Color(0xFFE5E9F0),
        onSurfaceVariant = Color(0xFF595A62),
        outlineVariant = Color(0xFFDCE0EA),
    )
private val Night =
    darkColorScheme(
        primary = Color(0xFFA8C9FF),
        primaryContainer = Color(0xFF183D76),
        onPrimaryContainer = Color(0xFFD6E5FF),
        secondary = Sun,
        secondaryContainer = Color(0xFF564310),
        onSecondaryContainer = Color(0xFFFFEDB3),
        tertiary = Color(0xFF7EDAB8),
        tertiaryContainer = Color(0xFF004D40),
        onTertiaryContainer = Color(0xFFAAF1D7),
        surface = Color(0xFF131720),
        surfaceContainerLowest = Color(0xFF1B202C),
        surfaceContainerHighest = Color(0xFF364054),
        onPrimary = Color(0xFF071F49),
        onSecondary = Ink,
        onSurface = Color(0xFFF4F6FE),
        background = Color(0xFF10131C),
        surfaceContainerLow = Color(0xFF1E2430),
        surfaceContainer = Color(0xFF252C39),
        surfaceContainerHigh = Color(0xFF2D3545),
        onSurfaceVariant = Color(0xFFC1C9DA),
        outlineVariant = Color(0xFF343E50),
    )

@Composable
internal fun HaltigoMobile(model: NativeDashboard) {
    val dark = model.appearance.dark(isSystemInDarkTheme())
    PassengerBars(model.activity.window, dark)
    MaterialExpressiveTheme(colorScheme = if (dark) Night else Light) {
        CompositionLocalProvider(LocalWindowFold provides windowFold(model.activity)) {
            key(model.language) {
                BackHandler(
                    enabled =
                        model.intro > 0 && !model.welcomed ||
                            model.welcomed &&
                                (model.page != Page.HOME || model.sheet != Sheet.COMPACT),
                ) {
                    model.back()
                }
                Surface(Modifier.fillMaxSize()) {
                    if (!model.welcomed) Welcome(model)
                    else {
                        MapScreen(model)
                        HelpOverlay(model)
                    }
                }
            }
        }
    }
}

@Composable internal fun usesNightPalette() = MaterialTheme.colorScheme.surface.luminance() < 0.18f

@Composable
internal fun Mark(size: Int = 42) {
    Image(
        painterResource(R.drawable.app_icon),
        null,
        Modifier.size(size.dp).clip(RoundedCornerShape(29)),
    )
}

@Composable
internal fun Symbol(
    @DrawableRes id: Int,
    modifier: Modifier = Modifier,
    label: String? = null,
    size: Int = 22,
    tint: Color = LocalContentColor.current,
) {
    Icon(painterResource(id), label, modifier.size(size.dp), tint = tint)
}

@DrawableRes
internal fun iconFor(mode: String?) =
    when (mode) {
        "train" -> R.drawable.ht_train_front
        "bus" -> R.drawable.ht_bus_front
        "tram" -> R.drawable.ht_tram_front
        "metro" -> R.drawable.ht_train_front_tunnel
        else -> R.drawable.ht_map_pin
    }

@Composable
internal fun SymbolButton(@DrawableRes icon: Int, text: String, onClick: () -> Unit) {
    IconButton(onClick = onClick) { Symbol(icon, label = text) }
}

@Composable
internal fun Section(title: String) {
    Text(
        title,
        Modifier.padding(top = 9.dp, bottom = 3.dp).semantics { heading() },
        style = MaterialTheme.typography.titleLarge,
        fontSize = 19.sp,
        letterSpacing = (-0.5).sp,
        fontWeight = FontWeight.Bold,
    )
}

@Composable
internal fun Caption(value: String, modifier: Modifier = Modifier) {
    Text(
        value,
        modifier,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
internal fun Brand(label: String, modifier: Modifier = Modifier) {
    BoxWithConstraints(modifier) {
        val showName = maxWidth > 88.dp
        val tight = maxWidth < 186.dp || LocalDensity.current.fontScale > 1.18
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Mark(if (tight) 34 else 38)
            if (showName)
                Column(Modifier.weight(1f)) {
                    Text(
                        androidx.compose.ui.text.buildAnnotatedString {
                            append("Haltigo")
                            if (!tight) {
                                pushStyle(
                                    androidx.compose.ui.text.SpanStyle(
                                        fontWeight = FontWeight.Medium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    ),
                                )
                                append(" Maps")
                                pop()
                            }
                        },
                        fontSize = if (tight) 18.sp else 20.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = (-0.7).sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        label,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
        }
    }
}

@Composable
internal fun Primary(
    label: String,
    modifier: Modifier = Modifier,
    @DrawableRes icon: Int? = null,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    Button(
        onClick = onClick,
        modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
        enabled = enabled,
        colors = ButtonDefaults.buttonColors(containerColor = Sun, contentColor = Ink),
        shapes = ButtonDefaults.shapes(),
        contentPadding =
            ButtonDefaults.contentPaddingFor(ButtonDefaults.MinHeight, hasStartIcon = icon != null),
    ) {
        icon?.let {
            Symbol(it, size = 20)
            Spacer(Modifier.width(ButtonDefaults.iconSpacingFor(ButtonDefaults.MinHeight)))
        }
        Text(
            label,
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.labelLarge,
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
        )
    }
}

@Composable
internal fun RowSymbol(@DrawableRes icon: Int, active: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    val (bg, fg) =
        when (icon) {
            R.drawable.ht_locate_fixed,
            R.drawable.ht_languages,
            R.drawable.ht_book_open,
            R.drawable.ht_train_front -> colors.primaryContainer to colors.onPrimaryContainer
            R.drawable.ht_audio_lines,
            R.drawable.ht_box,
            R.drawable.ht_layers,
            R.drawable.ht_train_front_tunnel ->
                if (usesNightPalette()) Color(0xFF43316D) to Color(0xFFEDE4FF)
                else Color(0xFFE9E1FF) to Color(0xFF543197)
            R.drawable.ht_footprints,
            R.drawable.ht_smartphone,
            R.drawable.ht_shield_check,
            R.drawable.ht_users,
            R.drawable.ht_tram_front -> colors.tertiaryContainer to colors.onTertiaryContainer
            R.drawable.ht_map_pin,
            R.drawable.ht_building_complex,
            R.drawable.ht_bus_front -> colors.secondaryContainer to colors.onSecondaryContainer
            R.drawable.ht_bell ->
                if (usesNightPalette()) Color(0xFF622C3D) to Color(0xFFFFDAE0)
                else Color(0xFFFFDFE4) to Color(0xFF922742)
            R.drawable.ht_sparkles -> Ink to Sun
            else -> Color.Transparent to if (active) colors.primary else colors.onSurfaceVariant
        }
    if (bg == Color.Transparent) {
        Symbol(icon, size = 23, tint = fg)
    } else {
        Box(
            Modifier.size(38.dp).background(bg, RoundedCornerShape(13.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Symbol(icon, size = 21, tint = fg)
        }
    }
}

@Composable
internal fun rowShape(index: Int, count: Int) = ListItemDefaults.segmentedShapes(index, count)

@Composable
internal fun ListRow(
    title: String,
    detail: String? = null,
    @DrawableRes icon: Int? = null,
    chosen: Boolean = false,
    onClick: (() -> Unit)? = null,
    toggle: Boolean? = null,
    shape: ListItemShapes = rowShape(0, 1),
    trailing: (@Composable () -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val colors =
        ListItemDefaults.colors(
            containerColor = if (chosen) scheme.primaryContainer else scheme.surfaceContainerLow,
            selectedContainerColor = scheme.surfaceContainerLow,
            selectedContentColor = scheme.onSurface,
        )
    val symbol: (@Composable () -> Unit)? = icon?.let { resource ->
        { RowSymbol(resource, chosen || toggle == true) }
    }
    val description: (@Composable () -> Unit)? =
        detail?.takeIf { it.isNotBlank() }?.let { text -> { Caption(text) } }
    val action: (@Composable () -> Unit)? =
        trailing
            ?: when {
                chosen -> {
                    { Icon(Icons.Default.CheckCircle, tr("Sélectionné"), tint = scheme.primary) }
                }
                onClick != null -> {
                    {
                        Symbol(
                            R.drawable.ht_chevron_right,
                            size = 18,
                            tint = scheme.onSurfaceVariant,
                        )
                    }
                }
                else -> null
            }
    val headline: @Composable () -> Unit = {
        Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
    }
    val modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp)
    when {
        toggle != null && onClick != null ->
            SegmentedListItem(
                checked = toggle,
                onCheckedChange = { onClick() },
                modifier = modifier,
                shapes = shape,
                colors = colors,
                leadingContent = symbol,
                supportingContent = description,
                trailingContent = action,
                content = headline,
            )
        onClick != null ->
            SegmentedListItem(
                onClick = onClick,
                modifier = modifier,
                shapes = shape,
                colors = colors,
                leadingContent = symbol,
                supportingContent = description,
                trailingContent = action,
                content = headline,
            )
        else ->
            SegmentedListItem(
                modifier = modifier,
                shapes = shape,
                colors = colors,
                leadingContent = symbol,
                supportingContent = description,
                trailingContent = action,
                content = headline,
            )
    }
}

@Composable
internal fun Option(
    text: String,
    selected: Boolean,
    help: String? = null,
    @DrawableRes icon: Int? = null,
    shape: ListItemShapes = rowShape(0, 1),
    onChange: (Boolean) -> Unit,
) {
    ListRow(
        text,
        help,
        icon = icon,
        toggle = selected,
        shape = shape,
        onClick = { onChange(!selected) },
    ) {
        Switch(
            selected,
            onCheckedChange = null,
            thumbContent =
                if (selected) {
                    { Icon(Icons.Default.Check, null, Modifier.size(SwitchDefaults.IconSize)) }
                } else null,
        )
    }
}

/**
 * Connected segments keep the whole row tappable. On narrow screens reflow whole groups, not
 * individual labels.
 */
@Composable
internal fun <T> ChoiceStrip(
    choices: List<Pair<T, String>>,
    selected: T?,
    columns: Int = choices.size,
    allowClear: Boolean = false,
    icon: (@Composable (T, Boolean) -> Unit)? = null,
    stackIcons: Boolean = false,
    lineTint: ((T) -> Color?)? = null,
    onPick: (T) -> Unit,
) {
    val palette = MaterialTheme.colorScheme
    val scale = LocalDensity.current.fontScale
    val dark = usesNightPalette()
    val spacing = ButtonGroupDefaults.ConnectedSpaceBetween
    val colors =
        ToggleButtonDefaults.colors(
            containerColor = palette.surfaceContainerLow,
            contentColor = palette.onSurface,
            checkedContainerColor = if (icon != null) palette.primaryContainer else Sun,
            checkedContentColor = if (icon != null) palette.onPrimaryContainer else Ink,
        )
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val width = maxWidth.value / scale.coerceAtLeast(1f)
        val count =
            when {
                width < 164 -> 1
                columns == 4 && width < (if (icon != null) 274 else 260) -> 2
                columns == 3 && width < 251 && choices.any { it.second.length > 4 } -> 1
                else -> columns
            }
        val stack = stackIcons && count > 2
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            choices.chunked(count).forEach { row ->
                Row(
                    Modifier.fillMaxWidth().height(IntrinsicSize.Min),
                    horizontalArrangement = Arrangement.spacedBy(spacing),
                ) {
                    row.forEachIndexed { index, (id, label) ->
                        val active = id == selected
                        val tint = lineTint?.invoke(id)
                        val buttonColors =
                            if (tint != null) {
                                val contrast = if (tint.luminance() > 0.30) Ink else Color.White
                                ToggleButtonDefaults.colors(
                                    containerColor =
                                        tint
                                            .copy(alpha = if (dark) 0.23f else 0.13f)
                                            .compositeOver(palette.surface),
                                    contentColor =
                                        if (dark) Color.White.copy(alpha = .55f).compositeOver(tint)
                                        else
                                            Color.Black.copy(
                                                    alpha = if (contrast == Ink) .44f else .26f,
                                                )
                                                .compositeOver(tint),
                                    checkedContainerColor = tint,
                                    checkedContentColor = contrast,
                                )
                            } else colors
                        ToggleButton(
                            checked = active,
                            onCheckedChange = { if (!active || allowClear) onPick(id) },
                            modifier =
                                Modifier.weight(1f)
                                    .fillMaxHeight()
                                    .heightIn(min = 48.dp)
                                    .semantics {
                                        role = if (allowClear) Role.Checkbox else Role.RadioButton
                                    },
                            colors = buttonColors,
                            shapes =
                                when {
                                    row.size == 1 -> ToggleButtonDefaults.shapesFor(48.dp)
                                    index == 0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                                    index == row.lastIndex ->
                                        ButtonGroupDefaults.connectedTrailingButtonShapes()
                                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                                },
                            contentPadding =
                                PaddingValues(
                                    horizontal = if (count >= 3) 4.dp else 9.dp,
                                    vertical = 7.dp,
                                ),
                        ) {
                            if (stack) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    icon?.invoke(id, active)
                                    Text(
                                        label,
                                        style = MaterialTheme.typography.labelLarge,
                                        fontWeight =
                                            if (active) FontWeight.Bold else FontWeight.Medium,
                                    )
                                }
                            } else {
                                if (icon != null) {
                                    icon(id, active)
                                    Spacer(Modifier.width(5.dp))
                                }
                                Text(
                                    label,
                                    textAlign = TextAlign.Center,
                                    style =
                                        if (tint != null) MaterialTheme.typography.titleMedium
                                        else MaterialTheme.typography.labelLarge,
                                    fontWeight =
                                        if (active || tint != null) FontWeight.Bold
                                        else FontWeight.Medium,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun NoticeBox(title: String, detail: String? = null, error: Boolean = false) {
    Surface(
        Modifier.fillMaxWidth(),
        color =
            if (error) MaterialTheme.colorScheme.errorContainer
            else MaterialTheme.colorScheme.primaryContainer,
        shape = RoundedCornerShape(18.dp),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (!detail.isNullOrBlank()) Text(detail, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
internal fun serviceColor(hex: String) =
    remember(hex) {
        runCatching { Color(hex.toColorInt()) }.getOrDefault(Ocean)
    }

@Composable
internal fun ServiceBadge(label: String, hex: String, mode: String? = null) {
    val color = serviceColor(hex)
    Surface(
        shape = RoundedCornerShape(11.dp),
        color = color,
        contentColor = if (color.luminance() > 0.32f) Ink else Color.White,
    ) {
        Row(
            Modifier.padding(horizontal = 10.dp, vertical = 6.dp).widthIn(max = 140.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (mode != null) Symbol(iconFor(mode), size = 17)
            Text(
                label,
                fontWeight = FontWeight.Bold,
                style = MaterialTheme.typography.labelLarge,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private val languages = languageNames.toList()

@Composable
internal fun LanguageList(
    model: NativeDashboard,
    onPick: (String) -> Unit = model::chooseLanguage,
) {
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        languages.forEachIndexed { index, (code, label) ->
            ListRow(
                label,
                chosen = model.language == code,
                onClick = { onPick(code) },
                shape = rowShape(index, languages.size),
            )
        }
    }
}

@Composable
internal fun Regions(model: NativeDashboard) {
    val sections = remember(model.cities) { model.cities.groupBy { it.region } }
    listOf(
            "wallonia" to tr("Wallonie"),
            "brussels" to tr("Bruxelles-Capitale"),
            "flanders" to tr("Flandre"),
        )
        .forEach { (id, title) ->
            Section(title)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                sections[id].orEmpty().forEach { city ->
                    val selected = city == model.city
                    FilterChip(
                        selected = selected,
                        onClick = { model.chooseCity(city) },
                        label = { Text(city.name) },
                        leadingIcon =
                            if (selected) {
                                { Icon(Icons.Default.Done, null, Modifier.size(18.dp)) }
                            } else null,
                        shape = CircleShape,
                    )
                }
            }
        }
}

@Composable
internal fun PermissionList(model: NativeDashboard) {
    val p = model.permissions
    NoticeLinks(model)
    ListRow(
        tr("Ma position"),
        tr("Repère les arrêts proches et suis le trajet, même écran verrouillé."),
        R.drawable.ht_locate_fixed,
        p.gps,
        onClick = {
            if (p.gps) model.activity.appSettings()
            else model.activity.requestWelcomePermission("locate")
        },
    )
    ListRow(
        tr("Notifications"),
        tr("Un rappel à chaque arrêt pendant le trajet que tu démarres."),
        R.drawable.ht_bell,
        p.notifications,
        onClick = {
            if (p.notifications) model.activity.updateAction("notifications")
            else model.activity.requestWelcomePermission("notify")
        },
    )
    ListRow(
        tr("Détection des déplacements"),
        tr("Aide à reconnaître la marche et la montée à bord."),
        R.drawable.ht_footprints,
        p.motion,
        onClick = {
            if (p.motion) model.activity.appSettings()
            else model.activity.requestWelcomePermission("motion")
        },
    )
    Caption(tr("Tout est facultatif. Tu peux changer d’avis dans les paramètres."))
}

@Composable
private fun WelcomeBrand(showScene: Boolean = true) {
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Mark(54)
        Column(Modifier.weight(1f)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    "Haltigo Maps",
                    Modifier.weight(1f, fill = false),
                    style = MaterialTheme.typography.headlineSmall,
                    letterSpacing = (-0.7).sp,
                    fontWeight = FontWeight.ExtraBold,
                )
                Surface(
                    color = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                    shape = MaterialTheme.shapes.extraLarge,
                ) {
                    Text(
                        tr("Bêta"),
                        Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
            Caption(tr("Tes transports en Belgique"))
        }
    }
    if (showScene)
        Image(
            painterResource(R.drawable.ht_belgium),
            null,
            Modifier.fillMaxWidth().aspectRatio(408f / 156f).clip(MaterialTheme.shapes.extraLarge),
        )
}

@Composable
private fun Welcome(model: NativeDashboard) {
    val step = model.intro
    var playing by rememberSaveable { mutableStateOf(true) }
    var selection by rememberSaveable { mutableIntStateOf(0) }
    val pickLanguage: (String) -> Unit = { code ->
        playing = false
        selection++
        model.chooseLanguage(code)
    }
    if (step >= 3) {
        GuideTour(model.guide, model::back, model::completeIntro)
        return
    }
    ReadingPane(
        leadWithExample = true,
        example = {
            Column(
                Modifier.widthIn(max = 520.dp).verticalScroll(rememberScrollState()).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                WelcomeBrand()
            }
        },
    ) { divided, compact ->
        Column(
            Modifier.widthIn(max = 540.dp)
                .fillMaxSize()
                .padding(
                    horizontal = if (compact) 12.dp else 20.dp,
                    vertical = if (compact) 4.dp else 9.dp,
                ),
        ) {
            GuideProgress(step, 3, if (step > 0) model::back else null)
            AnimatedContent(
                targetState = step,
                modifier = Modifier.weight(1f).fillMaxWidth(),
                label = "Introduction",
            ) { index ->
                Column(
                    Modifier.fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(vertical = 10.dp),
                    verticalArrangement =
                        Arrangement.spacedBy(
                            if (compact) 5.dp else 12.dp,
                            if (divided || compact && index == 0) Alignment.CenterVertically
                            else Alignment.Top,
                        ),
                ) {
                    if (index == 0) {
                        if (!divided && !compact) WelcomeBrand(showScene = false)
                        key(selection) {
                            LanguageGreeting(model, compact, playing) { playing = !playing }
                        }
                        if (compact) {
                            ChoiceStrip(
                                languages,
                                model.language,
                                columns = 2,
                                onPick = pickLanguage,
                            )
                        } else {
                            LanguageList(model, pickLanguage)
                        }
                    } else {
                        Text(
                            when (index) {
                                1 -> tr("Ville de départ")
                                2 -> tr("Autorisations")
                                else -> tr("Comment ça marche")
                            },
                            style =
                                if (compact) MaterialTheme.typography.titleLarge
                                else MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.ExtraBold,
                        )
                        when (index) {
                            1 -> {
                                if (!compact)
                                    Caption(
                                        tr(
                                            "La carte s’ouvrira ici. Tu peux modifier ce choix dans les paramètres.",
                                        ),
                                    )
                                Regions(model)
                            }
                            2 -> PermissionList(model)
                        }
                    }
                }
            }
            Spacer(Modifier.height(if (compact) 4.dp else 10.dp))
            Primary(
                if (step == 2) tr("Découvrir Haltigo") else tr("Continuer"),
                icon = if (step == 2) R.drawable.ht_map else R.drawable.ht_chevron_right,
            ) {
                if (step == 0) AppLanguages.choose(model.activity, model.language)
                model.intro = step + 1
            }
        }
    }
}

@Preview(locale = "fr", showBackground = true, widthDp = 370)
@Composable
private fun BrandPreview() {
    MaterialExpressiveTheme(colorScheme = Light) {
        Surface {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Brand("Charleroi")
                Primary("Où vas-tu ?", icon = R.drawable.ht_route) {}
            }
        }
    }
}
