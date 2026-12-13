import { bearing, clamp, distance, move, turnAngle } from '../../shared/geo'
import type { Timetable, Train } from '../../shared/metro'
import type { Ride } from '../../shared/journey'
import type { Coord } from '../../shared/types'
import { railOffset, type Rail, type RailNetwork } from './railNetwork'

export const bogieArm = 8.64
export const halfGap = 1.32
export const maxBend = 59
export const modelLength = (zoom: number, phone: boolean) =>
  clamp((phone ? 77 : 106) + (zoom - 14.4) * 12, phone ? 36 : 43, phone ? 98 : 131)

export type Pose = { coord: Coord; bearing: number; rail?: Rail; offset: number }
export type Motion = { from: Pose; to: Pose; time: number; duration: number }

function onRail(rail: Rail, offset: number): Pose {
  return { rail, offset, coord: rail.path.at(offset), bearing: rail.path.bearingAt(offset, 8) }
}

export function targetPose(train: Train, network: RailNetwork): Pose {
  const { run, position, bearing, observation } = train
  const rail = run && network.tracks[run.trip.pattern]
  if (rail && !observation && train.offset != null) return onRail(rail, railOffset(rail, train.offset))
  const raw = { coord: position, bearing, offset: 0 }
  if (!observation || train.inconsistent) return raw
  let best = Infinity,
    result: Pose = raw
  for (const candidate of rail ? [rail] : network.tracks) {
    if (candidate.line !== train.line) continue
    const here = candidate.path.project(position)
    if (here.distance > (rail ? 75 : 40)) continue
    const direction =
      observation.bearing == null
        ? 0
        : Math.abs(turnAngle(observation.bearing, candidate.path.bearingAt(here.offset)))
    const score = here.distance + (rail ? 0 : direction * 0.18)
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
  const { observation: fix, next, run } = train
  if (
    !rail ||
    !run ||
    !fix ||
    !next ||
    !fix.speed ||
    fix.speed < 0.6 ||
    fix.status === 1 ||
    train.inconsistent ||
    now <= fix.time ||
    (fix.bearing != null && Math.abs(turnAngle(fix.bearing, measured.bearing)) > 85)
  )
    return measured
  const stop = rail.offsets[next.index]
  const remaining = Math.min(300, stop - offset)
  if (!(remaining > 0)) return measured
  // Slow near the next platform or the end of the prediction window. Freeze
  // there until a new measurement arrives, including after a dropped update.
  const age = Math.min(46, now - fix.time)
  const elapsed = age <= 12 ? age : 12 + (age - 12) * 0.75 * (1 - (age - 12) / 68)
  const projected = elapsed * Math.min(fix.speed, 20)
  const braking = Math.min(65, remaining / 2)
  const cruise = remaining - braking
  const advance =
    projected <= cruise ? projected : remaining - braking * Math.exp((cruise - projected) / braking)
  return onRail(rail, offset + advance)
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
  // Join different numbers of parallel lines underneath the station marker.
  const blend = clamp(10 * metersPerPixel, 10, 55)
  const left = s - offsets[i],
    right = offsets[i + 1] - s
  if (i && left < blend) return lanes[i] + (lanes[i - 1] - lanes[i]) * 0.5 * (1 - left / blend)
  if (i + 1 < lanes.length && right < blend)
    return lanes[i] + (lanes[i + 1] - lanes[i]) * 0.5 * (1 - right / blend)
  return lanes[i]
}

// Extend the end tangents so the last bogie remains behind its cab at a terminus.
export function sample(rail: Rail, s: number, metersPerPixel = 0): Coord {
  const path = rail.path
  const offset = clamp(s, 0, path.total)
  let p = path.at(offset)
  const lateral =
    metersPerPixel === 0 ? 0 : laneAt(rail, offset, metersPerPixel) * Math.min(metersPerPixel, 3.8)
  if (lateral) p = move(p, path.bearingAt(offset, clamp(Math.abs(lateral) * 2, 5, 50)) + 90, lateral)
  if (s !== offset) p = move(p, path.bearingAt(offset, 5), s - offset)
  return p
}

export function articulation(pose: Pose, scale: number, metersPerPixel = 0) {
  const { rail, offset, coord, bearing: heading } = pose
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
  const pivot = sample(rail, offset, metersPerPixel)
  const arm = bogieArm * scale
  const tangent = (s: number) =>
    bearing(sample(rail, s - scale, metersPerPixel), sample(rail, s + scale, metersPerPixel))
  function end(direction: number) {
    // Solve for a fixed distance between pivots. On a curve the rail arc is
    // longer than this rigid wheelbase, especially with the enlarged map model.
    let arc = arm
    for (let i = 0; i < 6; i++) {
      const error = arm - distance(pivot, sample(rail!, offset + direction * arc, metersPerPixel))
      if (Math.abs(error) < 0.01) break
      arc = clamp(arc + error, arm * 0.65, arm * 1.32)
    }
    const s = offset + direction * arc
    const axle = sample(rail!, s, metersPerPixel)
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

// Find separated local maxima at the usual onboard zoom, once per preview.
// This reuses the timetable (including station dwell) and the model's wheelbase.
export function previewCurves(tt: Timetable, ride: Ride, rail: Rail) {
  const turns: { at: number; angle: number }[] = []
  const start = ride.from.departure
  const stop = ride.to.arrival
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
