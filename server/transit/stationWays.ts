import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { bearing, distance, track, turnAngle, type Track } from '../../shared/geo'
import type { Coord } from '../../shared/types'
import type { Platform } from './schema'
import type { AreaTrack, TransitFilter } from '../../shared/transit'

type Dataset = [[string, string, number, Coord[]][], Coord[][]]
type Stop = { id: string; label: string; point: Coord; offset: number; line: Track }
type Lane = { line: Track; left: number; right: number; south: number; north: number }
const cells = new Map<number, Lane[]>()
const stations: Stop[] = []
const numbers = new Map<string, Stop[]>()
const column = (x: number) => Math.floor(x * 500)
const cell = (x: number, y: number) => x * 100000 + y
const unpack = (row: Coord[]) => track(row.map(([x, y]): Coord => [x / 1e6, y / 1e6]))
let loaded = false
function prepare() {
  if (loaded) return
  const [rail, bus] = JSON.parse(
    gunzipSync(readFileSync(new URL('../../data/station-ways.json.gz', import.meta.url))).toString(),
  ) as Dataset
  for (const [id, label, index, path] of rail) {
    const line = unpack(path)
    const stop = { id, label, line, point: line.coords[index], offset: line.lengths[index] }
    stations.push(stop)
    const list = numbers.get(label) ?? []
    list.push(stop)
    numbers.set(label, list)
  }
  for (const path of bus) {
    const line = unpack(path)
    if (line.total < 3) continue
    const lons = line.coords.map((p) => p[0]),
      lats = line.coords.map((p) => p[1])
    const lane = {
      line,
      left: Math.min(...lons) - 0.00017,
      right: Math.max(...lons) + 0.00017,
      south: Math.min(...lats) - 0.00011,
      north: Math.max(...lats) + 0.00011,
    }
    for (let x = column(lane.left); x <= column(lane.right); x++)
      for (let y = column(lane.south); y <= column(lane.north); y++) {
        const key = cell(x, y)
        const list = cells.get(key) ?? []
        list.push(lane)
        cells.set(key, list)
      }
  }
  loaded = true
}

// SNCB often supplies one point for both sides of an island. Match the
// actual stopping position on the rail, independently of travel direction.
// Never associate a neighbouring station's platform or a conflicting ID.
export function railPosition(platform: Platform) {
  if (!platform.label) return
  prepare()
  let found: Stop | undefined
  for (const s of numbers.get(platform.label) ?? []) {
    if (
      Math.abs(s.point[1] - platform.coord[1]) > 0.0016 ||
      Math.abs(s.point[0] - platform.coord[0]) > 0.0026
    )
      continue
    const exact = s.id === platform.id
    if ((!exact && s.id) || distance(s.point, platform.coord) > (exact ? 165 : 92)) continue
    if (exact) return s
    if (found) return
    found = s
  }
  return found
}

export function runningAxis(s: Stop, direction: number) {
  let heading = s.line.bearingAt(s.offset, 45)
  if (Math.abs(turnAngle(heading, direction)) > 90) heading += 180
  if (Math.abs(turnAngle(heading, direction)) > 34) return
  return { coord: s.point, heading, length: Math.max(100, s.line.total) }
}

// Match only runs of parallel samples, never a lone point at an intersection.
// This adjusts the scheduled polyline. It never relocates a GPS observation.
export function alignBusLanes(points: Coord[]) {
  if (points.length < 3) return
  prepare()
  const candidates = new Map<number, Coord>()
  for (const [i, p] of points.entries()) {
    const lanes = cells.get(cell(column(p[0]), column(p[1])))
    if (!lanes) continue
    const heading = bearing(points[Math.max(0, i - 1)], points[Math.min(i + 1, points.length - 1)])
    let score = 11
    for (const lane of lanes) {
      if (p[0] < lane.left || p[0] > lane.right || p[1] < lane.south || p[1] > lane.north) continue
      const h = lane.line.project(p)
      if (h.distance >= score) continue
      const yaw = Math.abs(turnAngle(heading, lane.line.bearingAt(h.offset, 6)))
      const diff = Math.min(yaw, 180 - yaw)
      if (diff > 25) continue
      const ranking = h.distance + diff * 0.07
      if (ranking >= score) continue
      // Endpoints cap a projection: avoid piling multiple samples up on them.
      if ((h.offset < 0.2 || h.offset > lane.line.total - 0.2) && h.distance > 3.5) continue
      score = ranking
      candidates.set(i, h.point)
    }
  }
  const aligned = new Map<number, Coord>()
  for (const [i, p] of candidates) {
    const first = i - (candidates.has(i - 1) ? (candidates.has(i - 2) ? 2 : 1) : 0)
    const last = i + (candidates.has(i + 1) ? (candidates.has(i + 2) ? 2 : 1) : 0)
    if (last - first < 2 || distance(points[first], points[last]) < 15) continue
    const safe = (j: number) => {
      if (!points[j]) return true
      const q = candidates.get(j) ?? points[j]
      const d = distance(p, q)
      const span = distance(points[i], points[j])
      return (
        (span < 0.6 && d < 0.6) ||
        (d > span * 0.5 &&
          d < span * 1.6 &&
          Math.abs(turnAngle(bearing(points[i], points[j]), bearing(p, q))) < 32)
      )
    }
    if (safe(i - 1) && safe(i + 1)) aligned.set(i, p)
  }
  for (const [index, p] of aligned) points[index] = p
}

// Supply a small static underlay for close-ups. The browser reuses this
// on every subsequent live update for the same area.
export function stationWays(center: Coord, radius: number, filter: TransitFilter) {
  const result: AreaTrack[] = []
  if (radius > 4100) return result
  prepare()
  const metres = Math.min(1400, radius)
  const dx = metres / 68000,
    dy = metres / 110000
  if ((!filter.mode || filter.mode === 'bus') && filter.operator !== 'sncb') {
    const unique = new Set<Lane>()
    for (let x = column(center[0] - dx); x <= column(center[0] + dx); x++)
      for (let y = column(center[1] - dy); y <= column(center[1] + dy); y++)
        for (const lane of cells.get(cell(x, y)) ?? []) {
          if (
            unique.has(lane) ||
            lane.right < center[0] - dx ||
            lane.left > center[0] + dx ||
            lane.north < center[1] - dy ||
            lane.south > center[1] + dy
          )
            continue
          unique.add(lane)
        }
    for (const { lane } of [...unique]
      .map((lane) => ({ lane, gap: lane.line.project(center).distance }))
      .sort((a, b) => a.gap - b.gap)
      .slice(0, 100))
      result.push({ path: lane.line.coords, color: '#c4cfdb', kind: 'lane' })
  }
  if ((!filter.mode || filter.mode === 'train') && (!filter.operator || filter.operator === 'sncb')) {
    for (const s of stations)
      if (
        Math.abs(s.point[0] - center[0]) <= dx &&
        Math.abs(s.point[1] - center[1]) <= dy &&
        distance(s.point, center) <= metres
      )
        result.push({ path: s.line.coords, color: '#64798e', kind: 'rail' })
  }
  return result
}
