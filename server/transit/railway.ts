import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { bearing, distance, track, turnAngle, type Track } from '../../shared/geo'
import { Queue } from '../../shared/queue'
import type { Platform } from './schema'
import { fitPlatforms } from './platforms'
import type { Gap } from '../../shared/routeShape'
import type { Coord } from '../../shared/types'

type Section = {
  a: number
  b: number
  track: Track
  minX: number
  maxX: number
  minY: number
  maxY: number
}
type Snap = { edge: Section; at: number; gap: number }
type Step = { edge: Section; start: number; end: number; prev?: Step }
type Packed = [number, number, number[]]

// Infrabel, "Sections de ligne" (CC0). Routing an ordered pair of scheduled
// stations gives an indicative rail path, never a measured track assignment.
class Railway {
  private readonly edges: Section[] = []
  private readonly nodes: Section[][] = []
  private readonly snaps = new WeakMap<Coord, Snap[]>()
  private readonly cache = new WeakMap<Coord, WeakMap<Coord, Coord[]>>()
  constructor(data: Packed[]) {
    for (const [a, b, deltas] of data) {
      let x = 0,
        y = 0
      const points: Coord[] = []
      for (let i = 0; i < deltas.length; i += 2) {
        x += deltas[i]
        y += deltas[i + 1]
        points.push([x / 100000, y / 100000])
      }
      const lon = points.map((p) => p[0]),
        lat = points.map((p) => p[1])
      const edge = {
        a,
        b,
        track: track(points),
        minX: Math.min(...lon) - 0.006,
        maxX: Math.max(...lon) + 0.006,
        minY: Math.min(...lat) - 0.004,
        maxY: Math.max(...lat) + 0.004,
      }
      this.edges.push(edge)
      for (const node of [a, b]) (this.nodes[node] ??= []).push(edge)
    }
  }
  private snap(point: Coord) {
    const saved = this.snaps.get(point)
    if (saved) return saved
    const hits: Snap[] = []
    for (const edge of this.edges) {
      if (point[0] < edge.minX || point[0] > edge.maxX || point[1] < edge.minY || point[1] > edge.maxY)
        continue
      const hit = edge.track.project(point)
      if (hit.distance < 370) hits.push({ edge, at: hit.offset, gap: hit.distance })
    }
    hits.sort((a, b) => a.gap - b.gap)
    // Multiple parallel tracks may serve the same station. Restricting the
    // search to the nearest one would imply a U-turn at the next junction.
    const result = hits.filter((s) => s.gap <= hits[0].gap + 95).slice(0, 12)
    this.snaps.set(point, result)
    return result
  }
  private path(starts: Snap[], ends: Snap[], limit: number) {
    const penalty = (s: Snap) => s.gap * 9
    limit += penalty(starts[0]) + penalty(ends[0])
    const frontier = new Queue()
    const best = new Float64Array(this.nodes.length).fill(Infinity)
    const steps: Step[] = []
    const visit = (node: number, step: Step, cost: number) => {
      if (cost >= best[node] || cost > limit) return
      best[node] = cost
      steps[node] = step
      frontier.add(node, cost)
    }
    let result: Step | undefined
    for (const start of starts) {
      const from = penalty(start)
      visit(start.edge.a, { edge: start.edge, start: start.at, end: 0 }, from + start.at)
      visit(
        start.edge.b,
        { edge: start.edge, start: start.at, end: start.edge.track.total },
        from + start.edge.track.total - start.at,
      )
      for (const end of ends)
        if (start.edge === end.edge) {
          const cost = from + penalty(end) + Math.abs(start.at - end.at)
          if (cost < limit) {
            result = { edge: start.edge, start: start.at, end: end.at }
            limit = cost
          }
        }
    }
    for (let current = frontier.take(); current; current = frontier.take()) {
      const { id, cost } = current
      if (cost > limit) break
      if (cost > best[id]) continue
      const prev = steps[id]
      for (const end of ends)
        if (id === end.edge.a || id === end.edge.b) {
          const from = id === end.edge.a ? 0 : end.edge.track.total
          const total = cost + penalty(end) + Math.abs(from - end.at)
          if (total <= limit) {
            limit = total
            result = { prev, edge: end.edge, start: from, end: end.at }
          }
        }
      for (const edge of this.nodes[id]) {
        const len = edge.track.total
        const forward = edge.a === id
        visit(
          forward ? edge.b : edge.a,
          { prev, edge, start: forward ? 0 : len, end: forward ? len : 0 },
          cost + len,
        )
      }
    }
    return result
  }
  between(a: Coord, b: Coord): Coord[] | undefined {
    const memo = this.cache.get(a)
    const path = memo?.get(b)
    if (path) return path
    const p = this.snap(a),
      q = this.snap(b)
    if (!p.length || !q.length) return
    const direct = distance(a, b)
    const last = this.path(p, q, direct * 1.95 + 1500)
    if (!last) return
    const route: Coord[] = []
    // Reconstruct from the destination, walking each section backwards.
    for (let s: Step | undefined = last; s; s = s.prev) {
      const { track: t } = s.edge
      const coords = s.start < s.end ? t.slice(s.start, s.end).reverse() : t.slice(s.end, s.start)
      for (const c of coords) if (!route.length || distance(route.at(-1)!, c) > 1) route.push(c)
    }
    if (route.length < 2) return
    route.reverse()
    if (memo) memo.set(b, route)
    else this.cache.set(a, new WeakMap([[b, route]]))
    return route
  }
}

