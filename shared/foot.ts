import { Queue } from './queue'
import { tr } from './i18n'
import { bearing, clamp, distance, mix, track, turnAngle } from './geo'
import { pavementRoute, type Sides, type Stretch } from './pavements'
import { paceAdjustment } from './walking'
import type { Coord, Step, Walk, WalkSummary, WalkingPace } from './types'

export type FootQuery = {
  origin: Coord
  points: Coord[]
  mode: 'route' | 'from' | 'to'
  pace?: WalkingPace
}
const speeds = {
  foot: 1.32,
  sidewalk: 1.32,
  crossing: 1.32,
  road: 1.26,
  path: 1.15,
  main: 1.14,
  steps: 0.67,
}
type Kind = keyof typeof speeds
export type StreetData = {
  bounds: [number, number, number, number]
  nodes: Coord[]
  ways: [string, Kind, number, number[], Sides?][]
  pavements?: [way: number, segment: number, left: number, right: number][]
}
type Road = { name: string; kind: Kind; oneWay: boolean; street?: string }
type Edge = { a: number; b: number; length: number; road: Road; sides?: Sides }
type Snap = { edge: Edge; point: Coord; t: number }
type Hop = Stretch & { road: Road }

// Favour separately mapped pavements, paths and crossings over parallel
// carriageways. This is a choice cost and never inflates the displayed ETA.
function costPerMeter(edge: Edge) {
  const k = edge.road.kind
  const factor = k === 'main' || k === 'road' ? (edge.sides ? 1.06 : 1.16) : 1
  return factor / speeds[k]
}
export const walkSeconds = (s: number, pace: WalkingPace = 'normal') =>
  Math.ceil((s * (100 + paceAdjustment[pace])) / 6000) * 60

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

function turnModifier(turn: number) {
  const side = turn > 0 ? 'right' : 'left'
  const angle = Math.abs(turn)
  return angle < 22 ? 'straight' : angle < 48 ? 'slight ' + side : angle < 132 ? side : 'sharp ' + side
}

// Providers can supply only the line. Measure direction on either side of
// each bend so a kerb, a single noisy vertex or a curve gives at most one cue.
export function pathSteps(points: Coord[]): Step[] {
  const route = track(points)
  const turns: { index: number; angle: number }[] = []
  for (let i = 1; i < points.length - 1; i++) {
    const at = route.lengths[i]
    if (at < 3 || route.total - at < 3) continue
    const here = points[i]
    const turn = turnAngle(bearing(route.at(at - 8), here), bearing(here, route.at(at + 8)))
    if (Math.abs(turn) < 38) continue
    const prev = turns.at(-1)
    if (prev && at - route.lengths[prev.index] < 7 && turn * prev.angle > 0) {
      if (Math.abs(turn) > Math.abs(prev.angle)) {
        prev.index = i
        prev.angle = turn
      }
    } else turns.push({ index: i, angle: turn })
  }
  const anchors = [{ index: 0, angle: 0 }, ...turns, { index: points.length - 1, angle: 0 }]
  return anchors.map(({ index, angle }, i) => ({
    type: i === 0 ? 'depart' : i === anchors.length - 1 ? 'arrive' : 'turn',
    name: '',
    modifier: angle ? turnModifier(angle) : undefined,
    coord: points[index],
    distance: route.lengths[anchors[i + 1]?.index ?? index] - route.lengths[index],
  }))
}

function directions(start: Coord, hops: Hop[], origin: Coord, target: Coord, pace?: WalkingPace) {
  const { parts, shift } = pavementRoute(hops, origin, target)
  const pavements: number[] = []
  const steps: Step[] = []
  const path = [parts[0]?.[0] ?? start]
  let heading = 0,
    length = 0,
    seconds = 0
  for (const [i, { road, heading: next }] of hops.entries()) {
    const a = path.at(-1)!
    const section = parts[i]
    let meters = 0
    for (let j = 1; j < section.length; j++) {
      const segment = distance(path.at(-1)!, section[j])
      if (segment < 0.01) continue
      if (shift[i] && pavements.length < streetLimit * 4)
        appendSegment(pavements, path.at(-1)!, section[j])
      meters += segment
      path.push(section[j])
    }
    if (!meters) continue
    length += meters
    seconds += meters / speeds[road.kind]
    const turn = turnAngle(heading, next)
    const angle = Math.abs(turn)
    const prev = steps.at(-1)
    const name = road.kind === 'steps' && !road.name ? tr('les escaliers') : road.name
    if (!prev || prev.name !== name || (angle >= 48 && prev.distance > 3)) {
      const modifier = turnModifier(turn)
      steps.push({
        type: !prev ? 'depart' : modifier === 'straight' ? 'new name' : 'turn',
        modifier: !prev ? undefined : modifier,
        name,
        coord: a,
        distance: meters,
      })
    } else prev.distance += meters
    heading = next
  }
  if (path.length === 1) path.push(start)
  steps.push({ type: 'arrive', coord: path.at(-1)!, name: '', distance: 0 })
  return { path, steps, pavements, summary: { distance: length, duration: walkSeconds(seconds, pace) } }
}

