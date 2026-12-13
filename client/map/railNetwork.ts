import surveyed from '../../data/rails.json'
import type { Station, Coord, Line } from '../../shared/types'
import type { Timetable, Visit } from '../../shared/metro'
import type { Progress } from '../../shared/tracking'
import { bearing, clamp, distance, mix, move, track, turnAngle, type Track } from '../../shared/geo'

export type Segment = { from: string; coords: Coord[]; lines: Line[]; surveyed: boolean }
export type Span = [start: number, end: number]
export type Rail = {
  path: Track
  line: Line
  offsets: number[]
  names?: string[]
  schedule: number[]
  lanes: number[]
  tunnels?: Span[]
  bridges?: Span[]
  upper?: Span[]
  survey?: NonNullable<ReturnType<typeof match>>
  cab?: { halfLengths: number[]; buffer: boolean; single: Span[]; left?: Span }
}

const references = surveyed.map((r) => {
  const path = track(r.coords as Coord[])
  const distances = (spans: number[][]): Span[] =>
    spans.map(([a, b]) => [path.lengths[a], path.lengths[b]])
  return {
    line: r.line,
    path,
    platforms: r.platforms,
    tunnels: distances(r.tunnels),
    bridges: distances(r.bridges),
    upper: distances(r.upper),
    junctions: distances(r.junctions),
  }
})
const edgeKey = (a: Station, b: Station) => [a.id, b.id].sort().join('>')
export const lineGap = (count: number) => (count > 2 ? 5.8 : 7)
export const lineOffset = (count: number, i: number) => (i - (count - 1) / 2) * lineGap(count)

export function rounded(points: Coord[], limit: number) {
  const clean = points.filter(
    (p, i) => !i || i === points.length - 1 || distance(p, points[i - 1]) > 0.6,
  )
  const out = [clean[0]]
  for (let i = 1; i < clean.length - 1; i++) {
    const a = clean[i - 1],
      b = clean[i],
      c = clean[i + 1]
    const beforeLength = distance(a, b),
      afterLength = distance(b, c)
    const cut = Math.min(beforeLength * 0.42, afterLength * 0.42, limit)
    const angle = Math.abs(turnAngle(bearing(a, b), bearing(b, c)))
    if (cut < 0.5 || angle < 2) {
      out.push(b)
      continue
    }
    const before = mix(b, a, cut / beforeLength),
      after = mix(b, c, cut / afterLength)
    const steps = clamp(Math.ceil(angle / 4), 2, 18)
    for (let n = 0; n <= steps; n++) {
      const t = n / steps
      out.push(mix(mix(before, b, t), mix(b, after, t), t))
    }
  }
  return [...out, clean.at(-1)!]
}

// Match by line, direction and station order rather than relying on GTFS IDs staying stable.
// A new branch or a substantial detour keeps its published shape.
function match(line: Line, stops: Station[], scheduled: number[]) {
  for (const reference of references) {
    if (reference.line !== line) continue
    const points = stops.map((s) => reference.path.project(s.coord))
    if (
      points.every((p, i) => {
        if (p.distance > 115) return false
        if (!i) return true
        const length = p.offset - points[i - 1].offset
        const planned = scheduled[i] - scheduled[i - 1]
        return length > 25 && length > planned * 0.4 && length < planned * 1.8
      })
    )
      return { ...reference, offsets: points.map((p) => p.offset) }
  }
}

// Where the common line changes track at a junction, blend the few metres between
// the two platforms over the approach instead of adding a kink at the station.
function join(points: Coord[], from: Coord, to: Coord, limit: number) {
  const first = points[0],
    last = points.at(-1)!
  const interior: Coord[] = []
  for (const point of points.slice(1, -1)) {
    const a = distance(first, point),
      b = distance(last, point)
    if (a < 1 || b < 1) continue
    const start = Math.max(0, 1 - a / 80),
      end = Math.max(0, 1 - b / 80)
    interior.push([
      point[0] + (from[0] - first[0]) * start + (to[0] - last[0]) * end,
      point[1] + (from[1] - first[1]) * start + (to[1] - last[1]) * end,
    ])
  }
  return rounded([from, ...interior, to], limit)
}

