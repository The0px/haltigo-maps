import { bearing, distance, move, type Track } from './geo'

// At a dead end the train changes direction. Neither half of its body
// should sample the return journey nor should the camera look backwards
// while braking. Extend each approach along its own tangent at the buffer.
export type TrackLeg = ReturnType<typeof leg>
function leg(path: Track, from: number, to: number) {
  function at(s: number) {
    if (s < from) {
      const first = path.at(from)
      return move(first, bearing(first, path.at(Math.min(to, from + 6))), s - from)
    }
    if (s > to) {
      const last = path.at(to)
      return move(last, bearing(path.at(Math.max(from, to - 6)), last), s - to)
    }
    return path.at(s)
  }
  return { from, to, at, heading: (s: number, r = 5) => bearing(at(s - r), at(s + r)) }
}
const cache = new WeakMap<Track, TrackLeg[]>()
export function trackLegs(path: Track) {
  let parts = cache.get(path)
  if (!parts) {
    parts = []
    let from = 0
    for (let i = 1; i < path.coords.length - 1; i++) {
      const m = path.lengths[i]
      const extent = Math.min(15, m - from, path.total - m)
      if (extent < 6) continue
      // Only a retraced spur returns to nearly the same point on the
      // other side of a vertex. Genuine curves and loops stay continuous.
      const a = path.coords[i - 1],
        b = path.coords[i],
        c = path.coords[i + 1]
      if ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) >= 0) continue
      if (distance(path.at(m - extent), path.at(m + extent)) > extent * 0.42) continue
      parts.push(leg(path, from, m))
      from = m
    }
    parts.push(leg(path, from, path.total))
    cache.set(path, parts)
  }
  return parts
}
export function legAt(path: Track, s: number, departing = false) {
  const parts = trackLegs(path)
  if (parts.length === 1) return parts[0]
  // Movement traces are rounded to decimetres and microdegrees.
  const tolerance = departing ? -0.2 : 0.2
  for (const part of parts) if (s <= part.to + tolerance) return part
  return parts[parts.length - 1]
}
