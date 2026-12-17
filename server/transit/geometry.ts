import { metroPin } from '../metroPlatforms'
import { match } from '../../shared/railSurvey'
import type { RouteShape } from '../../shared/routeShape'
import { placeStops } from './shapeStops'
import { alignBusLanes } from './stationWays'
import { trainGeometry } from './railway'
import type { Coord } from '../../shared/types'
import { bearing, distance, projectVehicle, track, turnAngle, type Track } from '../../shared/geo'
import { courseOf, type Call, type VehiclePoint } from '../../shared/transit'
import { arr, dep, scheduled, type Pattern, type Run } from './network'
import { point, pointKey } from './brussels'
import { confirmedSegment } from '../live'
import type { SegmentFix } from './realtime'

const platforms = new WeakMap<Pattern, string[]>()

export function matchedSegment(p: Pattern, sequence?: number, stopId?: string) {
  let ids = platforms.get(p)
  if (!ids) {
    ids = p.stops.map((i) => p.agency.book.platforms[i].id)
    platforms.set(p, ids)
  }
  return confirmedSegment(sequence, stopId, ids, p.sequences)
}

type Geometry = RouteShape & { offsets: number[] }
const cache = new Map<Pattern, Geometry>()
export function pathFor(pattern: Pattern): Geometry {
  const hit = cache.get(pattern)
  if (hit) return hit
  const scheduled = assemble(pattern)
  const g =
    pattern.agency.id === 'tec' && pattern.route.line.mode === 'metro'
      ? localTrack(pattern, scheduled)
      : scheduled
  if (cache.size >= 100) cache.delete(cache.keys().next().value!)
  cache.set(pattern, g)
  return g
}
// A change of platform affects the approach as well as the timetable.
const variants = new Map<Pattern, { key: string; geometry: Geometry; platforms: number[] }>()
export function geometryFor(run: Run) {
  const p = run.pattern
  const forecast =
    p.agency.id === 'sncb' && p.route.line.mode === 'train'
      ? p.agency.rt?.prediction(run.day.date, p, run.row)
      : undefined
  if (!forecast?.calls.some((c) => c?.alternative != null))
    return { geometry: pathFor(p), platforms: p.stops, key: undefined }
  const platforms = p.stops.map((n, i) => forecast.calls[i]?.alternative ?? n)
  const key = platforms.join('.')
  const last = variants.get(p)
  if (last?.key === key) return last
  const geometry = assemble(p, platforms)
  if (variants.size >= 64) variants.delete(variants.keys().next().value!)
  const result = { key, geometry, platforms }
  variants.set(p, result)
  return result
}
export function clearGeometry() {
  variants.clear()
  cache.clear()
}

// Both maps use the same surveyed track and stop order in Charleroi.
function localTrack(p: Pattern, g: Geometry): Geometry {
  const { lengths } = track(g.path)
  const survey = match(
    p.route.line.name,
    p.nodes.map((n, i) => metroPin(p.agency.book.platforms[p.stops[i]], n.stop)),
    g.offsets.map((i) => lengths[i]),
  )
  if (!survey) return g
  const path: Coord[] = [survey.path.at(survey.offsets[0])]
  const offsets = [0]
  for (let i = 1; i < survey.offsets.length; i++) {
    path.push(...survey.path.slice(survey.offsets[i - 1], survey.offsets[i]).slice(1))
    offsets.push(path.length - 1)
  }
  return { path, offsets, schematic: false }
}

function assemble(p: Pattern, platforms = p.stops): Geometry {
  const stops = platforms.map((i) => p.agency.book.platforms[i].coord)
  const fallback = { path: stops, offsets: stops.map((_, i) => i), schematic: true }
  const points = p.shape ? p.agency.shape.get(p.shape)?.points : undefined
  if (!points || points.byteLength < 16) {
    if (p.agency.id === 'sncb' && p.route.line.mode === 'train')
      return trainGeometry(
        p.nodes.map((n) => n.stop.coord),
        stops,
        platforms.map((i) => p.agency.book.platforms[i]),
      )
    return fallback
  }
  const raw = new Int32Array(points.buffer, points.byteOffset, points.byteLength / 4)
  const path: Coord[] = []
  for (let i = 0; i < raw.length; i += 2) {
    const c: Coord = [raw[i] / 1e6, raw[i + 1] / 1e6]
    const last = path.at(-1)
    if (!last || last[0] !== c[0] || last[1] !== c[1]) path.push(c)
  }
  if (path.length < 2) return fallback
  if (p.route.line.mode === 'bus') alignBusLanes(path)
  return placeStops(path, stops) ?? fallback
}
type Projection = ReturnType<Track['project']>

