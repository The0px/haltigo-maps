package com.nxtaigen.mytec

import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.core.graphics.toColorInt
import androidx.core.content.edit
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.widget.*
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors

private val dayFormat = DateTimeFormatter.ofPattern("EEE d MMM", french)
fun MainActivity.lineColor(line: String): Int =
    repo.timetable?.colors?.get(line)?.let { it.toColorInt() } ?: green

private data class Search(
    val line: String, val from: String, val to: String, val deadline: Long?, val minute: Long,
    val data: Timetable, val live: Live
)

class Planner(private val app: MainActivity) {
    private var line = app.prefs.getString("line", "M2")!!
    private var from = app.prefs.getString("from", null)
    private var to = app.prefs.getString("to", null)
    private var deadline: Long? = null
    private var running: Search? = null
    private var last: Search? = null
    private var trips = emptyList<Ride>()
    private var recent = emptyList<Ride>()
    private val worker = Executors.newSingleThreadExecutor()

    fun save(out: Bundle) { deadline?.let { out.putLong("deadline", it) } }
    fun restore(saved: Bundle?) { deadline = saved?.getLong("deadline")?.takeIf { it > now() } }
    fun destroy() { worker.shutdownNow() }

    private fun redraw() {
        app.prefs.edit {
            putString("line", line)
            putString("from", from)
            putString("to", to)
        }
        app.display(true)
    }

    private fun search(q: Search) {
        if (q == last || q == running) return
        val at = now()
        running = q
        worker.execute {
            val result = q.data.routes(q.line, q.from, q.to, q.deadline ?: at, q.deadline != null, 8, q.live, at)
            val previous = if (q.deadline == null)
                q.data.routes(q.line, q.from, q.to, at, limit = 3, live = q.live, at = at, recent = true)
                else emptyList()
            app.runOnUiThread {
                if (running == q && !app.isDestroyed) {
                    trips = result
                    recent = previous
                    last = q
                    running = null
                    app.display(true)
                }
            }
        }
    }

    private fun choose(stations: List<Station>, start: Boolean) {
        val box = app.column().apply { inset(18, 8) }
        val filter = box.put(EditText(app).apply {
            hint = "Rechercher une station"
            setSingleLine()
            setTextColor(ink)
            minimumHeight = app.dp(52)
        })
        val list = box.put(ListView(app), MATCH, app.dp(320))
        var matches = stations
        fun fill(query: String) {
            matches = stations.filter { it.name.contains(query.trim(), true) || it.city.contains(query.trim(), true) }
            list.adapter = ArrayAdapter(app, android.R.layout.simple_list_item_1, matches.map { it.name })
        }
        fill("")
        filter.addTextChangedListener(object : TextWatcher {
            override fun afterTextChanged(value: Editable?) = fill(value.toString())
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
        })
        val dialog = AlertDialog.Builder(app).setTitle(if (start) "Départ · $line" else "Arrivée · $line")
            .setView(box).setNegativeButton("Annuler", null).show()
        list.setOnItemClickListener { _, _, index, _ ->
            val selected = matches[index].id
            if (start) {
                if (selected == to) to = from
                from = selected
            } else {
                if (selected == from) from = to
                to = selected
            }
            dialog.dismiss()
            redraw()
        }
    }

    private fun pickTime(until: LocalDate) {
        val initial = Instant.ofEpochSecond(deadline ?: now() + 3600).atZone(belgium)
        val picker = DatePickerDialog(app, { _, y, m, d ->
            val part = LocalDate.of(y, m + 1, d)
            TimePickerDialog(app, { _, hour, minute ->
                val time = part.atTime(hour, minute).atZone(belgium).toEpochSecond()
                if (time <= now()) app.toast("Choisis une heure d’arrivée dans le futur.")
                else { deadline = time; redraw() }
            }, initial.hour, initial.minute, true).apply {
                setTitle("Arrivée au plus tard · heure belge")
                show()
            }
        }, initial.year, initial.monthValue - 1, initial.dayOfMonth)
        picker.datePicker.minDate = day(now()).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
        picker.datePicker.maxDate = maxOf(picker.datePicker.minDate, until.atTime(23,59).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli())
        picker.setTitle("Jour d’arrivée")
        picker.show()
    }

    private fun field(box: Box, name: String, value: Station, action: () -> Unit) {
        val b = box.put(app.column()).apply { inset(5, 6) }.press(white, action = action)
        b.kicker(name)
        b.text(value.name, 20, ink, true, 3)
    }

