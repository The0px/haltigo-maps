import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { distance, track, type Track } from '../../shared/geo'
import { Queue } from '../../shared/queue'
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

let network: Railway | undefined
export function trainGeometry(stops: Coord[]) {
  network ??= new Railway(
    JSON.parse(
      gunzipSync(readFileSync(new URL('../../data/infrabel.json.gz', import.meta.url))).toString(),
    ),
  )
  const path: Coord[] = [],
    offsets: number[] = []
  let schematic = false
  for (let i = 1; i < stops.length; i++) {
    const segment = network.between(stops[i - 1], stops[i])
    if (!segment) schematic = true
    const vertices = segment ?? [stops[i - 1], stops[i]]
    if (!path.length) {
      offsets.push(0)
      path.push(vertices[0])
    }
    for (let j = 1; j < vertices.length; j++) path.push(vertices[j])
    offsets.push(path.length - 1)
  }
  return { path, offsets, schematic }
}