// When the measured heading agrees with displacement, the nearest point
// can still be on the wrong side of a crossing or a short hairpin. Only
// use an alternative that is close, aligned and unique within this range.
function directedFix(
  path: Track,
  coord: Coord,
  lo: number,
  hi: number,
  tolerance: number,
  heading?: number,
) {
  const nearest = path.project(coord, lo, hi)
  if (
    heading == null ||
    nearest.distance > tolerance ||
    Math.abs(turnAngle(heading, path.bearingAt(nearest.offset, 8))) < 80
  )
    return nearest
  const candidates: Projection[] = []
  if (nearest.offset - lo > 50) candidates.push(path.project(coord, lo, nearest.offset - 50))
  if (hi - nearest.offset > 50) candidates.push(path.project(coord, nearest.offset + 50, hi))
  const aligned = candidates.filter(
    (hit) =>
      hit.distance <= tolerance &&
      hit.distance <= nearest.distance + 10 &&
      Math.abs(turnAngle(heading, path.bearingAt(hit.offset, 8))) <= 40,
  )
  return aligned.length === 1 ? aligned[0] : nearest
}

// A vehicle may report the next platform while it is still approaching
// the previous one. On streets used twice this can pick the return trip.
// Use two recent observations only to break a near tie on the same road.
function approach(
  p: Pattern,
  g: Geometry,
  gps: VehiclePoint,
  prior: SegmentFix | undefined,
  end?: number,
) {
  if (!prior || !end || g.schematic || gps.stopped) return
  const old = matchedSegment(p, prior.sequence, prior.stopId)
  if (old !== end - 1 && old !== end) return
  const path = courseOf(g.path)
  const lo = path.lengths[g.offsets[Math.max(0, end - 2)]]
  const hi = path.lengths[g.offsets[end]]
  const tolerance = p.route.line.mode === 'bus' ? 17 : 32
  const heading =
    gps.bearing != null && gps.bearing >= 0 && gps.bearing < 360 && (gps.speed ?? 0) >= 0.6
      ? gps.bearing
      : undefined
  const courseHeading =
    heading != null &&
    distance(prior.coord, gps.coord) >= 12 &&
    Math.abs(turnAngle(heading, bearing(prior.coord, gps.coord))) < 45
      ? heading
      : undefined
  const before = directedFix(path, prior.coord, lo, hi, tolerance, courseHeading)
  if (before.distance > tolerance) return
  const reach = before.offset + 36 * (gps.time - prior.time) + 15
  const current = directedFix(
    path,
    gps.coord,
    before.offset,
    Math.min(hi, reach),
    tolerance,
    courseHeading,
  )
  if (current.distance > tolerance || current.offset >= reach || current.offset - before.offset < 6)
    return
  const segment = current.offset < path.lengths[g.offsets[end - 1]] ? end - 1 : end
  if (current.offset >= path.lengths[g.offsets[segment]] - 4) return
  if (heading != null && Math.abs(turnAngle(heading, path.bearingAt(current.offset, 8))) > 70) return
  const stops = g.offsets.map((i) => path.lengths[i])
  const primary = projectVehicle(path, stops, gps.coord, end)
  const difference = Math.abs(primary.offset - current.offset)
  if (difference < 50 || current.distance > primary.distance + 10) return
  const directed =
    courseHeading != null &&
    Math.abs(turnAngle(courseHeading, path.bearingAt(primary.offset, 8))) >= 80 &&
    Math.abs(turnAngle(courseHeading, path.bearingAt(current.offset, 8))) <= 40
  if (!directed) {
    if (difference < 150) return
    // At a bend, the new bearing may point straight down a different road
    // next to the *previous* fix. Preserve a consistent pair of projections
    // on the reported segments before considering a move to the other pass.
    const previous = projectVehicle(path, stops, prior.coord, old)
    const advance = primary.offset - previous.offset
    if (
      previous.distance <= tolerance &&
      primary.distance <= tolerance &&
      advance >= -5 &&
      advance <= 36 * (gps.time - prior.time) + 15
    )
      return
  }
  const other = segment === end ? primary : projectVehicle(path, stops, gps.coord, segment)
  if (Math.abs(other.offset - current.offset) < 1) return { segment }
  // Some services double back between the same two stops. Only a
  // contradictory measured heading can disambiguate these two branches.
  if (
    directed ||
    (heading != null && Math.abs(turnAngle(heading, path.bearingAt(primary.offset, 8))) > 110)
  )
    return { segment, position: current }
}

