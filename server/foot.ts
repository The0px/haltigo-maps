import { gunzipSync } from 'node:zlib'
import { resolve } from 'node:path'
import { bearing, clamp, distance, mix, turnAngle } from '../shared/geo'
import { paceAdjustment } from '../shared/walking'
import type { Coord, Step, Walk, WalkSummary, WalkingPace } from '../shared/types'

export type FootQuery = {
  origin: Coord
  points: Coord[]
  mode: 'route' | 'from' | 'to'
  pace?: WalkingPace
}
const speeds = { foot: 1.32, road: 1.26, path: 1.15, main: 1.14, steps: 0.67 }
type Kind = keyof typeof speeds
export type StreetData = {
  bounds: [number, number, number, number]
  nodes: Coord[]
  ways: [string, Kind, number, number[]][]
}
type Road = { name: string; kind: Kind; oneWay: boolean }
type Edge = { a: number; b: number; length: number; road: Road }
type Snap = { edge: Edge; point: Coord; t: number; gap: number }
type Hop = { point: Coord; road: Road }
export const walkSeconds = (s: number, pace: WalkingPace = 'normal') =>
  Math.ceil((s * (100 + paceAdjustment[pace])) / 6000) * 60

// A binary min-heap lets one Dijkstra search serve all candidate stations, in either direction.
class Queue {
  private items: { id: number; cost: number }[] = []
  add(id: number, cost: number) {
    const list = this.items
    let i = list.length
    while (i) {
      const parent = (i - 1) >> 1
      if (list[parent].cost <= cost) break
      list[i] = list[parent]
      i = parent
    }
    list[i] = { id, cost }
  }
  take() {
    const list = this.items
    const first = list[0]
    const last = list.pop()
    if (last && list.length) {
      let i = 0
      while (i * 2 + 1 < list.length) {
        let child = i * 2 + 1
        if (child + 1 < list.length && list[child + 1].cost < list[child].cost) child++
        if (list[child].cost >= last.cost) break
        list[i] = list[child]
        i = child
      }
      list[i] = last
    }
    return first
  }
}

function endpoints(snap: Snap, reverse: boolean) {
  const {
    edge: { a, b, length, road },
    t,
  } = snap
  const ends = []
  if (!road.oneWay || reverse || t === 0) ends.push({ id: a, meters: length * t })
  if (!road.oneWay || !reverse || t === 1) ends.push({ id: b, meters: length * (1 - t) })
  return ends
}

function directions(start: Coord, hops: Hop[]) {
  const steps: Step[] = []
  const path = [start]
  let heading = 0
  for (const { point, road } of hops) {
    const a = path.at(-1)!
    const meters = distance(a, point)
    if (meters < 0.05) continue
    const next = bearing(a, point)
    const turn = turnAngle(heading, next)
    const angle = Math.abs(turn)
    const prev = steps.at(-1)
    const name = road.kind === 'steps' && !road.name ? 'les escaliers' : road.name
    if (!prev || prev.name !== name || (angle >= 48 && prev.distance > 3)) {
      const side = turn > 0 ? 'right' : 'left'
      const modifier =
        angle < 22 ? 'straight' : angle < 48 ? 'slight ' + side : angle < 132 ? side : 'sharp ' + side
      steps.push({
        type: !prev ? 'depart' : modifier === 'straight' ? 'new name' : 'turn',
        modifier: !prev ? undefined : modifier,
        name,
        coord: a,
        distance: meters,
      })
    } else prev.distance += meters
    path.push(point)
    heading = next
  }
  if (path.length === 1) path.push(start)
  steps.push({ type: 'arrive', coord: path.at(-1)!, name: '', distance: 0 })
  return { path, steps }
}

// Approximately 100 × 100 m at Charleroi. Use OSM node identities for connectivity so
// streets crossing underneath a bridge remain disconnected from the deck.
const cellX = (lon: number) => Math.floor(lon * 700)
const cellY = (lat: number) => Math.floor(lat * 1100)
const cell = (x: number, y: number) => x * 100000 + y

export class FootGraph {
  private grid = new Map<number, Edge[]>()
  private nodes: Coord[]
  private links: Edge[][]
  private bounds: StreetData['bounds']
  constructor({ bounds, nodes, ways }: StreetData) {
    this.bounds = bounds
    this.nodes = nodes.map(([x, y]) => [x / 1e6, y / 1e6])
    this.links = Array.from({ length: nodes.length }, () => [])
    for (const [name, kind, oneWay, ids] of ways) {
      const road = { name, kind, oneWay: !!oneWay }
      for (let i = 1; i < ids.length; i++) {
        const a = ids[i - 1],
          b = ids[i]
        const p = this.nodes[a],
          q = this.nodes[b]
        const length = distance(p, q)
        if (!length) continue
        const edge = { a, b, length, road }
        this.links[a].push(edge)
        this.links[b].push(edge)
        for (let x = cellX(Math.min(p[0], q[0])); x <= cellX(Math.max(p[0], q[0])); x++)
          for (let y = cellY(Math.min(p[1], q[1])); y <= cellY(Math.max(p[1], q[1])); y++) {
            const id = cell(x, y)
            let bucket = this.grid.get(id)
            if (!bucket) this.grid.set(id, (bucket = []))
            bucket.push(edge)
          }
      }
    }
  }
  private snap(coord: Coord) {
    const [west, south, east, north] = this.bounds
    const [lon, lat] = coord
    if (lon < west + 0.005 || lon > east - 0.005 || lat < south + 0.004 || lat > north - 0.004) return
    const cx = cellX(lon),
      cy = cellY(lat)
    const scale = Math.cos((lat * Math.PI) / 180)
    let best = Infinity,
      result: Snap | undefined
    for (let i = cx - 2; i <= cx + 2; i++)
      for (let j = cy - 2; j <= cy + 2; j++) {
        const edges = this.grid.get(cell(i, j))
        if (!edges) continue
        for (const edge of edges) {
          const a = this.nodes[edge.a],
            b = this.nodes[edge.b]
          const x = (b[0] - a[0]) * scale,
            y = b[1] - a[1]
          const t = clamp(((lon - a[0]) * scale * x + (lat - a[1]) * y) / (x * x + y * y), 0, 1)
          const point = mix(a, b, t),
            gap = distance(coord, point)
          const score = gap + (edge.road.kind === 'main' ? 8 : edge.road.kind === 'road' ? 3 : 0)
          if (score < best && gap < 150) {
            result = { edge, point, t, gap }
            best = score
          }
        }
      }
    return result
  }

