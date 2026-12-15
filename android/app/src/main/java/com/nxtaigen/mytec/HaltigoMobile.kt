package com.nxtaigen.mytec

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.selection.toggleable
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
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.toColorInt

internal val Sun = Color(0xFFFFCF26)
internal val Ink = Color(0xFF121C38)
internal val Paper = Color(0xFFF0F4FD)
internal val Ocean = Color(0xFF174FC3)

private val Light =
    lightColorScheme(
        primary = Ocean,
        onPrimary = Color.White,
        primaryContainer = Color(0xFFDCE7FF),
        onPrimaryContainer = Color(0xFF103D87),
        secondary = Color(0xFF655319),
        secondaryContainer = Color(0xFFFFECAC),
        onSecondaryContainer = Color(0xFF433400),
        tertiary = Color(0xFF006B55),
        tertiaryContainer = Color(0xFFBDF5E0),
        onTertiaryContainer = Color(0xFF004635),
        background = Paper,
        onBackground = Ink,
        surface = Color(0xFFFBFCFF),
        onSurface = Ink,
        surfaceContainerLowest = Color.White,
        surfaceContainerLow = Paper,
        surfaceContainer = Color(0xFFECEEF4),
        surfaceContainerHigh = Color(0xFFE5E9F0),
        surfaceContainerHighest = Color(0xFFDBE0ED),
        surfaceVariant = Color(0xFFE5E9F0),
        onSurfaceVariant = Color(0xFF525F75),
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
        surface = Color(0xFF161A23),
        onSurface = Color(0xFFF4F6FE),
        background = Color(0xFF10131C),
        surfaceContainerLow = Color(0xFF212633),
        surfaceContainer = Color(0xFF292F3D),
        surfaceContainerHigh = Color(0xFF33394B),
        onSurfaceVariant = Color(0xFFC1C9DA),
        outlineVariant = Color(0xFF343E50),
    )

