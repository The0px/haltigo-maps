package com.nxtaigen.mytec

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.*
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONObject

internal class RiderGuide(data: JSONObject) {
    data class Step(val kind: String, val title: String, val body: String)

    data class Edition(val id: String, val title: String, val lines: List<String>)

    val greeting = data.optJSONObject("greeting")?.let(::Greeting)
    val information = data.list("info").associate { it.getString("lang") to RiderInformation(it) }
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
        PassengerBars()
        Surface(Modifier.fillMaxSize()) {
            if (page == HelpPage.TOUR) GuideTour(model.guide, close, close, true)
            else ReadingPane { _, _ -> NewsPage(model, close) }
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
        Modifier.fillMaxSize().padding(horizontal = 18.dp),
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

@Composable
internal fun GuideProgress(
    index: Int,
    count: Int,
    back: (() -> Unit)?,
    close: (() -> Unit)? = null,
    replay: Boolean = false,
    compactExample: Boolean = false,
) {
    val progress by
        androidx.compose.animation.core.animateFloatAsState(
            targetValue = (index + 1f) / count,
            animationSpec = MaterialTheme.motionScheme.defaultEffectsSpec(),
            label = "Progression",
        )
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val labelSpace = maxWidth.value / LocalDensity.current.fontScale
        val tight = labelSpace < 317
        val label = tr("Étape {0} sur {1}", index + 1, count)
        Column {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (back != null)
                    IconButton(onClick = back) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Retour"))
                    }
                else
                    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                        Symbol(
                            R.drawable.ht_languages,
                            size = 23,
                            tint = MaterialTheme.colorScheme.primary,
                        )
                    }
                Text(
                    when {
                        compactExample && labelSpace > 276 ->
                            "${index+1}/$count · " + tr("Exemple à Charleroi")
                        tight -> "${index+1} / $count"
                        else -> label
                    },
                    modifier =
                        Modifier.weight(1f).clearAndSetSemantics { contentDescription = label },
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontWeight = FontWeight.Bold,
                )
                if (close != null) {
                    val skip = tr(if (replay) "Fermer" else "Passer le tutoriel")
                    if (tight || replay || compactExample)
                        IconButton(onClick = close) { Icon(Icons.Default.Close, skip) }
                    else
                        TextButton(onClick = close, contentPadding = PaddingValues(4.dp)) {
                            Text(skip)
                        }
                }
            }
            // Keep the entire track in the same place when the back/skip
            // actions change, including in long translations.
            LinearProgressIndicator(
                progress = { progress },
                modifier = Modifier.fillMaxWidth().clearAndSetSemantics {},
                trackColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            )
        }
    }
}

@Composable
private fun LessonPane(
    page: Int,
    divided: Boolean,
    modifier: Modifier,
    compact: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    BoxWithConstraints(modifier) {
        // Align both headings to a common lesson area. A result can appear
        // below a control without moving the control under the rider's finger.
        val inset = if (compact) 6.dp else 14.dp
        val available = maxHeight - 304.dp * LocalDensity.current.fontScale
        val top = if (divided) (available / 2).coerceAtLeast(inset) else inset
        Column(
            Modifier.fillMaxSize()
                .verticalScroll(key(page) { rememberScrollState() })
                .padding(top = top, bottom = inset),
            verticalArrangement = Arrangement.spacedBy(if (compact) 6.dp else 15.dp),
            content = content,
        )
    }
}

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
    // Keep an exercise's state when its card moves across a hinge. No exercise
    // writes to the dashboard, asks for permissions or starts a real journey.
    val example = remember {
        movableContentOf { kind: String, compact: Boolean -> PracticeCard(kind, compact) }
    }
    ReadingPane(
        example = {
            LessonPane(
                page,
                divided = true,
                modifier =
                    Modifier.widthIn(max = 540.dp).fillMaxHeight().padding(horizontal = 16.dp),
            ) {
                example(guide.steps[page].kind, false)
            }
        },
    ) { divided, compact ->
        val brief = compact && !divided
        Column(
            Modifier.widthIn(max = 520.dp)
                .fillMaxSize()
                .padding(
                    horizontal = if (compact) 12.dp else 18.dp,
                    vertical = if (compact) 3.dp else 6.dp,
                ),
        ) {
            GuideProgress(page, guide.steps.size, previous, finish, replay, brief)
            val step = guide.steps[page]
            LessonPane(page, divided, Modifier.fillMaxWidth().weight(1f), compact) {
                Text(
                    tr(step.title),
                    style =
                        if (compact) MaterialTheme.typography.titleMedium
                        else MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.ExtraBold,
                    modifier =
                        Modifier.semantics {
                            heading()
                            liveRegion = LiveRegionMode.Polite
                        },
                )
                if (brief) example(step.kind, true)
                Text(
                    tr(
                        if (brief)
                            when (step.kind) {
                                "stop" -> "L’étoile garde cet arrêt dans tes favoris."
                                "arrive" -> "Essaie « Arriver avant ». La marche est comprise."
                                "line" -> "Touche M2 pour voir cette ligne seule."
                                "ride" -> "Monte et suis les arrêts."
                                else -> step.body
                            }
                        else step.body,
                    ),
                    style =
                        if (compact) MaterialTheme.typography.bodyMedium
                        else MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (!divided && !brief) example(step.kind, false)
            }
            Primary(
                if (!last) tr("Suivant") else if (replay) tr("Compris") else tr("Ouvrir la carte"),
                modifier = Modifier.padding(vertical = if (compact) 2.dp else 6.dp),
                icon = if (last) R.drawable.ht_map else R.drawable.ht_chevron_right,
            ) {
                if (last) finish() else page++
            }
        }
    }
}