const streetLimit = 1600
function appendSegment(list: number[], a: Coord, b: Coord) {
  list.push(
    Math.round(a[0] * 1e6),
    Math.round(a[1] * 1e6),
    Math.round(b[0] * 1e6),
    Math.round(b[1] * 1e6),
  )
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
  constructor({ bounds, nodes, ways, pavements = [] }: StreetData) {
    this.bounds = bounds
    this.nodes = nodes.map(([x, y]) => [x / 1e6, y / 1e6])
    this.links = Array.from({ length: nodes.length }, () => [])
    let cursor = 0
    for (const [way, [name, kind, oneWay, ids, sides]] of ways.entries()) {
      if (!Object.hasOwn(speeds, kind)) throw Error('Type de voie inconnu')
      const road: Road = { name, kind, oneWay: !!oneWay }
      if ((kind === 'road' || kind === 'main') && !sides?.some((side) => side < 0)) road.street = name
      for (let i = 1; i < ids.length; i++) {
        const a = ids[i - 1],
          b = ids[i]
        const p = this.nodes[a],
          q = this.nodes[b]
        const length = distance(p, q)
        const edge: Edge = { a, b, length, road }
        const surveyed = pavements[cursor]
        let [left, right] = sides ?? [0, 0]
        if (surveyed && surveyed[0] === way && surveyed[1] === i - 1) {
          cursor++
          if (left >= 0 && surveyed[2]) left = surveyed[2]
          if (right >= 0 && surveyed[3]) right = surveyed[3]
        }
        if (left > 0 || right > 0) edge.sides = [left, right]
        if (!length) continue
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
          const k = edge.road.kind
          const score = gap + (k === 'main' ? 8 : k === 'road' ? 4 : k === 'sidewalk' ? -1 : 0)
          if (score < best && gap < 150) {
            result = { edge, point, t }
            best = score
          }
        }
      }
    return result
  }

  private surroundings(path: Coord[], route: Set<Edge>, paths: number[]) {
    const roads: number[] = []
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
    const limit = streetLimit - paths.length / 4
    fill: for (const id of blocks) {
      for (const edge of this.grid.get(id) ?? []) {
        if (route.size >= limit) break fill
        route.add(edge)
      }
    }
    for (const edge of route) {
      if (roads.length + paths.length >= streetLimit * 4) break
      const list = edge.road.kind === 'road' || edge.road.kind === 'main' ? roads : paths
      appendSegment(list, this.nodes[edge.a], this.nodes[edge.b])
    }
    return { roads, paths }
  }
  search(
    { origin, points, mode, pace }: FootQuery,
    partialTable = false,
  ): Walk | (WalkSummary | null)[] | undefined {
    const start = this.snap(origin)
    const targets = points.map((p) => this.snap(p))
    if (!start || (mode === 'route' || !partialTable ? targets.some((t) => !t) : !targets.some(Boolean)))
      return
    const reverse = mode === 'to'
    const costs = new Float64Array(this.nodes.length).fill(Infinity)
    const via = new Array<Edge | undefined>(this.nodes.length)
    const queue = new Queue()
    const pending = new Set<number>()
    for (const t of targets) if (t) for (const end of endpoints(t, !reverse)) pending.add(end.id)
    for (const init of endpoints(start, reverse)) {
      const cost = init.meters * costPerMeter(start.edge)
      costs[init.id] = cost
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
        const total = cost + edge.length * costPerMeter(edge)
        if (total >= costs[next]) continue
        costs[next] = total
        via[next] = edge
        queue.add(next, total)
      }
    }
    const used = mode === 'route' ? new Set([start.edge]) : undefined
    const finish = (target: Snap, requested: Coord) => {
      let best = Infinity,
        last = -1
      const delta = reverse ? start.t - target.t : target.t - start.t
      if (target.edge === start.edge && (!target.edge.road.oneWay || delta >= 0))
        best = Math.abs(delta) * target.edge.length * costPerMeter(target.edge)
      for (const end of endpoints(target, !reverse)) {
        const cost = costs[end.id] + end.meters * costPerMeter(target.edge)
        if (cost < best) {
          best = cost
          last = end.id
        }
      }
      if (!Number.isFinite(best)) return
      // Recover the same geometry for matrix times and turn instructions.
      // Keep side selection relative to the actual walking direction, even
      // when the Dijkstra search ran backwards from a destination.
      const hops: Hop[] = []
      function add(edge: Edge, a: Coord, b: Coord, positive: boolean) {
        used?.add(edge)
        const length = distance(a, b)
        if (length < 0.01) return
        const [from, to] = reverse ? [b, a] : [a, b]
        const sides = edge.sides
        hops.push({
          from,
          to,
          heading: bearing(from, to),
          length,
          road: edge.road,
          street: edge.road.street,
          sides: sides && positive === reverse ? [sides[1], sides[0]] : sides,
        })
      }
      if (last === -1) add(target.edge, start.point, target.point, target.t > start.t)
      else {
        add(target.edge, this.nodes[last], target.point, last === target.edge.a)
        let id = last
        while (via[id]) {
          const edge = via[id]!
          const prev = edge.a === id ? edge.b : edge.a
          add(edge, this.nodes[prev], this.nodes[id], edge.b === id)
          id = prev
        }
        add(start.edge, start.point, this.nodes[id], id === start.edge.b)
      }
      return reverse
        ? directions(target.point, hops, requested, origin, pace)
        : directions(start.point, hops.reverse(), origin, requested, pace)
    }
    if (!used) return targets.map((t, i) => (t && finish(t, points[i])?.summary) ?? null)
    const result = finish(targets[0]!, points[0])
    if (!result) return
    const { path, steps, summary } = result
    return {
      ...summary,
      path,
      steps,
      streets: this.surroundings(path, used, result.pavements),
      source: 'local',
      startGap: distance(origin, path[0]),
      endGap: distance(points[0], path.at(-1)!),
    }
  }
}