  private surroundings(path: Coord[], route: Set<Edge>) {
    const roads: number[] = [],
      paths: number[] = []
    // Keep the streets being walked and both endpoints before spending the
    // remaining budget on neighbouring blocks. A long walk should not lose
    // its street context just before arrival.
    const blocks = new Set<number>()
    const corridor = new Set<number>()
    const around = (id: number) => {
      for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) blocks.add(id + cell(u, v))
    }
    const block = ([lon, lat]: Coord) => cell(cellX(lon), cellY(lat))
    around(block(path[0]))
    around(block(path.at(-1)!))
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      const count = Math.max(1, Math.ceil(distance(a, b) / 55))
      for (let j = 0; j <= count; j++) corridor.add(block(mix(a, b, j / count)))
    }
    for (const id of corridor) blocks.add(id)
    for (const id of corridor) around(id)
    const limit = 1600
    fill: for (const id of blocks) {
      for (const edge of this.grid.get(id) ?? []) {
        if (route.size >= limit) break fill
        route.add(edge)
      }
    }
    for (const edge of route) {
      const list = edge.road.kind === 'road' || edge.road.kind === 'main' ? roads : paths
      for (const node of [this.nodes[edge.a], this.nodes[edge.b]])
        list.push(Math.round(node[0] * 1e6), Math.round(node[1] * 1e6))
      if (roads.length + paths.length >= limit * 4) break
    }
    return { roads, paths }
  }
  search({ origin, points, mode, pace }: FootQuery): Walk | (WalkSummary | null)[] | undefined {
    const start = this.snap(origin)
    const targets = points.map((p) => this.snap(p))
    if (!start || targets.some((t) => !t)) return
    const reverse = mode === 'to'
    const costs = new Float64Array(this.nodes.length).fill(Infinity)
    const meters = new Float64Array(this.nodes.length)
    const via = mode === 'route' ? new Map<number, Edge>() : undefined
    const queue = new Queue()
    const pending = new Set<number>()
    for (const t of targets) for (const end of endpoints(t!, !reverse)) pending.add(end.id)
    for (const init of endpoints(start, reverse)) {
      const cost = init.meters / speeds[start.edge.road.kind]
      costs[init.id] = cost
      meters[init.id] = init.meters
      queue.add(init.id, cost)
    }
    while (pending.size) {
      const item = queue.take()
      if (!item) break
      const { id, cost } = item
      if (cost > costs[id]) continue
      pending.delete(id)
      for (const edge of this.links[id]) {
        if (edge.road.oneWay && (edge.a === id) === reverse) continue
        const next = edge.a === id ? edge.b : edge.a
        const total = cost + edge.length / speeds[edge.road.kind]
        if (total >= costs[next]) continue
        costs[next] = total
        meters[next] = meters[id] + edge.length
        via?.set(next, edge)
        queue.add(next, total)
      }
    }
    function finish(target: Snap) {
      let time = Infinity,
        length = 0,
        last = -1
      const delta = reverse ? start!.t - target.t : target.t - start!.t
      if (target.edge === start!.edge && (!target.edge.road.oneWay || delta >= 0)) {
        length = Math.abs(delta) * target.edge.length
        time = length / speeds[target.edge.road.kind]
      }
      for (const end of endpoints(target, !reverse)) {
        const total = costs[end.id] + end.meters / speeds[target.edge.road.kind]
        if (total < time) {
          time = total
          length = meters[end.id] + end.meters
          last = end.id
        }
      }
      if (!Number.isFinite(time)) return
      const summary = { distance: length, duration: walkSeconds(time, pace) }
      return { summary, last }
    }
    if (!via) return targets.map((t) => finish(t!)?.summary ?? null)
    const end = targets[0]!
    const result = finish(end)
    if (!result) return
    const hops: Hop[] = [{ point: end.point, road: end.edge.road }]
    const edges = new Set([start.edge, end.edge])
    for (let id = result.last; id !== -1;) {
      const edge = via.get(id)
      if (edge) edges.add(edge)
      hops.push({ point: this.nodes[id], road: edge?.road ?? start.edge.road })
      id = edge ? (edge.a === id ? edge.b : edge.a) : -1
    }
    const route = directions(start.point, hops.reverse())
    return {
      ...result.summary,
      ...route,
      streets: this.surroundings(route.path, edges),
      source: 'local',
      startGap: start.gap,
      endGap: end.gap,
    }
  }
}

let graph: Promise<FootGraph | undefined> | undefined
export async function localWalk(query: FootQuery) {
  graph ??= Bun.file(resolve(import.meta.dir, '../data/foot.json.gz'))
    .bytes()
    .then((bytes) => new FootGraph(JSON.parse(gunzipSync(bytes).toString())))
    .catch(() => undefined)
  return (await graph)?.search(query)
}
