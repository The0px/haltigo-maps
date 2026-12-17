package com.nxtaigen.mytec

import kotlin.math.*

enum class Stage { WALK, WAIT, RIDE, ALIGHT, DONE }

data class Frame(
    val stage: Stage, val title: String, val detail: String, val source: Source, val eta: Long?,
    val progress: Int, val markers: List<Int> = emptyList(), val ride: Ride? = null,
    val index: Int? = null, val current: Int? = null, val action: String? = null,
    val warning: String? = null, val tunnel: Boolean = false, val short: String? = null,
    val destinationTime: Long? = eta, val deadline: Long? = null, val away: Boolean = false,
    val tracking: Tracking? = null, val assistedStep: Int? = null, val assistedAt: Long? = null,
    val signTime: Long? = eta,
    val displayEstimate: RideEstimate? = null
) {
    val liveText get() = listOfNotNull(detail, source.label).joinToString(" · ")
    val late get() = deadline != null && destinationTime != null && destinationTime > deadline
}

data class Notice(val title: String, val text: String, val important: Boolean = false)

private fun distanceLabel(m: Double): String = when {
    m < 10 -> "< 10 m"
    m < 1000 -> "${(m / 10).roundToInt() * 10} m"
    else -> String.format(AppLanguages.phrases.locale, "%.1f km", m / 1000)
}
fun minutes(seconds: Long) = "${max(1, ceil(seconds.toDouble() / 60).toInt())} " + tr("min")
private fun fraction(value: Double, total: Double) = ((value / max(1.0, total)) * 1000).roundToInt().coerceIn(0, 1000)

class Navigation(plan: Plan, val started: Long) {
    var plan = plan
        private set
    private var leg = 0
    private var foot = plan.before
    private var walking = 0.0
    private var walkTime = 0L
    private var currentCue = -1
    private var closeCue = -1
    private var boarding = plan.rides.firstOrNull()?.let { Boarding(it) }
    private var tracker: RideTracker? = null
    private var stage = if (foot != null) Stage.WALK else Stage.WAIT
    private var endTime = 0L
    private var lastAnnounced = -1
    private var warned = false
    private var lastWarning: String? = null
    private var arrived = 0L
    private val pending = mutableListOf<Notice>()
    private val ride get() = plan.rides.getOrNull(leg)
    private var lastFrame: Frame? = null

    fun takeNotices(): List<Notice> = pending.toList().also { pending.clear() }
    fun expired(at: Long): Boolean = at - started >= 4 * 3600 || (stage == Stage.DONE && at - endTime > 20)

    private fun finish(at: Long) {
        stage = Stage.DONE
        endTime = at
        if (pending.none { it.important }) pending.add(Notice(tr("Tu es arrivé"), tr("Fin du trajet Haltigo Maps"), true))
    }

    private fun board(at: Long, automatic: Boolean) {
        val r = ride ?: return
        stage = Stage.RIDE
        foot = null
        lastAnnounced = r.from
        warned = false
        tracker = RideTracker(r, at)
        if (automatic) pending.add(Notice(tr("Montée détectée · {0}", r.line), tr("Direction {0}. Vérifie la ligne.", r.pattern.direction), true))
    }

    private fun leave(at: Long) {
        leg++
        tracker = null
        arrived = 0
        boarding = ride?.let { Boarding(it).apply { arrived(at) } }
        if (ride != null) {
            stage = Stage.WAIT
            pending.add(Notice(tr("Correspondance · {0}", ride!!.line), tr("Direction {0}", ride!!.pattern.direction), true))
        } else if (plan.after != null) {
            foot = plan.after
            stage = Stage.WALK
            walking = 0.0
            walkTime = 0
            currentCue = -1
            closeCue = -1
        } else finish(at)
    }

    fun confirm(at: Long) {
        if (lastFrame?.action == null) return
        when (stage) {
            Stage.WALK -> if (ride == null) finish(at) else {
                boarding!!.arrived(at)
                stage = Stage.WAIT
            }
            Stage.WAIT -> board(at, false)
            Stage.ALIGHT -> leave(at)
            else -> Unit
        }
        lastFrame = null
    }