export function reported(
  run: Run,
  ref: string,
  g: Geometry,
  calls: Call[],
  now: number,
): VehiclePoint | undefined {
  const p = run.pattern,
    rt = p.agency.rt
  if (!rt) return
  const gps = rt.vehicle(ref, run.day.date)
  if (gps) {
    const {
      stopId,
      sequence,
      previousStop,
      stopped,
      coord,
      time,
      day,
      source,
      bearing,
      speed,
      unchangedSince,
    } = gps
    const point = { coord, time, day, source, bearing, speed, unchangedSince }
    const verified = matchedSegment(p, sequence, stopId)
    const placement = approach(p, g, gps, gps.previous, verified)
    const segmentEnd = placement?.segment ?? verified
    const leftPlatform =
      segmentEnd != null &&
      segmentEnd === verified &&
      previousStop &&
      distance(previousStop, g.path[g.offsets[segmentEnd - 1]]) < (p.route.line.mode === 'bus' ? 16 : 25)
    const fix: VehiclePoint = {
      ...point,
      segmentEnd,
      ...(stopped ? { stopped: true } : {}),
      ...(leftPlatform ? { leftPlatform: true } : {}),
    }
    if (placement?.position) fix.alignedOffset = placement.position.offset
    return fix
  }
  const time = rt.fresh('positions')
  if (!time || g.schematic || p.agency.id !== 'stib') return
  if (time > now + 15 || now - time >= 90) return
  const path = courseOf(g.path)
  const reading = rt.motion.get(run) ?? locateBrussels(run, g, calls, time, now)
  if (!reading) return
  return {
    time,
    source: 'network',
    coord: path.at(reading.offset),
    speed: reading.speed,
    segmentEnd: reading.index + 1,
  }
}

function locateBrussels(run: Run, g: Geometry, calls: Call[], time: number, now: number) {
  const p = run.pattern,
    rt = p.agency.rt
  if (!rt || calls[0].departure > now + 90 || calls.at(-1)!.arrival < now - 60) return
  let best: Link | undefined
  for (let i = 0; i < calls.length - 1; i++) {
    if (calls[i].departure > time + 120 || calls[i + 1].arrival < time - 120) continue
    const position = rt.relative(p, i)
    if (!position || position.distance < 0) continue
    const match = networkMatch(position, p, i, time, rt.fresh('updates'))
    if (
      !match ||
      match.pattern !== p ||
      match.row !== run.row ||
      match.day !== run.day.date ||
      match.index !== i ||
      (best && best.error <= match.error)
    )
      continue
    best = match
  }
  if (!best) return
  const offset = courseOf(g.path).lengths[g.offsets[best.index]] + best.distance
  return rt.motion.record(run, best.index, offset, best.distance)
}

type Relative = { distance: number; toward: string }
type Link = {
  pattern: Pattern
  index: number
  row: number
  day: string
  error: number
  distance: number
}
const links = new WeakMap<Relative, { issued?: number; match?: Link }>()

// A STIB position gives metres from a platform and a direction, without a
// trip ID. Rank all plausible passages, including adjacent stops when the
// clock is off. One point cannot be displayed on two different runs.
function networkMatch(position: Relative, p: Pattern, i: number, time: number, issued?: number) {
  const cached = links.get(position)
  if (cached && (cached.match || cached.issued === issued)) return cached.match
  const key = pointKey(p, i)
  const days = p.agency.window(time - 900, time + 360)
  let best: Link | undefined,
    runnerUp = Infinity
  for (const { pattern: q, index } of p.nodes[i].services) {
    if (
      q.route.line.name !== p.route.line.name ||
      index + 1 >= q.nodes.length ||
      pointKey(q, index) !== key ||
      point(q.agency.book.platforms[q.stops.at(-1)!].id) !== position.toward
    )
      continue
    const geo = pathFor(q)
    if (geo.schematic) continue
    const path = courseOf(geo.path)
    const length = path.lengths[geo.offsets[index + 1]] - path.lengths[geo.offsets[index]]
    if (!length || position.distance > length) continue
    const data = q.data
    for (const day of days)
      for (let row = 0; row < data.length; row += q.width) {
        const run = { pattern: q, day, row }
        if (dep(run, index) > time + 360 || arr(run, index + 1) < time - 360 || !scheduled(q, day, row))
          continue
        const forecast = q.agency.rt?.displayTimes(day.date, q, row)
        if (forecast?.cancelled) continue
        const from = forecast?.calls[index]?.departure ?? dep(run, index)
        const to = forecast?.calls[index + 1]?.arrival ?? arr(run, index + 1)
        const error = Math.abs(time - from - (to - from) * (position.distance / length))
        if (to < from || error > 120) continue
        const offset = path.lengths[geo.offsets[index]] + position.distance
        if (!q.agency.rt?.motion.accepts(run, index, offset)) continue
        if (!best || error < best.error) {
          runnerUp = best?.error ?? Infinity
          best = { pattern: q, index, row, day: day.date, error, distance: position.distance }
        } else runnerUp = Math.min(runnerUp, error)
      }
  }
  const match = best && runnerUp - best.error >= 15 ? best : undefined
  links.set(position, { issued, match })
  return match
}
