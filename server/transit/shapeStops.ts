import { distance, track, type Track } from '../../shared/geo'
import type { Gap, RouteShape } from '../../shared/routeShape'
import type { Coord } from '../../shared/types'

interface Anchor {
  index: number
  offset: number
  cost: number
  previous?: Anchor
}

// A stop sign on a loop may be slightly closer to the return lane. If the
// nearest-point pass cannot place all the stops, minimize the sum of squared
// distances to the published shape subject to the order of the platforms.
function recoverLoop(line: Track, stops: Coord[], first: boolean, last: boolean) {
  const { coords, lengths, total } = line
  let prior: Anchor[] = []
  let missing = 0
  for (let i = 0; i < stops.length; i++) {
    const stop = stops[i]
    const next: Anchor[] = []
    const gap = prior.length && distance(stop, stops[prior[0].index]) > 25 ? 1 : 0
    let j = 0
    function add(offset: number, metres: number) {
      if (metres > 60) return
      // Candidate offsets are visited in order. A later one is useful
      // only if it improves the best cost for this prefix of the trip.
      while (j < prior.length && prior[j].offset + gap <= offset) j++
      if (prior.length && !j) return
      const previous = prior[j - 1]
      const cost = (previous?.cost ?? 0) + metres * metres
      if (!next.length || cost < next[next.length - 1].cost)
        next.push({ index: i, offset, cost, previous })
    }
    if (i === 0 && first) add(0, 0)
    else if (i === stops.length - 1 && last) add(total, 0)
    else
      for (let k = 1; k < coords.length; k++) {
        const a = coords[k - 1],
          b = coords[k]
        // In Belgium a margin of .001° covers the full 60 m search radius
        // on both axes. Skip distant edges before an exact projection.
        if (
          stop[0] < Math.min(a[0], b[0]) - 0.001 ||
          stop[0] > Math.max(a[0], b[0]) + 0.001 ||
          stop[1] < Math.min(a[1], b[1]) - 0.001 ||
          stop[1] > Math.max(a[1], b[1]) + 0.001
        )
          continue
        const hit = line.project(stop, lengths[k - 1], lengths[k])
        add(hit.offset, hit.distance)
      }
    if (next.length) prior = next
    else missing++
  }
  // An isolated mismatch is not a reason to discard the whole line.
  // An unrelated or truncated shape still needs the schematic fallback.
  if (missing > stops.length / 3) return
  const offsets = new Array<number | undefined>(stops.length)
  for (let a = prior.at(-1); a; a = a.previous) offsets[a.index] = a.offset
  return offsets
}

function stopOffsets(line: Track, stops: Coord[]) {
  if (!stops.length || !line.total) return
  const first = distance(stops[0], line.coords[0]) < 50
  const last = distance(stops.at(-1)!, line.coords.at(-1)!) < 60
  const offsets: number[] = []
  for (let i = 0; i < stops.length; i++) {
    const from = offsets[i - 1] ?? 0
    const hit = line.project(stops[i], from)
    const offset = i === 0 && first ? 0 : i === stops.length - 1 && last ? line.total : hit.offset
    if (hit.distance > 300 || (i > 0 && offset === from && distance(stops[i], stops[i - 1]) > 120))
      return recoverLoop(line, stops, first, last)
    offsets.push(offset)
  }
  return offsets
}

// Vertices and gaps share the same indices after insertion of the stop
// anchors. Only the sections bordering an unplaced stop are schematic.
export function placeStops(
  path: Coord[],
  stops: Coord[],
): (RouteShape & { offsets: number[] }) | undefined {
  if (path.length < 2) return
  const line = track(path)
  const metres = stopOffsets(line, stops)
  if (!metres) return
  const offsets: number[] = []
  const near: Coord[] = []
  const gaps: Gap[] = []
  let start = 0,
    gap: number | undefined
  for (let i = 0; i < metres.length; i++) {
    const from = metres[i - 1]
    const to = metres[i]
    if (from != null && to != null) {
      if (gap != null) {
        gaps.push([gap, near.length - 1])
        gap = undefined
      }
      while (start < path.length && line.lengths[start] < to) {
        if (line.lengths[start] > from && distance(near.at(-1)!, path[start]) > 3) near.push(path[start])
        start++
      }
    } else if (i > 0) gap ??= near.length - 1
    offsets.push(near.length)
    near.push(to == null ? stops[i] : line.at(to))
  }
  if (gap != null) gaps.push([gap, near.length - 1])
  if (gaps.length === 1 && gaps[0][0] === 0 && gaps[0][1] === near.length - 1) return
  return { path: near, offsets, schematic: gaps.length > 0, ...(gaps.length ? { gaps } : {}) }
}
