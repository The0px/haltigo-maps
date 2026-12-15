package com.nxtaigen.mytec

import org.json.JSONArray
import org.json.JSONObject

internal data class FootLink(
    val index: Int,
    val start: Place,
    val end: Place,
    val next: Leg?,
    val measured: Boolean,
)

// Walk on a leg means the access or transfer. Walk on a journey means the
// last leg only. Never route back from the platform to the same station pin.
internal fun Journey.link(index: Int, from: Place?, to: Place?): FootLink? {
    if (index !in 0..legs.size || legs.isEmpty()) return null
    val next = legs.getOrNull(index)
    if ((next?.walk ?: walk) <= 0) return null
    val start = legs.getOrNull(index - 1)?.to?.stop ?: from ?: return null
    val end = next?.from?.stop ?: to ?: return null
    if (start.id == end.id || start.point.distance(end.point) < 15) return null
    val exit = access?.takeIf { next == null }?.let { start.copy(point = it) } ?: start
    val entry = next?.access?.let { end.copy(point = it) } ?: end
    return FootLink(
        index,
        exit,
        entry,
        next,
        if (next == null) access != null else next.access != null,
    )
}

internal val Journey.walkingSeconds
    get() = walk + legs.sumOf { it.walk }
internal val Journey.walkingMetres
    get() = metres + legs.sumOf { it.metres }

// The first walk ends before the boarding margin. Later walks begin when
// the previous vehicle arrives, even if the rider has time to spare.
internal fun Journey.walkStart(index: Int, duration: Int): Long {
    require(index in 0..legs.size && legs.isNotEmpty())
    return if (index == 0) departure + legs.first().walk - duration
    else legs[index - 1].to.time.arrival
}

internal val Journey.leaveAt
    get() = paths[0]?.let { walkStart(0, it.foot.duration) } ?: departure
internal val Journey.arriveAt
    get() = paths[legs.size]?.let { legs.last().to.time.arrival + it.foot.duration } ?: arrival

internal fun Journey.transferAtRisk(i: Int, margin: Int): Boolean {
    if (i <= 0 || i !in legs.indices) return false
    val seconds = paths[i]?.foot?.duration ?: legs[i].walk
    return legs[i - 1].to.time.arrival + seconds + margin > legs[i].from.time.departure
}

// Include the access and egress even before walking directions arrive.
internal fun Journey.overview(index: Int, from: Place?, to: Place?) = buildList {
    (legs.getOrNull(index - 1)?.to?.stop ?: from)?.point?.let(::add)
    for (i in index..legs.size) {
        paths[i]?.foot?.path?.points?.let(::addAll)
        legs.getOrNull(i)?.path?.let(::addAll)
    }
    to?.point?.let(::add)
}

internal fun Journey.path(from: Place, to: Place) =
    paths.values.firstOrNull {
        it.foot.path.points.first().distance(from.point) < 20 &&
            it.foot.path.points.last().distance(to.point) < 20
    }

internal class DirectionsBudget(config: JSONObject) {
    private val maximum = config.getInt("maximum")
    private val daily = config.getInt("daily")
    private val day = config.getLong("day")
    private val window = config.getLong("window")

    // Only timestamps, including attempts. No coordinates or search history.
    fun reserve(at: Long, prior: String): String? {
        val values = JSONArray(prior)
        val keep = values.list { values.getLong(it) }.filter { at - it < window }
        if (keep.size >= maximum || keep.count { at - it < day } >= daily) return null
        return JSONArray(keep).put(at).toString()
    }
}
