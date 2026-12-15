package com.nxtaigen.mytec

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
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
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONObject

internal class RiderGuide(data: JSONObject) {
    data class Step(val kind: String, val title: String, val body: String)

    data class Edition(val id: String, val title: String, val lines: List<String>)

    val steps =
        data.list("steps").map {
            Step(it.getString("kind"), it.getString("title"), it.getString("body"))
        }
    val notes =
        data.list("notes").map { v ->
            val list = v.getJSONArray("lines")
            Edition(
                v.getString("id"),
                v.getString("title"),
                List(list.length()) { list.getString(it) },
            )
        }

    val latest
        get() = notes.first().id

    fun hasNews(welcomed: Boolean, seen: String?) = welcomed && seen != latest
}

internal enum class HelpPage {
    TOUR,
    NEWS,
}

@Composable
internal fun HelpOverlay(model: NativeDashboard) {
    val page = model.help ?: return
    val close = { model.help = null }
    Dialog(
        onDismissRequest = close,
        properties =
            DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Surface(Modifier.fillMaxSize()) {
            if (page == HelpPage.TOUR) GuideTour(model.guide, close, close, true)
            else NewsPage(model, close)
        }
    }
}

@Composable
internal fun NewsRow(model: NativeDashboard, dismissible: Boolean = false) {
    ListRow(
        tr("Nouveautés"),
        if (dismissible) tr(model.guide.notes.first().title) else null,
        R.drawable.ht_sparkles,
        chosen = model.hasNews,
        onClick = { model.openNews() },
    ) {
        if (dismissible)
            IconButton(onClick = model::readNews) { Icon(Icons.Default.Close, tr("Fermer")) }
        else Symbol(R.drawable.ht_chevron_right, size = 18)
    }
}

@Composable
private fun NewsPage(model: NativeDashboard, close: () -> Unit) {
    Column(
        Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(
            Modifier.widthIn(max = 550.dp).fillMaxWidth().padding(vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = close) { Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Retour")) }
            Text(
                tr("Nouveautés"),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            Mark(40)
        }
        Column(
            Modifier.widthIn(max = 540.dp)
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            model.guide.notes.forEachIndexed { index, edition ->
                val featured = index == 0
                val colors = MaterialTheme.colorScheme
                Surface(
                    shape = RoundedCornerShape(28.dp),
                    color = if (featured) colors.primaryContainer else colors.surfaceContainerLow,
                    contentColor = if (featured) colors.onPrimaryContainer else colors.onSurface,
                ) {
                    Column(
                        Modifier.fillMaxWidth().padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                    ) {
                        Text(
                            tr(edition.title),
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.semantics { heading() },
                        )
                        edition.lines.forEach { line ->
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Icon(Icons.Default.CheckCircle, null, Modifier.size(22.dp))
                                Text(tr(line), style = MaterialTheme.typography.bodyLarge)
                            }
                        }
                    }
                }
            }
        }
        Primary(
            tr("Compris"),
            Modifier.widthIn(max = 540.dp).padding(vertical = 12.dp),
            onClick = close,
        )
    }
}

// The examples use the actual icons, actions and colours of the map.
// They never start a route, request access or change real favourites.
@Composable
internal fun GuideTour(
    guide: RiderGuide,
    back: () -> Unit,
    finish: () -> Unit,
    replay: Boolean = false,
) {
    var page by rememberSaveable { mutableIntStateOf(0) }
    val last = page == guide.steps.lastIndex
    val previous: () -> Unit = { if (page > 0) page-- else back() }
    BackHandler(onBack = previous)
    val color = MaterialTheme.colorScheme
    Box(Modifier.fillMaxSize().safeDrawingPadding(), contentAlignment = Alignment.Center) {
        Column(
            Modifier.widthIn(max = 540.dp)
                .fillMaxSize()
                .padding(horizontal = 20.dp, vertical = 8.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = previous) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Retour"))
                }
                Row(
                    Modifier.weight(1f)
                        .padding(horizontal = 6.dp)
                        .progressSemantics((page + 1f) / guide.steps.size),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    for (n in guide.steps.indices) Box(
                        Modifier.weight(if (page == n) 2f else 1f)
                            .height(7.dp)
                            .clip(CircleShape)
                            .background(
                                if (n <= page) color.primary else color.surfaceContainerHigh,
                            ),
                    )
                }
                TextButton(onClick = finish) {
                    Text(if (replay) tr("Fermer") else tr("Passer le tutoriel"))
                }
            }
            AnimatedContent(
                targetState = page,
                modifier = Modifier.fillMaxWidth().weight(1f),
                label = "Tutoriel",
            ) { n ->
                val step = guide.steps[n]
                Column(
                    Modifier.fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(vertical = 18.dp),
                    verticalArrangement = Arrangement.spacedBy(18.dp, Alignment.CenterVertically),
                ) {
                    PracticeCard(step.kind)
                    Text(
                        tr(step.title),
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.ExtraBold,
                        modifier =
                            Modifier.semantics {
                                heading()
                                liveRegion = LiveRegionMode.Polite
                            },
                    )
                    Text(
                        tr(step.body),
                        style = MaterialTheme.typography.bodyLarge,
                        color = color.onSurfaceVariant,
                    )
                }
            }
            Primary(
                if (!last) tr("Suivant") else if (replay) tr("Compris") else tr("Ouvrir la carte"),
                modifier = Modifier.padding(vertical = 8.dp),
                icon = if (last) R.drawable.ht_map else null,
            ) {
                if (last) finish() else page++
            }
        }
    }
}

