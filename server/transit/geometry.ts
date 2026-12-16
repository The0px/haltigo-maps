import { match } from '../../shared/railSurvey'
import type { RouteShape } from '../../shared/routeShape'
import { alignBusLanes } from './stationWays'
import { trainGeometry } from './railway'
import type { Coord } from '../../shared/types'
import { distance, mix, track } from '../../shared/geo'
import type { Call, VehiclePoint } from '../../shared/transit'
import type { Pattern, Run } from './network'
import { segmentEnd as matchedSegment } from './roadTraffic'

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
  p: Pattern,
  ref: string,
  day: string,
  g: Geometry,
  calls: Call[],
  now: number,
): VehiclePoint | undefined {
  const rt = p.agency.rt
  if (!rt) return
  const gps = rt.vehicle(ref, day)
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
      ...(stopped ? { stopped: true } : { segmentEnd }),
      ...(leftPlatform ? { leftPlatform: true } : {}),
    }
  }
  if (calls[0].departure > now + 90 || calls.at(-1)!.arrival < now - 60) return
  const time = rt.fresh('positions')
  if (!time || g.schematic || p.agency.id !== 'stib') return
  // STIB reports a distance from a stop, not a GPS fix or a trip id.
  // Only associate an unambiguous point and direction near this passage.
  const i = calls.findLastIndex((c) => c.arrival <= time)
  if (i < 0 || i >= calls.length - 1 || Math.abs(calls[i].departure - time) > 350) return
  const position = rt.relative(p, i)
  if (!position || position.distance < 0) return
  let remaining = position.distance
  for (let j = g.offsets[i]; j < g.offsets[i + 1]; j++) {
    const a = g.path[j],
      b = g.path[j + 1],
      len = distance(a, b)
    if (remaining <= len)
      return {
        time,
        source: 'network',
        coord: mix(a, b, remaining / (len || 1)),
        speed: position.speed,
        segmentEnd: i + 1,
      }
    remaining -= len
  }
}