    fun draw(panel: Box, data: Timetable) {
        if (line !in data.lines) line = data.lines.first()
        val stations = data.choices(line)
        if (stations.size < 2) { panel.card().text("Ligne indisponible."); return }
        val origin = stations.find { it.id == from } ?: stations.find { it.name == "Waterloo" } ?: stations.first()
        val destination = stations.find { it.id == to && it != origin }
            ?: stations.find { it.name == "Fontaine" && it != origin } ?: stations.last { it != origin }
        from = origin.id
        to = destination.id
        val at = now()
        val query = Search(line, origin.id, destination.id, deadline, at / 30, data, app.repo.live)
        search(query)
        val ready = last?.let { it.copy(minute = query.minute, live = query.live) == query } == true
        val tone = app.lineColor(line)

        panel.text("Ton trajet", 30, ink, true, 23)
        val routes = panel.put(app.row(), top = 14)
        data.lines.forEachIndexed { index, id ->
            if (index > 0) routes.gap(8)
            val active = line == id
            val tile = routes.put(app.row(), 0, HUG, 1f)
            tile.gravity = Gravity.CENTER
            tile.press(if (active) ink else white, 16) { line = id; redraw() }
            tile.isSelected = active
            tile.put(android.view.View(app).apply { background = app.shape(app.lineColor(id), 20) }, app.dp(10), app.dp(10))
            tile.gap(8)
            tile.text(id, 17, if (active) white else ink, true)
        }
        val trip = panel.card(padding = 16)
        val row = trip.put(app.row())
        val rail = row.put(app.column())
        rail.gravity = Gravity.CENTER
        fun dot(c: Int) = rail.put(android.view.View(app).apply { background = app.shape(white, 9, c).apply { setStroke(app.dp(4), c) } },
            app.dp(15), app.dp(15))
        dot(tone)
        rail.put(android.view.View(app).apply { setBackgroundColor(tone) }, app.dp(3), app.dp(50))
        dot(ink)
        row.gap(9)
        val fields = row.put(app.column(), 0, HUG, 1f)
        field(fields, "Départ", origin) { choose(stations, true) }
        fields.gap(7)
        field(fields, "Arrivée", destination) { choose(stations, false) }
        row.put(app.icon(R.drawable.ic_swap).apply {
            inset(12)
            contentDescription = "Inverser le trajet"
        }, app.dp(50), app.dp(50)).press(cloud, 21) {
            from = destination.id; to = origin.id; redraw()
        }

        val mode = trip.put(app.row(), top = 11)
        fun segment(label: String, selected: Boolean, action: () -> Unit) {
            mode.put(app.label(label, 14, if (selected) green else muted, true).apply {
                gravity = Gravity.CENTER; inset(4, 8); isSelected = selected
            }, 0, HUG, 1f).press(if (selected) mint else cloud, 15, action = action)
        }
        segment("Maintenant", deadline == null) { deadline = null; redraw() }
        mode.gap(7)
        segment("Arriver avant", deadline != null) { pickTime(data.validUntil) }
        deadline?.let { time ->
            trip.cta("${dayFormat.format(day(time))} · ${clock(time)}", cloud, green, 7) { pickTime(data.validUntil) }
        }
        trip.cta("Planifier par adresse", cloud, ink, 10) { app.show(Page.MAP) }

        if (app.repo.available != null) panel.card(mint, 14).cta("Mettre à jour MyTEC", green, white, 0) {
            app.github(app.repo.available)
        }
        if (!ready) {
            panel.copy("Recherche des départs…")
            return
        }
        if (trips.isEmpty()) {
            val empty = panel.card()
            empty.text(when {
                day(at) > data.validUntil -> "Horaires à actualiser"
                deadline != null -> "Aucun trajet à temps"
                else -> "Aucun départ disponible"
            }, 20, ink, true)
            empty.copy("Vérifie la ligne, l’heure ou choisis un trajet avec correspondance sur la carte.")
        } else {
            panel.heading(if (deadline == null) "Prochain départ" else "Dernier départ possible")
            val first = trips.first()
            val timing = query.live.timing(first, at)
            val start = timing.depart(first.from)
            val end = timing.arrive(first.to)
            val card = panel.card(top = 11)
            val head = card.put(app.row())
            head.lineBadge(line, tone)
            head.gap(9)
            head.put(app.label("Vers ${first.pattern.direction}", 15, ink, true), 0, HUG, 1f)
            val duration = minutes(end - start)
            val time = card.put(app.row(), top = 16)
            time.put(app.label("${clock(start)} → ${clock(end)}", 23, ink, true), 0, HUG, 1f)
            time.text(duration, 15, muted, true)
            val relative = when {
                day(start) != day(at) -> dayFormat.format(day(start))
                start < at -> "Rame déjà partie ?"
                start - at <= 30 -> "Départ imminent"
                else -> "Dans ${minutes(start - at)}"
            }
            val status = when {
                query.live.vehicle(first, at) != null -> "rame localisée"
                start != first.depart -> "horaire actualisé"
                else -> "horaire prévu"
            }
            card.copy("$relative · $status")
            card.put(RailDiagram(app, first, tone, null), MATCH, app.dp(96), top = 8)
            query.live.notice(first, at)?.let { card.text(it, 14, warning, true, 6) }
            card.cta(if (start - at <= 3600) "Démarrer le suivi" else "Voir le trajet") { app.preview(Plan(listOf(first))) }
        }
        if (app.repo.connection != Connection.ONLINE) {
            val connection = panel.card(if (app.repo.connection == Connection.ACCESS) mint else white, 14)
            connection.option(if (app.repo.connection == Connection.ACCESS) "Connecter le direct TEC" else "État du direct TEC",
                app.connectionText()) { app.show(Page.MAP) }
        }
        if (recent.isNotEmpty()) {
            val card = panel.card()
            card.kicker("Déjà à bord ?")
            for (r in recent) card.option("Départ de ${origin.name} à ${clock(r.depart)}", "Direction ${r.pattern.direction}") {
                app.preview(Plan(listOf(r)))
            }
        }
        if (trips.size > 1) {
            panel.heading(if (deadline == null) "Départs suivants" else "Partir plus tôt")
            val card = panel.card(padding = 14, top = 11)
            for (r in trips.drop(1)) {
                val timing = query.live.timing(r, at)
                val d = timing.depart(r.from)
                val date = if (day(d) == day(at)) "" else dayFormat.format(day(d)) + " · "
                card.option("$date${clock(d)}  →  ${clock(timing.arrive(r.to))}", "$line · vers ${r.pattern.direction}") {
                    app.preview(Plan(listOf(r)))
                }
            }
        }
    }
}