// A branching station can have a slightly different platform alignment on each
// route. Give its approaches a common tangent without moving the station itself.
function smoothJunctions(edges: Map<string, Segment>) {
  type End = { segment: Segment; reverse: boolean; angle: number }
  const ends = new Map<Coord, End[]>()
  for (const segment of edges.values()) {
    const points = segment.coords
    for (const reverse of [false, true]) {
      const [a, b] = reverse ? [points.at(-1)!, points.at(-2)!] : [points[0], points[1]]
      const group = ends.get(a) ?? []
      group.push({ segment, reverse, angle: bearing(a, b) })
      ends.set(a, group)
    }
  }
  for (const [a, group] of ends) {
    if (group.length < 2) continue
    const base = group[0].angle
    const axes = group.map((end) => turnAngle(2 * base, 2 * end.angle) / 2)
    const min = Math.min(...axes),
      max = Math.max(...axes)
    if (max - min < 6 || max - min > 75) continue
    const middle = (min + max) / 2
    for (const [i, { segment, reverse, angle }] of group.entries()) {
      if (Math.abs(middle - axes[i]) < 2) continue
      const path = track(reverse ? [...segment.coords].reverse() : segment.coords)
      const reach = Math.min(50, path.total * 0.24)
      const d = path.at(reach)
      const b = move(a, angle + middle - axes[i], reach / 3),
        c = move(d, path.bearingAt(reach, 3), -reach / 3)
      const adjusted = [a]
      for (let j = 1; j < 16; j++) {
        const t = j / 16
        const ab = mix(a, b, t),
          bc = mix(b, c, t),
          cd = mix(c, d, t)
        adjusted.push(mix(mix(ab, bc, t), mix(bc, cd, t), t))
      }
      adjusted.push(...path.slice(reach, path.total))
      segment.coords = reverse ? adjusted.reverse() : adjusted
    }
  }
}

export function buildRails(tt: Timetable) {
  const edges = new Map<string, Segment>()
  const stops = new Map<string, Coord>()
  const routes = tt.data.patterns.map((p, index) => ({
    p,
    index,
    stations: p.stops.map((id) => tt.data.stations[tt.data.platforms[id].station]),
  }))
  const mappings = routes.map(({ p, index, stations }) =>
    match(p.line, stations, tt.tracks[index].offsets),
  )
  const ordered = [...routes].sort(
    (a, b) => a.p.line.localeCompare(b.p.line) || b.p.stops.length - a.p.stops.length,
  )
  for (const { p, index, stations } of ordered) {
    const scheduled = tt.tracks[index]
    const mapped = mappings[index]
    const { path, offsets } = mapped ?? scheduled
    stations.forEach((s, i) => {
      if (!stops.has(s.id)) stops.set(s.id, mapped ? path.at(offsets[i]) : s.coord)
    })
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i - 1],
        b = stations[i]
      const key = edgeKey(a, b)
      const existing = edges.get(key)
      if (existing) {
        if (!existing.lines.includes(p.line)) existing.lines.push(p.line)
        continue
      }
      const coords = join(
        path.slice(offsets[i - 1], offsets[i]),
        stops.get(a.id)!,
        stops.get(b.id)!,
        mapped ? 16 : 55,
      )
      edges.set(key, { from: a.id, coords, lines: [p.line], surveyed: !!mapped })
    }
  }
  smoothJunctions(edges)
  const tracks: Rail[] = routes.map(({ p, index, stations }) => {
    const coords: Coord[] = [stops.get(stations[0].id)!]
    const indexes = [0],
      lanes: number[] = []
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i - 1],
        b = stations[i],
        edge = edges.get(edgeKey(a, b))!
      const forward = edge.from === a.id
      const part = forward ? edge.coords : [...edge.coords].reverse()
      coords.push(...part.slice(1))
      indexes.push(coords.length - 1)
      lanes.push((forward ? 1 : -1) * lineOffset(edge.lines.length, edge.lines.indexOf(p.line)))
    }
    const path = track(coords)
    const offsets = indexes.map((i) => path.lengths[i])
    // Use the same station anchors as the smoothed rails. The two directions
    // can run on different tracks, with slightly different tunnel mouths.
    const mapped = mappings[index]
    function align(spans: Span[] = []): Span[] {
      if (!mapped) return []
      const convert = (s: number) => mapOffset(mapped.offsets, offsets, s)
      return spans.map(([a, b]): Span => [convert(a), convert(b)]).filter(([a, b]) => b > a)
    }
    return {
      path,
      line: p.line,
      offsets,
      survey: mapped,
      names: stations.map((s) => s.name),
      tunnels: align(mapped?.tunnels),
      bridges: align(mapped?.bridges),
      upper: align(mapped?.upper),
      schedule: tt.tracks[index].offsets,
      lanes,
    }
  })
  return { sections: [...edges.values()], tracks, station: (s: Station) => stops.get(s.id) ?? s.coord }
}
export type RailNetwork = ReturnType<typeof buildRails>