// The station centroid may project onto a short side branch shared by
// two independently routed sections. Trim only a retraced stub with a
// through alignment on both sides. Keep reversals at terminal stations.
export function throughPlatform(path: Coord[], start: number, next: Coord[], station: Coord) {
  let incoming = path.length - 1,
    outgoing = 0
  while (
    incoming > start + 1 &&
    outgoing + 2 < next.length &&
    distance(path[incoming - 1], next[outgoing + 1]) < 2 &&
    distance(station, path[incoming - 1]) < 125
  ) {
    incoming--
    outgoing++
  }
  if (!outgoing) return 0
  const enter = bearing(path[incoming - 1], path[incoming])
  const leave = bearing(next[outgoing], next[outgoing + 1])
  return Math.abs(turnAngle(enter, leave)) < 65 ? outgoing : 0
}

// A change of parallel track at a station can draw a short dogleg across
// the platforms. Only straighten a narrow corridor with parallel approaches.
// Keep curved stations, reversals and distant branches as surveyed.
export function alignPlatform(path: Coord[], start: number, stop: number, end: number) {
  let a = stop,
    b = stop
  while (a > start && distance(path[a], path[stop]) < 95) a--
  while (b < end && distance(path[b], path[stop]) < 95) b++
  if (a === stop || b === stop || b - a < 3) return
  const enter = bearing(path[a], path[a + 1])
  const exit = bearing(path[b - 1], path[b])
  if (Math.abs(turnAngle(enter, exit)) > 9) return
  const chord = track([path[a], path[b]])
  if (chord.total < 150 || chord.total > 450) return
  let kinks = false,
    offset = 0
  const points: Coord[] = []
  for (let i = a + 1; i < b; i++) {
    const hit = chord.project(path[i])
    if (hit.distance > 14 || hit.offset <= offset || hit.offset >= chord.total) return
    const turn = turnAngle(bearing(path[i - 1], path[i]), bearing(path[i], path[i + 1]))
    if (Math.abs(turn) > 10) kinks = true
    points.push(hit.point)
    offset = hit.offset
  }
  if (kinks) for (let i = 0; i < points.length; i++) path[a + 1 + i] = points[i]
}

let network: Railway | undefined
export function trainGeometry(stops: Coord[], platforms: Coord[] = stops, identifiers?: Platform[]) {
  network ??= new Railway(
    JSON.parse(
      gunzipSync(readFileSync(new URL('../../data/infrabel.json.gz', import.meta.url))).toString(),
    ),
  )
  const path: Coord[] = [],
    offsets: number[] = []
  const gaps: Gap[] = []
  let previousRail = false
  for (let i = 1; i < stops.length; i++) {
    const segment = network.between(stops[i - 1], stops[i])
    const vertices = segment ?? [stops[i - 1], stops[i]]
    let skip = 0
    if (!path.length) {
      offsets.push(0)
      path.push(vertices[0])
    } else if (segment && previousRail) {
      skip = throughPlatform(path, offsets[offsets.length - 2], vertices, stops[i - 1])
      if (skip) {
        path.length -= skip
        offsets[offsets.length - 1] = path.length - 1
      }
    }
    for (let j = 1 + skip; j < vertices.length; j++) path.push(vertices[j])
    if (previousRail && segment) alignPlatform(path, offsets[i - 2], offsets[i - 1], path.length - 1)
    if (!segment) {
      const last = gaps.at(-1)
      if (last && last[1] === i - 1) last[1] = i
      else gaps.push([i - 1, i])
    }
    previousRail = !!segment
    offsets.push(path.length - 1)
  }
  // Route the entire station on one network node. At the final approach
  // align with the scheduled platform instead of stacking every train.
  return fitPlatforms(path, offsets, platforms, gaps, identifiers)
}
