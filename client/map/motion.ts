import { wheelbaseScale } from './dimensions'
import { bearing, clamp, distance, mix, move, projectVehicle, turnAngle } from '../../shared/geo'
import type { Timetable, Train, Visit } from '../../shared/metro'
import type { Ride } from '../../shared/journey'
import { previewTime } from '../../shared/tracking'
import type { Coord } from '../../shared/types'
import { platformAt, railOffset, type Rail, type RailNetwork } from './railNetwork'

export const bogieArm = 8.64
export const halfGap = 1.32
export const maxBend = 59
export const modelLength = (zoom: number, phone: boolean) =>
  clamp((phone ? 64 : 88) + (zoom - 14.4) * 17, phone ? 36 : 43, phone ? 98 : 131)

export type Pose = {
  coord: Coord
  bearing: number
  rail?: Rail
  offset: number
  nearbyStop?: number
  // Orientation and articulation only. An inconsistent report may never
  // advance the cab, predict movement or establish a station call.
  displayRail?: Rail
}
export type Motion = { from: Pose; to: Pose; time: number; duration: number }

function onRail(rail: Rail, offset: number): Pose {
  return { rail, offset, coord: rail.path.at(offset), bearing: rail.path.bearingAt(offset, 8) }
}

// A stationary tram may already report the next platform. Match only a
// neighbouring call on this branch, using the same anchor as the station dot.
// This visual inference must never drive stop detection or notifications.
function nearbyStop(train: Train, rail: Rail, offset: number) {
  const { observation: fix, run, next } = train
  if (!fix?.stop || !run || train.current || fix.speed == null || fix.speed >= 0.6) return
  const radius = fix.status === 1 ? 85 : 45
  for (const visit of run.visits) {
    const stop = rail.offsets[visit.index]
    if (visit.skipped || Math.abs(stop - offset) > radius) continue
    const following = next?.index === visit.index + 1 && next.platform === fix.stop
    if (fix.stop !== visit.platform && (fix.status === 1 || !following)) continue
    if (distance(train.position, rail.path.at(stop)) <= radius)
      return { ...onRail(rail, stop), nearbyStop: visit.index }
  }
}

export function targetPose(train: Train, network: RailNetwork): Pose {
  const { run, position, bearing, observation } = train
  const rail = run && network.tracks[run.trip.pattern]
  if (rail && !observation && train.offset != null) return onRail(rail, railOffset(rail, train.offset))
  const raw = { coord: position, bearing, offset: 0 }
  if (!observation) return raw
  const stopped = observation.status === 1 || (observation.speed != null && observation.speed < 0.6)
  if (train.inconsistent) {
    // At rest the feed can send 0° together with a contradictory stop ID.
    // Ignore both, and only align to a nearby part of this exact service.
    if (!stopped || !rail || rail.line !== train.line) return raw
    const here = rail.path.project(position)
    if (here.distance > 24) return raw
    const { coord, bearing, offset } = onRail(rail, here.offset)
    return { coord, bearing, offset, displayRail: rail }
  }
  const platform = train.current
  if (
    rail &&
    platform &&
    !platform.skipped &&
    (observation.status === 1 || (observation.speed ?? 0) < 0.6) &&
    ((observation.status === 1 &&
      observation.stop === platform.platform &&
      train.inconsistent === false) ||
      distance(position, rail.path.at(rail.offsets[platform.index])) <
        (observation.status === 1 ? 95 : 65))
  )
    return onRail(rail, rail.offsets[platform.index])
  const end = rail && train.next?.index === observation.segmentEnd ? observation.segmentEnd : undefined
  let best = Infinity,
    result: Pose = raw
  for (const candidate of rail ? [rail] : network.tracks) {
    if (candidate.line !== train.line) continue
    const here = projectVehicle(candidate.path, candidate.offsets, position, end)
    if (here.distance > (rail ? 75 : 40)) continue
    if (rail) return nearbyStop(train, rail, here.offset) ?? onRail(rail, here.offset)
    const direction =
      stopped || observation.bearing == null
        ? 0
        : Math.abs(turnAngle(observation.bearing, candidate.path.bearingAt(here.offset)))
    const score = here.distance + direction * 0.18
    if (score < best) {
      best = score
      result = onRail(candidate, here.offset)
    }
  }
  return result
}