// Preserve timetable progress between the same two stops even when the detailed
// physical track is longer than the simplified GTFS polyline.
export function railOffset(rail: Rail, offset: number) {
  return mapOffset(rail.schedule, rail.offsets, offset)
}
export function scheduleOffset(rail: Rail, meters: number) {
  return mapOffset(rail.offsets, rail.schedule, meters)
}
function mapOffset(schedule: number[], offsets: number[], offset: number) {
  const i = schedule.findIndex((s, i) => i > 0 && s >= offset)
  if (i < 0) return offsets.at(-1)!
  const t = clamp((offset - schedule[i - 1]) / Math.max(0.01, schedule[i] - schedule[i - 1]), 0, 1)
  return offsets[i - 1] + t * (offsets[i] - offsets[i - 1])
}

export function inSpan(spans: Span[] | undefined, offset: number) {
  return spans?.some(([a, b]) => offset >= a && offset <= b) ?? false
}
export function underground(rail: Rail, offset: number) {
  return inSpan(rail.tunnels, offset)
}

export function platformAt(rail: Rail, offset: number, ...visits: (Visit | undefined)[]) {
  return visits.find((v) => v && !v.skipped && Math.abs(rail.offsets[v.index] - offset) < 0.01)
}

// Panels and instruments measure the distance along the physical track.
// Stop detection and notifications keep the original GPS/TEC progress.
export function rideDisplay(rail: Rail, p: Progress, offset: number, waypoint?: Visit) {
  const uncertain = ['waiting', 'outside', 'conflict', 'lost'].includes(p.source)
  // A TEC fix can be inside the detection radius while the drawing is
  // approaching the platform, or already departing from it.
  const projected = p.source === 'tec' && !p.completed
  const gap = projected && p.current ? rail.offsets[p.current.index] - offset : 0
  const current = Math.abs(gap) <= 2 ? p.current : undefined
  const next = gap > 2 ? p.current : p.next
  const ahead = next ? Math.max(0, rail.offsets[next.index] - offset) : 0
  const estimatedStop =
    p.source === 'hybrid' ? current : projected ? platformAt(rail, offset, waypoint, next) : undefined
  const stop = estimatedStop ?? current
  const visit = stop ?? (uncertain ? p.last : next) ?? p.last
  return {
    station: visit.station,
    visit,
    stop,
    distance: uncertain ? undefined : stop ? 0 : ahead,
    estimatedStop,
  }
}
export type RideDisplay = ReturnType<typeof rideDisplay>