    fun changeDeparture(replacement: Ride, at: Long, live: Live): Boolean {
        val old = ride ?: return false
        if (stage != Stage.WALK && stage != Stage.WAIT) return false
        if (replacement.line != old.line || replacement.first.station.id != old.first.station.id ||
            replacement.last.station.id != old.last.station.id || replacement.key == old.key) return false
        val timing = live.timing(replacement, at)
        if (timing.disrupted || timing.depart(replacement.from) !in (at - 90)..(at + 3600)) return false
        val transfer = plan.rides.getOrNull(leg + 1)
        if (transfer != null && timing.arrive(replacement.to) + 150 > live.timing(transfer, at).depart(transfer.from)) return false
        val updated = plan.rides.toMutableList().apply { set(leg, replacement) }
        val candidate = runCatching { plan.copy(rides = updated) }.getOrNull() ?: return false
        plan = candidate
        val here = boarding?.atStation == true
        boarding = Boarding(replacement).apply { if (here) arrived(at) }
        lastFrame = null
        lastWarning = null
        return true
    }

    // Confirming that we are on board is not a manual station correction.
    // The first valid position can already be between two stops.
    internal fun beginOnBoard(at: Long) {
        if (tracker == null && (stage == Stage.WAIT || stage == Stage.WALK)) board(at, false)
    }

    fun correct(index: Int, at: Long) {
        val r = ride ?: return
        if (index !in r.from..r.to) return
        if (tracker == null) board(at, false)
        stage = Stage.RIDE
        tracker!!.correct(index, at)
        lastAnnounced = index
        arrived = 0
        warned = false
    }

    fun undoBoarding(at: Long) {
        if (stage != Stage.RIDE && stage != Stage.ALIGHT) return
        tracker = null
        boarding = Boarding(ride!!).apply { arrived(at) }
        stage = Stage.WAIT
        arrived = 0
        lastAnnounced = -1
    }

    private fun walkingFrame(at: Long, fix: Fix?): Frame {
        val f = foot!!
        val valid = fix?.takeIf { it.usable(at) }
        val projection = valid?.let { f.path.project(it.point) }
        val off = projection != null && projection.distance > max(38.0, valid.accuracy + 20)
        if (!off && projection != null && valid.time > walkTime) {
            val maxJump = (valid.time - walkTime) * 3.8 + valid.accuracy + 30
            if (walkTime == 0L || abs(walking - projection.offset) <= maxJump) {
                walking = projection.offset
                walkTime = valid.time
            }
        }
        val atEnd = valid != null && valid.point.distance(f.path.points.last()) < (valid.accuracy + 6).coerceIn(14.0, 32.0)
        if (ride == null && atEnd && (f.path.total - walking < 45 || f.path.total < 40)) {
            finish(at)
            return done()
        }
        val fresh = valid != null && at - walkTime in 0..18 && !off
        val cueIndex = f.cues.indexOfFirst { it.offset > walking + 4 && it.offset < f.path.total - 1 }
        val next = f.cues.getOrNull(cueIndex)
        val metres = distanceLabel((next?.offset ?: f.path.total) - walking)
        val end = ride?.first?.station?.name ?: tr("ta destination")
        val title = when {
            off -> tr("Hors de l’itinéraire")
            !fresh -> tr("Marche vers {0}", end)
            next == null -> tr("Rejoins {0}", end)
            else -> next.text
        }
        if (fresh && currentCue != cueIndex && next != null) {
            currentCue = cueIndex
            if (next.offset - walking <= 35) closeCue = cueIndex
            pending.add(Notice(tr("Dans {0}", metres), next.text))
        } else if (fresh && next != null && next.offset - walking <= 20 && closeCue != cueIndex) {
            closeCue = cueIndex
            pending.add(Notice(tr("Dans {0}", metres), next.text))
        }
        val eta = if (fresh) at + f.remaining(walking) else null
        val source = if (fresh) Source.PHONE else if (walkTime > 0) Source.STALE else Source.WAIT
        val subtitle = when {
            off -> tr("Ouvre la carte pour recalculer")
            !fresh -> tr("Guidage en pause · position imprécise")
            else -> tr("Dans {0} · {1} à pied", metres, distanceLabel(f.path.total - walking))
        }
        return Frame(stage, title, subtitle, source, eta, fraction(walking, f.path.total),
            ride = ride, action = if (ride == null) tr("Je suis arrivé") else tr("Je suis à la station"),
            short = if (fresh) metres else null)
    }

