package com.nxtaigen.mytec

import org.json.JSONObject
import org.json.JSONArray

// No stored addresses or raw motion samples. Only the current navigation state
// is shared with the foreground, bundled map.
fun Frame.toWeb(fix: Fix?, measured: Long?): JSONObject {
    val result = JSONObject().put("stage", stage.name).put("title", title).put("detail", detail)
        .put("source", source.name).put("label", source.label).put("eta", eta)
        .put("progress", progress).put("action", action).put("warning", warning)
        .put("measured", measured).put("away", away)
        .put("index", index).put("current", current)
        .put("assistedStep", assistedStep).put("assistedAt", assistedAt)
        .put("deadline", deadline).put("arrival", destinationTime)
    if (ride != null) result.put("ride", JSONObject().put("trip", ride.trip.id)
        .put("date", ride.date.toString()).put("from", ride.from).put("to", ride.to)
        .put("operator", ride.trip.operator).put("line", ride.line).put("key", ride.key))
    if (fix != null) result.put("fix", JSONObject()
        .put("coord", JSONArray().put(fix.point.lon).put(fix.point.lat))
        .put("accuracy", fix.accuracy).put("speed", fix.speed).put("time", fix.time))
    return result
}