@Composable
internal fun HaltigoMobile(model: NativeDashboard) {
    val dark = isSystemInDarkTheme()
    MaterialExpressiveTheme(colorScheme = if (dark) Night else Light) {
        key(model.language) {
            BackHandler(
                enabled =
                    model.intro > 0 && !model.welcomed ||
                        model.welcomed && (model.page != Page.HOME || model.sheet != Sheet.COMPACT),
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
    label: String? = null,
    size: Int = 22,
    tint: Color = LocalContentColor.current,
    modifier: Modifier = Modifier,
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
    IconButton(onClick = onClick) { Symbol(icon, text) }
}

@Composable
internal fun Section(title: String) {
    Text(
        title,
        Modifier.padding(top = 10.dp, bottom = 3.dp).semantics { heading() },
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.ExtraBold,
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
        val tight =
            maxWidth < 178.dp || androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.18
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Mark(if (tight) 36 else 42)
            if (showName)
                Column(Modifier.weight(1f)) {
                    Text(
                        if (tight) "Haltigo" else "Haltigo Maps",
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
        modifier = modifier.fillMaxWidth().heightIn(min = 56.dp),
        enabled = enabled,
        colors = ButtonDefaults.buttonColors(containerColor = Sun, contentColor = Ink),
        shape = RoundedCornerShape(22.dp),
        contentPadding = PaddingValues(14.dp, 12.dp),
    ) {
        icon?.let {
            Symbol(it)
            Spacer(Modifier.width(10.dp))
        }
        Text(label, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
    }
}

@Composable
internal fun RowSymbol(@DrawableRes icon: Int, active: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    val (bg, fg) =
        when (icon) {
            R.drawable.ht_train_front -> Color(0xFF164FB8) to Color.White
            R.drawable.ht_train_front_tunnel -> Color(0xFF5C37B2) to Color.White
            R.drawable.ht_tram_front -> Color(0xFF006658) to Color.White
            R.drawable.ht_bus_front -> Sun to Ink
            R.drawable.ht_sparkles -> Ink to Sun
            R.drawable.ht_shield_check,
            R.drawable.ht_bell,
            R.drawable.ht_audio_lines,
            R.drawable.ht_smartphone -> colors.tertiaryContainer to colors.onTertiaryContainer
            R.drawable.ht_languages,
            R.drawable.ht_book_open -> colors.secondaryContainer to colors.onSecondaryContainer
            else ->
                if (active) colors.primary to colors.onPrimary
                else colors.primaryContainer to colors.onPrimaryContainer
        }
    Surface(
        modifier = Modifier.size(42.dp),
        shape =
            when (icon) {
                R.drawable.ht_train_front,
                R.drawable.ht_map_pin -> CircleShape
                R.drawable.ht_train_front_tunnel ->
                    RoundedCornerShape(
                        topStart = 19.dp,
                        topEnd = 19.dp,
                        bottomStart = 19.dp,
                        bottomEnd = 6.dp,
                    )
                else -> RoundedCornerShape(14.dp)
            },
        color = bg,
        contentColor = fg,
    ) {
        Box(contentAlignment = Alignment.Center) { Symbol(icon, size = 23) }
    }
}

internal fun rowShape(index: Int, count: Int): RoundedCornerShape {
    val top = if (index <= 0) 24.dp else 6.dp
    val bottom = if (index >= count - 1) 24.dp else 6.dp
    return RoundedCornerShape(top, top, bottom, bottom)
}

@Composable
internal fun ListRow(
    title: String,
    detail: String? = null,
    @DrawableRes icon: Int? = null,
    chosen: Boolean = false,
    onClick: (() -> Unit)? = null,
    toggle: Boolean? = null,
    shape: RoundedCornerShape = RoundedCornerShape(22.dp),
    trailing: (@Composable () -> Unit)? = null,
) {
    val color =
        if (chosen) MaterialTheme.colorScheme.primaryContainer
        else MaterialTheme.colorScheme.surfaceContainerLow
    Surface(color = color, shape = shape) {
        Row(
            Modifier.fillMaxWidth()
                .then(
                    when {
                        onClick == null -> Modifier
                        toggle != null ->
                            Modifier.toggleable(toggle, role = Role.Switch) { onClick() }
                        else -> Modifier.clickable(role = Role.Button, onClick = onClick)
                    },
                )
                .heightIn(min = 54.dp)
                .padding(horizontal = 13.dp, vertical = if (trailing != null) 9.dp else 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icon != null) RowSymbol(icon, chosen || toggle == true)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    title,
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.SemiBold,
                )
                if (!detail.isNullOrBlank()) Caption(detail)
            }
            when {
                trailing != null -> trailing()
                chosen ->
                    Icon(
                        Icons.Default.CheckCircle,
                        tr("Sélectionné"),
                        tint = MaterialTheme.colorScheme.primary,
                    )
                onClick != null ->
                    Symbol(
                        R.drawable.ht_chevron_right,
                        size = 18,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
            }
        }
    }
}

@Composable
internal fun Option(
    text: String,
    selected: Boolean,
    help: String? = null,
    @DrawableRes icon: Int? = null,
    shape: RoundedCornerShape = RoundedCornerShape(22.dp),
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
internal fun ServiceBadge(label: String, hex: String, mode: String? = null) {
    val color =
        remember(hex) {
            runCatching { Color(hex.toColorInt()) }.getOrDefault(Ocean)
        }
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

private val languages = listOf("fr" to "Français", "nl" to "Nederlands", "de" to "Deutsch")

@Composable
internal fun LanguageList(model: NativeDashboard) {
    languages.forEach { (code, label) ->
        ListRow(label, chosen = model.language == code, onClick = { model.chooseLanguage(code) })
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
private fun Welcome(model: NativeDashboard) {
    val step = model.intro
    if (step >= 3) {
        GuideTour(model.guide, model::back, model::completeIntro)
        return
    }
    Box(Modifier.fillMaxSize().safeDrawingPadding(), contentAlignment = Alignment.Center) {
        Column(
            Modifier.widthIn(max = 540.dp)
                .fillMaxSize()
                .padding(horizontal = 24.dp, vertical = 14.dp),
        ) {
            Row(
                Modifier.fillMaxWidth().height(52.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (step > 0)
                    IconButton(onClick = model::back) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Retour"))
                    }
                for (n in 0..3) Box(
                    Modifier.weight(1f)
                        .height(6.dp)
                        .clip(CircleShape)
                        .background(
                            if (n <= step) Sun else MaterialTheme.colorScheme.surfaceContainerHigh,
                        ),
                )
            }
            AnimatedContent(
                targetState = step,
                modifier = Modifier.weight(1f).fillMaxWidth(),
                label = "Introduction",
            ) { index ->
                Column(
                    Modifier.fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (index == 0) {
                        Spacer(Modifier.height(8.dp))
                        Mark(72)
                        Text(
                            "Haltigo Maps",
                            style = MaterialTheme.typography.headlineLarge,
                            fontWeight = FontWeight.ExtraBold,
                        )
                        Caption(tr("Tes transports en Belgique"))
                        Section(tr("Choisis ta langue"))
                        LanguageList(model)
                    } else {
                        Text(
                            when (index) {
                                1 -> tr("Ville de départ")
                                2 -> tr("Autorisations")
                                else -> tr("Comment ça marche")
                            },
                            style = MaterialTheme.typography.headlineMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        when (index) {
                            1 -> {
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
            if (step > 0) {
                Spacer(Modifier.height(10.dp))
                Primary(if (step == 2) tr("Découvrir Haltigo") else tr("Continuer")) {
                    model.intro++
                }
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
