import { match } from '../../shared/railSurvey'
import type { RouteShape } from '../../shared/routeShape'
import { alignBusLanes } from './stationWays'
import { trainGeometry } from './railway'
import type { Coord } from '../../shared/types'
import { distance, track } from '../../shared/geo'
import { courseOf, type Call, type VehiclePoint } from '../../shared/transit'
import { arr, dep, scheduled, type Pattern, type Run } from './network'
import { point, pointKey } from './brussels'
import { confirmedSegment } from '../live'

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
    p.nodes.map((n) => n.stop),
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
  // Stop anchors are inserted into the provider polyline. Limit each search
  // to the remaining stretch so a return loop never flips the vehicle around.
  const offsets: number[] = []
  const line = track(path)
  const near: Coord[] = []
  let last = 0,
    start = 0
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i]
    let hit = line.project(stop, last)
    if (i === 0 && distance(stop, path[0]) < 50) hit = { ...hit, offset: 0, point: path[0] }
    if (i === stops.length - 1 && distance(stop, path.at(-1)!) < 60)
      hit = { ...hit, offset: line.total, point: path.at(-1)! }
    if (hit.distance > 300 || (i > 0 && hit.offset === last && distance(stop, stops[i - 1]) > 120))
      return fallback
    while (start < path.length && line.lengths[start] < hit.offset) {
      if (i > 0 && line.lengths[start] > last && distance(near.at(-1)!, path[start]) > 3)
        near.push(path[start])
      start++
    }
    offsets.push(near.length)
    near.push(hit.point)
    last = hit.offset
  }
  return { path: near, offsets, schematic: false }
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
    const segmentEnd = matchedSegment(p, sequence, stopId)
    const leftPlatform =
      segmentEnd != null &&
      previousStop &&
      distance(previousStop, g.path[g.offsets[segmentEnd - 1]]) < (p.route.line.mode === 'bus' ? 16 : 25)
    return {
      ...point,
      segmentEnd,
      ...(stopped ? { stopped: true } : {}),
      ...(leftPlatform ? { leftPlatform: true } : {}),
    }
  }
  if (calls[0].departure > now + 90 || calls.at(-1)!.arrival < now - 60) return
  const time = rt.fresh('positions')
  if (!time || g.schematic || p.agency.id !== 'stib') return
  if (time > now + 15 || now - time >= 90) return
  const path = courseOf(g.path)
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
  const offset = path.lengths[g.offsets[best.index]] + best.distance
  return {
    time,
    source: 'network',
    coord: path.at(offset),
    speed: rt.motion.speed(run, best.index, offset, best.distance),
    segmentEnd: best.index + 1,
  }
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
  if (cached && cached.issued === issued) return cached.match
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