    private fun waiting(at: Long, timing: Timing, vehicle: TrainPoint?, fix: Fix?): Frame {
        val r = timing.ride
        val delta = timing.depart(r.from) - at
        val here = boarding!!.atStation
        val status = when {
            timing.cancelled -> tr("Trajet supprimé")
            timing.disrupted -> tr("Arrêt non desservi")
            vehicle?.stoppedAt == r.from -> tr("À quai")
            delta < -150 -> tr("Départ prévu à {0}", clock(timing.depart(r.from)))
            delta <= 30 -> tr("Départ imminent")
            else -> tr("Départ dans {0}", minutes(delta))
        }
        val source = when {
            vehicle != null -> Source.TEC
            here && fix?.usable(at) == true -> Source.PHONE
            else -> Source.CLOCK
        }
        val departed = delta < -150 || (vehicle != null && vehicle.offset > r.first.offset + 150)
        return Frame(stage, "${r.line} · ${r.first.station.name}", tr("{0} · vers {1}", status, r.pattern.direction),
            source, timing.depart(r.from), 0, ride = r, index = r.from,
            current = if (here) r.from else null, action = if (timing.disrupted) null else tr("Je suis à bord"),
            warning = when {
                timing.disrupted -> tr("Choisis un autre départ dans ton itinéraire.")
                departed -> tr("Le véhicule semble déjà parti. Vérifie ton départ.")
                !here -> tr("Rejoins ton arrêt ou confirme ta montée à bord.")
                else -> null
            }, short = if (delta > 30) minutes(delta) else r.line)
    }

    private fun riding(at: Long, t: Timing, p: Tracking): Frame {
        val r = t.ride
        val current = p.stop
        val name = current?.let { r.stops[it].station.name }
        val next = r.stops[p.next].station.name
        val atDestination = current == r.to
        val remaining = t.served().count { it > p.previous }
        val estimate = if (p.source.estimated) " (" + tr("estimation") + ")" else ""
        val leaving = if (leg < plan.rides.lastIndex) tr("Changer de tram") else if (plan.after != null) tr("Continuer à pied") else tr("Terminer le trajet")
        if (atDestination && stage != Stage.ALIGHT) {
            stage = Stage.ALIGHT
            arrived = at
        } else if (!atDestination && stage == Stage.ALIGHT && !p.source.estimated) {
            stage = Stage.RIDE
            arrived = 0
        }
        val reached = current ?: p.previous
        if (reached > lastAnnounced && !p.away && !t.disrupted) {
            val passed = if (current == null) tr("Après") + " " else ""
            val title = "$passed${r.stops[reached].station.name}$estimate"
            val text = when {
                !atDestination -> tr("Prochain arrêt · {0}", next)
                p.source.estimated -> tr("Arrivée prévue · vérifie l’arrêt avant de descendre")
                else -> tr("Descends ici · {0}", leaving)
            }
            pending.add(Notice(title, text, atDestination))
            lastAnnounced = reached
        }
        if (!warned && !atDestination && !p.away && remaining == 1 && !t.disrupted) {
            warned = true
            pending.add(Notice(tr("Prépare-toi à descendre"), tr("Prochain arrêt · {0}{1}", next, estimate), true))
        }
        val markers = t.served().map { fraction(r.stops[it].offset - r.first.offset, r.last.offset - r.first.offset) }
            .distinct().filter { it in 1..999 }
        val progress = fraction(p.offset - r.first.offset, r.last.offset - r.first.offset)
        val title = when {
            p.away -> tr("Vérifie ta position")
            atDestination -> if (p.source.estimated) tr("Arrivée prévue · {0}", name) else tr("Descends à {0}", name)
            current != null -> "${r.line} · $name"
            else -> tr("Prochain arrêt · {0}", next)
        }
        val detail = when {
            p.away -> tr("La position s’éloigne de la ligne")
            atDestination -> leaving
            current != null -> tr("Puis {0} · {1}", next, clock(p.nextTime))
            else -> "${r.line} · ${clock(p.nextTime)} · " +
                if (remaining > 1) tr("{0} arrêts restants", remaining) else tr("{0} arrêt restant", remaining)
        }
        val signTime = when {
            p.away || t.disrupted -> null
            atDestination -> p.eta
            current == null -> p.nextTime
            else -> t.depart(current) + (p.eta - t.arrive(r.to))
        }
        return Frame(stage, title, detail, p.source, p.eta, progress, markers, r, p.previous, current,
            signTime = signTime,
            action = if (stage == Stage.ALIGHT) leaving else null,
            warning = if (t.disrupted) tr("Service perturbé. Vérifie les annonces à bord.") else null,
            tunnel = p.tunnel, away = p.away, tracking = p, short = if (atDestination) r.line else minutes(p.eta - at))
    }