// Extrapolate only the drawing between sparse TEC fixes. The raw point remains
// authoritative for station detection, navigation and notification delivery.
export function livePose(train: Train, measured: Pose, now: number): Pose {
  const { rail, offset } = measured
  const { observation: fix, current, next, run } = train
  if (
    !rail ||
    !run ||
    !fix ||
    (!next && !current) ||
    !fix.speed ||
    fix.speed < 0.6 ||
    fix.status === 1 ||
    train.inconsistent ||
    now <= fix.time ||
    (fix.bearing != null && Math.abs(turnAngle(fix.bearing, measured.bearing)) > 85)
  )
    return measured
  // Inside the platform radius the feed can already name the following stop.
  // Never extrapolate through the platform we are still approaching.
  const approaching =
    current && !current.skipped && rail.offsets[current.index] > offset ? current : next
  if (!approaching || approaching.skipped) return measured
  const stop = rail.offsets[approaching.index]
  const remaining = Math.min(300, stop - offset)
  if (!(remaining > 0)) return measured
  // Slow near the next platform or the end of the prediction window. Freeze
  // there until a new measurement arrives, including after a dropped update.
  const age = Math.min(46, now - fix.time)
  const elapsed = age <= 12 ? age : 12 + (age - 12) * 0.75 * (1 - (age - 12) / 68)
  const projected = elapsed * Math.min(fix.speed, 20)
  const braking = Math.min(65, remaining / 2, fix.speed * 3)
  const cruise = remaining - braking
  if (projected <= cruise) return onRail(rail, offset + projected)
  // Reach the exact platform with zero speed so drawing can stop.
  const rest = Math.max(0, 1 - (projected - cruise) / (2 * braking))
  return onRail(rail, Math.min(stop, offset + 300) - braking * rest * rest)
}

export type Drawing = {
  pose: Pose
  base: Pose
  time: number
  fix?: Train['observation']
  pause?: { visit: Visit; until: number }
}

// A projected arrival and a reconstructed passage both describe the drawing.
// Neither one changes the last location or the stop reported by the vehicle.
export function estimatedPlatform(train: Train, drawing: Drawing) {
  const { pose, base, pause } = drawing
  const { rail, offset } = pose
  if (!rail || !train.observation || train.inconsistent) return
  if (pause) return pause.visit
  if (pose.nearbyStop != null) return platformAt(rail, offset, train.run?.visits[pose.nearbyStop])
  if (offset > base.offset) return platformAt(rail, offset, train.current, train.next)
}

// The map, camera and cab share one visual target per vehicle. Keep that
// target separate from the GPS coordinates used for alerts and routing.
export function trainDrawing(
  train: Train,
  network: RailNetwork,
  time: number,
  animate: boolean,
  last?: Drawing,
): Drawing {
  const { observation: fix, run } = train
  const rail = run && network.tracks[run.trip.pattern]
  const previous = fix && fix === last?.fix ? last.base : undefined
  const reusable =
    previous &&
    (train.inconsistent
      ? !!rail && previous.displayRail === rail
      : !previous.displayRail &&
        previous.rail === rail &&
        (previous.nearbyStop == null || !run?.visits[previous.nearbyStop]?.skipped))
  const base = reusable ? previous : targetPose(train, network)
  const pose = animate ? livePose(train, base, time) : base
  const drawing: Drawing = { pose, base, time, fix }
  if (
    !animate ||
    !rail ||
    !run ||
    !fix ||
    pose.rail !== rail ||
    train.inconsistent ||
    !last?.fix ||
    last.pose.rail !== rail ||
    time - last.time > 3 ||
    time < last.time ||
    (train.current && fix.status === 1)
  )
    return drawing

  // Two consecutive reports can straddle a platform. Include the missing
  // waypoint briefly during catch-up, without replaying a jump after tab sleep.
  let pause = last.pause
  if (
    pause &&
    (pause.until <= time || last.fix.time !== fix.time || run.visits[pause.visit.index]?.skipped)
  )
    pause = undefined
  if (
    !pause &&
    fix.time > last.fix.time &&
    fix.time - last.fix.time <= 50 &&
    base.offset > last.pose.offset &&
    base.offset - last.pose.offset <= 380
  ) {
    const crossed = run.visits.filter(
      (v) =>
        !v.skipped &&
        rail.offsets[v.index] > last.pose.offset + 0.01 &&
        rail.offsets[v.index] < base.offset - 0.01,
    )
    if (crossed.length === 1) pause = { visit: crossed[0], until: time + 3 }
  }
  if (pause) return { ...drawing, pause, pose: onRail(rail, rail.offsets[pause.visit.index]) }
  return drawing
}

