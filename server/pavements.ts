import { bearing, clamp, distance, mix, move, turnAngle } from '../shared/geo'
import type { Coord } from '../shared/types'

// Positive values measure the offset from a road centre to a walking line,
// in decimetres and in the direction of the way. A negative value marks an
// excluded side, e.g. a sidewalk which already has its own routed geometry.
export type Sides = [left: number, right: number]
export type Stretch = {
  from: Coord
  to: Coord
  heading: number
  length: number
  sides?: Sides
  street?: string
}

// A kerb often stops a few metres either side of a driveway. Interpolate
// short breaks only between two consistent surveys on the same street.
// Explicit exclusions, footways, steps and crossings never have 'street'.
function continuous(edges: Stretch[]) {
  const result = edges.slice()
  for (let i = 0; i < edges.length; i++) {
    const first = edges[i],
      from = first.sides
    if (!from || !first.street) continue
    let j = i + 1,
      gap = 0
    while (
      j < edges.length &&
      gap <= 22 &&
      edges[j].street === first.street &&
      Math.abs(turnAngle(first.heading, edges[j].heading)) < 22
    ) {
      const current = edges[j++]
      if (current.sides) {
        const to = current.sides
        const span = (k: 0 | 1) =>
          from[k] > 0 && to[k] > 0 && Math.abs(from[k] - to[k]) <= 12 ? (from[k] + to[k]) / 2 : 0
        const sides: Sides = [span(0), span(1)]
        if (sides[0] || sides[1]) for (let k = i + 1; k < j - 1; k++) result[k] = { ...edges[k], sides }
        break
      }
      gap += current.length
    }
  }
  return result
}

function lateral(h: Stretch, at: Coord, anchor: Coord) {
  const angle = (turnAngle(h.heading, bearing(at, anchor)) * Math.PI) / 180
  return clamp(Math.sin(angle) * distance(at, anchor), -8, 8)
}

// Keep the same physical side through changes of OSM way direction. Use
// the two ends of the run (including a connecting path or crossing) as
// anchors. Never swap sides half-way to save a few metres.
function offsets(edges: Stretch[], origin: Coord, target: Coord) {
  const result = Array<number>(edges.length).fill(0)
  for (let start = 0; start < edges.length;) {
    const first = edges[start]
    if (!first.sides) {
      start++
      continue
    }
    let [left, right] = first.sides.map((d) => d > 0)
    let end = start,
      length = first.length
    while (end + 1 < edges.length) {
      const current = edges[end],
        next = edges[end + 1]
      if (!next.sides || Math.abs(turnAngle(current.heading, next.heading)) > 49) break
      const l = left && next.sides[0] > 0,
        r = right && next.sides[1] > 0
      if (!l && !r) break
      left = l
      right = r
      length += next.length
      end++
    }
    const last = edges[end]
    const before = edges[start - 1]?.from ?? origin,
      after = edges[end + 1]?.to ?? target
    const hint = lateral(first, first.from, before) + lateral(last, last.to, after)
    // Ties have a geographic tie-break so a return walk retraces the path.
    const chooseRight =
      right &&
      (!left ||
        (Math.abs(hint) > 0.5
          ? hint > 0
          : first.from[0] < last.to[0] || (first.from[0] === last.to[0] && first.from[1] < last.to[1])))
    if ((left || right) && (length >= 11 || (start === 0 && end === edges.length - 1))) {
      for (let j = start; j <= end; j++) {
        const pair = edges[j].sides!
        result[j] = (chooseRight ? pair[1] : -pair[0]) / 10
      }
    }
    start = end + 1
  }
  return result
}

// The access graph still owns every turn, crossing, stair and entrance.
// At an uncertain junction retain its real node. Taper only the road part,
// so an offset cannot cut the corner across a block or move an actual path.
export function pavementRoute(edges: Stretch[], origin: Coord, target: Coord) {
  const shift = offsets(continuous(edges), origin, target)
  const parts: Coord[][] = []
  let point = edges[0]?.from
  for (const [i, h] of edges.entries()) {
    const d = shift[i]
    if (!d) {
      parts.push([h.from, h.to])
      point = h.to
      continue
    }
    const prev = shift[i - 1],
      next = shift[i + 1]
    const project = (t: number) => move(mix(h.from, h.to, t), h.heading + 90, d)
    const inset = Math.min(0.33, Math.max(5, Math.abs(d) * 1.6) / h.length)
    const section: Coord[] = [i === 0 ? project(0) : point]
    if (i > 0 && !prev && h.length > 8) section.push(project(inset))
    let join = h.to
    if (i === edges.length - 1) join = project(1)
    else if (d * next > 0 && Math.abs(turnAngle(h.heading, edges[i + 1].heading)) <= 49) {
      const half = turnAngle(h.heading, edges[i + 1].heading) * 0.5
      const mid = (d + next) / 2 / Math.cos((half * Math.PI) / 180)
      join = move(h.to, h.heading + 90 + half, mid)
    } else if (h.length > 8) section.push(project(1 - inset))
    section.push(join)
    parts.push(section)
    point = join
  }
  return { parts, shift }
}