    private fun done() = Frame(Stage.DONE, tr("Tu es arrivé"), tr("Fin du guidage"), Source.USER, null, 1000)

    fun tick(at: Long, fix: Fix? = null, movement: Movement = Movement(), live: Live = Live()): Frame {
        val r = ride
        val timing = r?.let { live.timing(it, at) }
        val train = r?.let { live.vehicle(it, at)?.let(it::locate) }
        if ((stage == Stage.WALK || stage == Stage.WAIT) && timing != null) {
            if (boarding!!.observe(at, fix, movement, train, timing)) board(at, true)
            else if (boarding!!.atStation && stage == Stage.WALK) {
                stage = Stage.WAIT
                pending.add(Notice("${r.first.station.name} · ${r.line}", tr("Rejoins l’arrêt en direction de {0}", r.pattern.direction), true))
            } else if (stage == Stage.WAIT && !boarding!!.atStation && foot != null) stage = Stage.WALK
        }
        val frame = when (stage) {
            Stage.WALK -> walkingFrame(at, fix)
            Stage.WAIT -> waiting(at, timing!!, train, fix)
            Stage.RIDE, Stage.ALIGHT -> {
                val p = tracker!!.read(at, fix, movement, train, timing!!)
                if (stage == Stage.ALIGHT && !p.source.estimated && arrived > 0 && at - arrived >= 6 &&
                    (movement.stepping(at) || (p.stop == r!!.to && at - arrived > 30))) {
                    leave(at)
                    return tick(at, fix, movement, live)
                }
                riding(at, timing, p)
            }
            Stage.DONE -> done()
        }
        val notice = r?.let { live.notice(it, at) }
        if (notice != lastWarning && notice != null) pending.add(Notice(tr("Perturbation · {0}", r.line), notice, true))
        lastWarning = notice
        val finalTime = if (r == null || stage == Stage.DONE) frame.eta else {
            val last = plan.rides.last()
            val eta = if (r == last && stage in listOf(Stage.RIDE, Stage.ALIGHT))
                frame.eta!! else live.timing(last, at).arrive(last.to)
            eta + (plan.after?.duration ?: 0)
        }
        val warning = frame.warning ?: when {
            stage == Stage.WALK && timing != null && frame.eta != null && frame.eta > timing.depart(r!!.from) ->
                tr("Vérifie si tu peux prendre le départ suivant.")
            else -> notice
        }
        val estimate = live.displayEstimate(frame, timing, at)
        val inTunnel = if (estimate == null || r == null) frame.tunnel else r.pattern.tunnels.any { estimate.offset in it }
        return frame.copy(warning = warning, destinationTime = finalTime, deadline = plan.deadline,
            displayEstimate = estimate, tunnel = inTunnel).also { lastFrame = it }
    }
}