@Composable
private fun PracticeCard(kind: String) {
    val stop = kind == "stop"
    val arrive = kind == "arrive"
    val filter = kind == "line"
    val backdrop =
        when (kind) {
            "stop" -> Color(0xFF14366B)
            "arrive" -> Color(0xFF006658)
            "line" -> Color(0xFF44388A)
            else -> Ink
        }
    Surface(
        Modifier.fillMaxWidth(),
        shape =
            RoundedCornerShape(
                topStart = 38.dp,
                topEnd = 38.dp,
                bottomEnd = 38.dp,
                bottomStart = 12.dp,
            ),
        color = backdrop,
        contentColor = Color.White,
    ) {
        Column(
            Modifier.padding(20.dp).heightIn(min = 160.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp, Alignment.CenterVertically),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Surface(color = Sun, contentColor = Ink, shape = RoundedCornerShape(17.dp)) {
                    Symbol(
                        when (kind) {
                            "stop" -> R.drawable.ht_map_pin
                            "arrive" -> R.drawable.ht_route
                            "line" -> R.drawable.ht_sliders_horizontal
                            else -> R.drawable.ht_navigation
                        },
                        size = 28,
                        modifier = Modifier.padding(11.dp),
                    )
                }
                Text(
                    when (kind) {
                        "stop" -> tr("Arrêts à proximité")
                        "arrive" -> tr("Où vas-tu ?")
                        "line" -> tr("Transports")
                        else -> tr("Je suis à bord")
                    },
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                )
            }
            Surface(color = Color.White, contentColor = Ink, shape = RoundedCornerShape(22.dp)) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (arrive) Symbol(R.drawable.ht_clock_3)
                    else if (filter || !stop) ServiceBadge(if (filter) "M2" else "≈ M2", "#007B56")
                    else Symbol(R.drawable.ht_train_front_tunnel)
                    Text(
                        when (kind) {
                            "stop" -> "Sambre"
                            "arrive" -> tr("Arriver avant") + " · 08:30"
                            "line" -> "TEC"
                            else -> tr("Position estimée")
                        },
                        modifier = Modifier.weight(1f),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                    )
                    if (stop) {
                        var saved by rememberSaveable { mutableStateOf(false) }
                        IconToggleButton(checked = saved, onCheckedChange = { saved = it }) {
                            if (saved)
                                Icon(
                                    Icons.Default.Star,
                                    tr("Retirer des favoris"),
                                    tint = Color(0xFF916500),
                                )
                            else
                                Symbol(
                                    R.drawable.ht_star,
                                    label = tr("Ajouter aux favoris"),
                                    tint = Ink,
                                )
                        }
                    } else if (filter) Icon(Icons.Default.CheckCircle, null, tint = Ocean)
                }
            }
        }
    }
}
