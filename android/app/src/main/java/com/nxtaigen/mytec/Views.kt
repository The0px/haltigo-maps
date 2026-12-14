package com.nxtaigen.mytec

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.*
import kotlin.math.*

val ink = Color.rgb(25, 30, 43)
val muted = Color.rgb(88, 98, 116)
val green = Color.rgb(0, 100, 79)
val mint = Color.rgb(225, 246, 237)
val sun = Color.rgb(255, 207, 42)
val cloud = Color.rgb(244, 246, 249)
val stroke = Color.rgb(222, 227, 233)
val warning = Color.rgb(145, 75, 12)
val white = Color.WHITE
const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
const val HUG = ViewGroup.LayoutParams.WRAP_CONTENT
typealias Box = LinearLayout
typealias Params = LinearLayout.LayoutParams

fun Context.dp(n: Int) = (n * resources.displayMetrics.density).roundToInt()
fun View.inset(x: Int, y: Int = x) = setPadding(context.dp(x), context.dp(y), context.dp(x), context.dp(y))
fun Context.shape(color: Int, radius: Int = 16, border: Int? = null) = GradientDrawable().apply {
    cornerRadius = dp(radius).toFloat()
    setColor(color)
    if (border != null) setStroke(dp(1), border)
}

fun <T: View> T.press(color: Int, radius: Int = 16, border: Int? = null, action: () -> Unit): T = apply {
    background = RippleDrawable(ColorStateList.valueOf(0x201D4B43), context.shape(color, radius, border),
        context.shape(white, radius))
    minimumHeight = context.dp(50)
    isFocusable = true
    setOnClickListener { action() }
}

fun Context.column() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
fun Context.row() = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }

fun <T: View> Box.put(v: T, width: Int = if (orientation == LinearLayout.VERTICAL) MATCH else HUG,
                     height: Int = HUG, weight: Float = 0f, top: Int = 0): T {
    addView(v, Params(width, height, weight).apply { topMargin = context.dp(top) })
    return v
}

fun Box.gap(size: Int) {
    if (orientation == LinearLayout.VERTICAL) put(Space(context), MATCH, context.dp(size))
    else put(Space(context), context.dp(size), 1)
}

fun Box.card(bg: Int = white, padding: Int = 18, top: Int = 14): Box =
    put(context.column().apply { background = context.shape(bg, 24); inset(padding) }, top = top)

fun Context.label(value: String, size: Int = 15, color: Int = ink, bold: Boolean = false) =
    TextView(this).apply {
        text = value
        textSize = size.toFloat()
        setTextColor(color)
        typeface = Typeface.create("sans-serif", if (bold) Typeface.BOLD else Typeface.NORMAL)
        if (bold && size >= 22) letterSpacing = -0.024f
        setLineSpacing(0f, 1.06f)
        includeFontPadding = false
        gravity = Gravity.CENTER_VERTICAL
    }

fun Box.text(value: String, size: Int = 15, color: Int = ink, bold: Boolean = false, top: Int = 0) =
    put(context.label(value, size, color, bold), top = top)
fun Box.copy(value: String) = text(value, 14, muted, top = 6)
fun Box.heading(value: String) = text(value, 19, ink, true, 18)
fun Box.kicker(value: String, color: Int = muted) = text(value.uppercase(french), 11, color, true).apply {
    letterSpacing = 0.09f
}
fun Context.icon(id: Int, tint: Int = ink) = ImageView(this).apply {
    setImageResource(id)
    setColorFilter(tint)
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
}
fun Box.glyph(id: Int, color: Int = ink, size: Int = 22) = put(context.icon(id, color), context.dp(size), context.dp(size))
fun Box.cta(value: String, bg: Int = sun, color: Int = ink, top: Int = 12, action: () -> Unit) =
    put(context.label(value, 16, color, true).apply {
        inset(15, 13)
        gravity = Gravity.CENTER
    }.press(bg, 17, action = action), top = top)

fun Box.option(title: String, subtitle: String? = null, trailing: Int = R.drawable.ic_arrow, click: () -> Unit) {
    val r = put(context.row()).apply { inset(3, 10) }.press(white, action = click)
    val stack = r.put(context.column(), 0, HUG, 1f)
    stack.text(title, 16, ink, true)
    if (subtitle != null) stack.copy(subtitle)
    r.gap(8)
    r.glyph(trailing, muted, 20)
}

fun Box.lineBadge(line: String, color: Int) = text(line, 15, if (Color.luminance(color) > 0.55) ink else white, true).apply {
    inset(11, 6)
    background = context.shape(color, 11)
}

// This programmatic view needs a real journey and is never inflated from XML.
@android.annotation.SuppressLint("ViewConstructor")
class RailDiagram(context: Context, private val ride: Ride, private val color: Int, private val progress: Int?) : View(context) {
    private val pen = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = android.graphics.Path()
    private val stops = ride.stops.subList(ride.from, ride.to + 1)
    private val line = ride.pattern.path
    private val length = (ride.last.offset - ride.first.offset).coerceAtLeast(1.0)
    private val vertices = List(121) { line.at(ride.first.offset + length * it / 120) }
    private val west = vertices.minOf { it.lon }
    private val north = vertices.maxOf { it.lat }
    private val widthGeo = max(0.00001, (vertices.maxOf { it.lon } - west) * 0.638)
    private val heightGeo = max(0.00001, north - vertices.minOf { it.lat })

    init {
        contentDescription = "Tracé ${ride.line} · ${stops.size - 1} arrêts" +
            (progress?.let { " · ${it / 10} %" } ?: "")
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val r = context.resources.displayMetrics.density
        val scale = min((width - 34 * r) / widthGeo, (height - 28 * r) / heightGeo)
        val left = (width - widthGeo * scale) / 2
        val top = (height - heightGeo * scale) / 2
        fun x(p: Point) = (left + (p.lon - west) * 0.638 * scale).toFloat()
        fun y(p: Point) = (top + (north - p.lat) * scale).toFloat()
        path.reset()
        vertices.forEachIndexed { i, p -> if (i == 0) path.moveTo(x(p), y(p)) else path.lineTo(x(p), y(p)) }
        pen.strokeCap = Paint.Cap.ROUND
        pen.strokeJoin = Paint.Join.ROUND
        pen.style = Paint.Style.STROKE
        pen.color = color
        pen.strokeWidth = 4.5f * r
        canvas.drawPath(path, pen)
        pen.style = Paint.Style.FILL
        for (s in stops) {
            val p = line.at(s.offset)
            val a = if (s == ride.first || s == ride.last) 7f else 4f
            pen.color = ink
            canvas.drawCircle(x(p), y(p), a * r, pen)
            pen.color = white
            canvas.drawCircle(x(p), y(p), (a - 1.8f) * r, pen)
        }
        progress?.let {
            val point = line.at(ride.first.offset + length * it / 1000)
            for ((shade, radius) in listOf(white to 11f, ink to 9f, sun to 6f)) {
                pen.color = shade
                canvas.drawCircle(x(point), y(point), radius * r, pen)
            }
        }
    }
}