// Interpolate distance along the route, never a chord across the inside of a bend.
export function poseAt(m: Motion, now: number) {
  const { from, to } = m
  if (!m.duration || now >= m.time + m.duration || !to.rail || to.rail !== from.rail) return to
  const pct = clamp((now - m.time) / m.duration, 0, 1)
  return onRail(to.rail, from.offset + (to.offset - from.offset) * pct)
}

function laneAt(rail: Rail, s: number, metersPerPixel: number) {
  const { offsets, lanes } = rail
  let i = 0
  while (i < lanes.length - 1 && offsets[i + 1] < s) i++
  // The parallel lines share one dot per station. Taper the display offset
  // on approach so the centre joint rests on that dot in both directions.
  const left = s - offsets[i],
    right = offsets[i + 1] - s
  if (rail.names) {
    const t = clamp(Math.min(left, right) / clamp(22 * metersPerPixel, 13, 80), 0, 1)
    return lanes[i] * t * t * (3 - 2 * t)
  }
  // Unmarked track sections retain their lane through the junction.
  const blend = clamp(10 * metersPerPixel, 10, 55)
  if (i && left < blend) return lanes[i] + (lanes[i - 1] - lanes[i]) * 0.5 * (1 - left / blend)
  if (i + 1 < lanes.length && right < blend)
    return lanes[i] + (lanes[i + 1] - lanes[i]) * 0.5 * (1 - right / blend)
  return lanes[i]
}

const laneWidth = (metersPerPixel: number) => Math.min(metersPerPixel, 3.8)
export function laneMargin(rail: Rail | undefined, metersPerPixel: number) {
  if (!rail || !metersPerPixel) return 0
  let widest = 0
  for (const lane of rail.lanes) widest = Math.max(widest, Math.abs(lane))
  return widest * laneWidth(metersPerPixel)
}

function lateralAt(rail: Rail, s: number, metersPerPixel: number) {
  return metersPerPixel === 0
    ? 0
    : laneAt(rail, clamp(s, 0, rail.path.total), metersPerPixel) * laneWidth(metersPerPixel)
}

export function sample(rail: Rail, s: number, metersPerPixel = 0): Coord {
  return pointOnTrack(rail, s, lateralAt(rail, s, metersPerPixel))
}

// Extend the end tangents so the last bogie remains behind its cab at a terminus.
function pointOnTrack(rail: Rail, s: number, lateral: number): Coord {
  const path = rail.path
  const offset = clamp(s, 0, path.total)
  let p = path.at(offset)
  if (lateral) p = move(p, path.bearingAt(offset, clamp(Math.abs(lateral) * 2, 5, 50)) + 90, lateral)
  if (s !== offset) p = move(p, path.bearingAt(offset, 5), s - offset)
  return p
}