@Composable
private fun PracticeCard(kind: String, compact: Boolean) {
    val palette = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(28.dp),
        color = palette.primaryContainer,
        contentColor = palette.onPrimaryContainer,
    ) {
        Column(
            Modifier.padding(if (compact) 4.dp else 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (!compact)
                Row(
                    Modifier.padding(start = 5.dp, top = 3.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Symbol(R.drawable.ht_map_pin, size = 17)
                    Text(
                        tr("Exemple à Charleroi"),
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                    )
                }
            Surface(color = palette.surface, shape = RoundedCornerShape(20.dp)) {
                Column(
                    Modifier.fillMaxWidth().padding(if (compact) 4.dp else 12.dp),
                    verticalArrangement = Arrangement.spacedBy(if (compact) 4.dp else 10.dp),
                ) {
                    when (kind) {
                        "stop" -> PracticeStop(compact)
                        "arrive" -> PracticeTime(compact)
                        "line" -> PracticeLine(compact)
                        else -> PracticeRide(compact)
                    }
                }
            }
        }
    }
}

@Composable
private fun PracticeDeparture(name: String = "M2") {
    val color = metroTone(name) ?: Ocean
    val destination =
        when (name) {
            "M3" -> "Gosselies"
            "M4" -> "Soleilmont"
            else -> "Anderlues"
        }
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ServiceBadge(name, "#%06X".format(color.toArgb() and 0xffffff), "metro")
        Text(destination, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge)
        Text("08:02", fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun PracticeStop(compact: Boolean) {
    var saved by rememberSaveable { mutableStateOf(false) }
    var departures by rememberSaveable { mutableStateOf(false) }
    if (!compact)
        Text(
            tr("Arrêts à proximité"),
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.Bold,
        )
    ListRow(
        "Waterloo",
        "TEC · " + tr("Métro"),
        iconFor("metro"),
        onClick = { departures = !departures },
    ) {
        FavoriteStar(saved) { saved = !saved }
    }
    if (saved)
        Text(
            tr("Ajouté aux favoris"),
            color = MaterialTheme.colorScheme.tertiary,
            style = MaterialTheme.typography.labelLarge,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
    if (departures) {
        HorizontalDivider()
        Text(tr("Prochains départs"), style = MaterialTheme.typography.titleSmall)
        PracticeDeparture()
    }
}

@Composable
private fun PracticeTime(compact: Boolean) {
    var reversed by rememberSaveable { mutableStateOf(false) }
    var arrive by rememberSaveable { mutableStateOf(false) }
    var minute by rememberSaveable { mutableIntStateOf(15) }
    val time = "08:" + minute.toString().padStart(2, '0')
    if (!compact)
        JourneyFields(
            if (reversed) "Fontaine" else "Waterloo",
            if (reversed) "Waterloo" else "Fontaine",
            null,
            null,
            { reversed = !reversed },
        )
    ScheduleChoices(arrive, sample = time) { arrive = it }
    if (arrive) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                tr("Arrivée à {0}", time),
                Modifier.weight(1f),
                style = MaterialTheme.typography.labelLarge,
            )
            FilledTonalIconButton(onClick = { minute -= 5 }, enabled = minute > 0) { Text("−5") }
            FilledTonalIconButton(onClick = { minute += 5 }, enabled = minute < 55) { Text("+5") }
        }
    }
}

@Composable
private fun PracticeLine(compact: Boolean) {
    var line by rememberSaveable { mutableStateOf("") }
    if (!compact)
        Text(
            "TEC · " + tr("Métro"),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
        )
    MetroChoices(line) { line = it }
    if (line.isNotEmpty()) {
        Text(
            tr("Ligne {0} sélectionnée", line),
            color = MaterialTheme.colorScheme.tertiary,
            style = MaterialTheme.typography.labelLarge,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
        PracticeDeparture(line)
    }
}

@Composable
private fun PracticeRide(compact: Boolean) {
    var riding by rememberSaveable { mutableStateOf(false) }
    if (!compact) PracticeDeparture()

    Surface(
        Modifier.fillMaxWidth(),
        color = Ink,
        contentColor = Color.White,
        shape = RoundedCornerShape(18.dp),
    ) {
        Column(
            Modifier.padding(horizontal = 14.dp, vertical = if (compact) 4.dp else 14.dp),
            verticalArrangement = Arrangement.spacedBy(if (compact) 1.dp else 5.dp),
        ) {
            Text(
                tr(if (riding) "Prochain arrêt" else "Départ"),
                style = MaterialTheme.typography.labelMedium,
            )
            Row {
                Text(
                    if (riding) "Palais" else "Waterloo",
                    Modifier.weight(1f),
                    fontWeight = FontWeight.Bold,
                )
                Text(if (riding) "≈ 08:04" else "08:02", color = Sun, fontWeight = FontWeight.Bold)
            }
        }
    }
    Primary(
        tr(if (riding) "Recommencer" else "Je suis à bord"),
        icon = R.drawable.ht_train_front_tunnel,
    ) {
        riding = !riding
    }
}
