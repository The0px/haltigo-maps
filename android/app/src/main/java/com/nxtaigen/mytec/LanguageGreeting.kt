package com.nxtaigen.mytec

import android.animation.ValueAnimator
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path as InkPath
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import org.json.JSONObject

internal class Greeting(data: JSONObject) {
    class Stroke(data: JSONObject) {
        val start = data.getInt("start")
        val end = data.getInt("end")
        val points =
            data.getJSONArray("points").let { p ->
                FloatArray(p.length()) { p.getDouble(it).toFloat() }
            }
    }

    class Word(data: JSONObject) {
        val code = data.getString("code")
        val prompt = data.getString("prompt")
        val strokes = data.list("strokes").map(::Stroke)
    }

    val words = data.list("words").map(::Word)
    val cycle = data.getInt("cycle")
    val fade = data.getInt("fade")
}

private class PenStroke(val stroke: Greeting.Stroke) {
    val path =
        InkPath().apply {
            val p = stroke.points
            moveTo(p[0], p[1])
            for (i in 2 until p.size step 6) cubicTo(
                p[i],
                p[i + 1],
                p[i + 2],
                p[i + 3],
                p[i + 4],
                p[i + 5],
            )
        }
    val measure = PathMeasure().apply { setPath(path, false) }
    val part = InkPath()

    fun at(ms: Float): InkPath {
        if (ms >= stroke.end) return path
        part.reset()
        measure.getSegment(
            0f,
            measure.length * (ms - stroke.start) / (stroke.end - stroke.start),
            part,
            true,
        )
        return part
    }
}

@Composable
internal fun LanguageGreeting(
    model: NativeDashboard,
    compact: Boolean,
    playing: Boolean,
    toggle: () -> Unit,
) {
    val art = model.guide.greeting
    if (art == null || art.words.isEmpty()) {
        Section(tr("Choisis ta langue"))
        return
    }
    val reduced = !ValueAnimator.areAnimatorsEnabled()
    val active = playing && !reduced
    val time = remember { Animatable(0f) }
    var offset by remember { mutableIntStateOf(0) }
    val start = art.words.indexOfFirst { it.code == model.language }.coerceAtLeast(0)
    val word = art.words[(start + if (reduced) 0 else offset) % art.words.size]
    LaunchedEffect(active, art, start) {
        if (!active) return@LaunchedEffect
        model.activity.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            val draw = art.words.first().strokes.last().end + 180
            val fadeAt = art.cycle - art.fade
            while (ValueAnimator.areAnimatorsEnabled()) {
                time.snapTo(0f)
                time.animateTo(draw.toFloat(), tween(draw, easing = LinearEasing))
                delay((fadeAt - draw).toLong())
                time.snapTo(fadeAt.toFloat())
                time.animateTo(art.cycle.toFloat(), tween(art.fade, easing = LinearEasing))
                offset = (offset + 1) % art.words.size
            }
        }
    }

    val ink = if (usesNightPalette()) Color(0xff9ec7ff) else Color(0xff173e97)
    val paper = MaterialTheme.colorScheme.surface
    val pen = remember { Stroke(width = 6.3f, cap = StrokeCap.Round, join = StrokeJoin.Round) }
    val strokes = remember(word) { word.strokes.map(::PenStroke) }
    val title = tr("Choisis ta langue")
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        // Read animation frames only when painting the ink and opacity. Neither
        // the language controls nor the region selection recompose per frame.
        Column(
            Modifier.fillMaxWidth()
                .graphicsLayer {
                    alpha =
                        if (active)
                            minOf(time.value / art.fade, (art.cycle - time.value) / art.fade, 1f)
                                .coerceAtLeast(0f)
                        else 1f
                }
                .clearAndSetSemantics {
                    heading()
                    contentDescription = title
                },
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Canvas(
                Modifier.padding(horizontal = 30.dp)
                    .widthIn(
                        max =
                            when {
                                compact -> 145.dp
                                reduced -> 165.dp
                                else -> 260.dp
                            },
                    )
                    .fillMaxWidth()
                    .aspectRatio(340f / 138f),
            ) {
                val ms = if (active) time.value else art.cycle.toFloat()
                scale(size.width / 340f, pivot = Offset.Zero) {
                    strokes.forEachIndexed { index, s ->
                        if (ms > s.stroke.start) {
                            val last = index == strokes.lastIndex
                            drawPath(s.at(ms), if (last) Color(0xffffc51c) else ink, style = pen)
                            if (last && ms > s.stroke.end) {
                                val pts = s.stroke.points
                                val station = Offset(pts[pts.size - 2], pts.last())
                                val radius = 6f * ((ms - s.stroke.end) / 180f).coerceAtMost(1f)
                                drawCircle(paper, radius, station)
                                drawCircle(ink, radius, station, style = Stroke(4f))
                            }
                        }
                    }
                }
            }
            if (reduced) {
                art.words.forEach { Text(it.prompt, style = MaterialTheme.typography.titleSmall) }
            } else {
                Box(contentAlignment = Alignment.Center) {
                    art.words.forEach { part ->
                        Text(
                            part.prompt,
                            Modifier.graphicsLayer { alpha = if (part === word) 1f else 0f },
                            style =
                                if (compact) MaterialTheme.typography.titleMedium
                                else MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
        }
        if (!reduced) {
            val action =
                if (playing) tr("Mettre l’animation en pause") else tr("Relancer l’animation")
            IconButton(
                onClick = toggle,
                modifier =
                    Modifier.align(Alignment.TopEnd).semantics { contentDescription = action },
            ) {
                if (!playing) Icon(Icons.Default.PlayArrow, null)
                else {
                    val tint = MaterialTheme.colorScheme.onSurfaceVariant
                    Canvas(Modifier.size(16.dp)) {
                        for (x in listOf(.32f, .68f)) drawLine(
                            tint,
                            Offset(size.width * x, size.height * .17f),
                            Offset(size.width * x, size.height * .83f),
                            strokeWidth = size.width * .18f,
                            cap = StrokeCap.Round,
                        )
                    }
                }
            }
        }
    }
}