export function articulation(pose: Pose, scale: number, metersPerPixel = 0) {
  const { offset, coord, bearing: heading } = pose
  const rail = pose.rail ?? pose.displayRail
  if (!rail || !rail.path.total)
    return {
      coord,
      heading,
      front: heading,
      rear: heading,
      bend: 0,
      frontAxle: heading,
      rearAxle: heading,
      centerAxle: heading,
    }
  // Both carriages share the pivot's display lane. Sampling the taper at
  // each axle would introduce an artificial bend on a straight platform.
  const shift = lateralAt(rail, offset, metersPerPixel)
  const at = (s: number) => pointOnTrack(rail, s, shift)
  const pivot = at(offset)
  const sample = wheelbaseScale(scale, 2 * bogieArm)
  const arm = bogieArm * sample
  const tangent = (s: number) => bearing(at(s - sample), at(s + sample))
  function end(direction: number) {
    // Solve for a fixed distance between pivots. On a curve the rail arc is
    // longer than this rigid wheelbase, especially with the enlarged map model.
    let arc = arm
    for (let i = 0; i < 6; i++) {
      const error = arm - distance(pivot, at(offset + direction * arc))
      if (Math.abs(error) < 0.01) break
      arc = clamp(arc + error, arm * 0.65, arm * 1.32)
    }
    const s = offset + direction * arc
    const axle = at(s)
    return { heading: direction > 0 ? bearing(pivot, axle) : bearing(axle, pivot), axle: tangent(s) }
  }
  const front = end(1),
    rear = end(-1)
  const angle = turnAngle(rear.heading, front.heading)
  const middle = rear.heading + angle / 2
  const bend = clamp(angle, -maxBend, maxBend)
  return {
    coord: pivot,
    heading: middle,
    bend,
    front: middle + bend / 2,
    rear: middle - bend / 2,
    frontAxle: front.axle,
    rearAxle: rear.axle,
    centerAxle: tangent(offset),
  }
}
export type Articulation = ReturnType<typeof articulation>

// Solve the wheelbase on the real track at short spatial intervals. Between
// samples a frame only needs a linear blend and shortest-angle rotations.
export function sampleMotion(m: Motion, scale: number, lane: number) {
  const rail = m.to.rail
  const travel = m.to.offset - m.from.offset
  const steps =
    rail && rail === m.from.rail && m.duration && travel > 0
      ? Math.min(Math.ceil(m.duration * 0.06), Math.ceil(travel / clamp(scale * 0.7, 0.75, 3)))
      : 0
  const frames: Articulation[] = []
  for (let i = 0; i < steps; i++) {
    const pose = i === 0 ? m.from : onRail(rail!, m.from.offset + (i * travel) / steps)
    frames.push(articulation(pose, scale, lane))
  }
  frames.push(articulation(m.to, scale, lane))
  return { frames, scale, lane, start: m.time, duration: steps ? m.duration : 0 }
}
export type Samples = ReturnType<typeof sampleMotion>
export function sampleAt(s: Samples, now: number): Articulation {
  const { frames, start, duration } = s
  if (!duration || now >= start + duration) return frames[frames.length - 1]
  if (now <= start) return frames[0]
  const index = ((now - start) / duration) * (frames.length - 1)
  const i = Math.min(frames.length - 2, Math.floor(index))
  const a = frames[i],
    b = frames[i + 1],
    t = index - i
  const angle = (x: number, y: number) => x + turnAngle(x, y) * t
  const heading = angle(a.heading, b.heading)
  const bend = a.bend + (b.bend - a.bend) * t
  return {
    coord: mix(a.coord, b.coord, t),
    heading,
    bend,
    front: heading + bend / 2,
    rear: heading - bend / 2,
    frontAxle: angle(a.frontAxle, b.frontAxle),
    rearAxle: angle(a.rearAxle, b.rearAxle),
    centerAxle: angle(a.centerAxle, b.centerAxle),
  }
}

// Find separated local maxima at the usual onboard zoom, once per preview.
// This reuses the timetable (including station dwell) and the model's wheelbase.
export function previewCurves(tt: Timetable, ride: Ride, rail: Rail) {
  const turns: { at: number; angle: number }[] = []
  const start = previewTime(ride, ride.from)
  const stop = previewTime(ride, ride.to)
  const angleAt = (at: number) => {
    const progress = tt.estimate(ride.run, at)
    const p = onRail(rail, railOffset(rail, progress.offset))
    return Math.abs(articulation(p, 4).bend)
  }
  let previous = angleAt(start),
    angle = angleAt(start + 1)
  for (let at = start + 1; at < stop; at++) {
    const next = angleAt(at + 1)
    if (angle >= 16 && angle > previous && angle >= next) {
      const last = turns.at(-1)
      if (!last || at - last.at >= 22) turns.push({ at, angle })
      else if (angle > last.angle) turns[turns.length - 1] = { at, angle }
    }
    previous = angle
    angle = next
  }
  return turns.map((turn) => turn.at)
}
