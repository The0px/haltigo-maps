import type { Coord } from './types'
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
export const mix = (a: Coord, b: Coord, t: number): Coord => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
]
const rad = Math.PI / 180
function eastWest(a: Coord, b: Coord) {
  return (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * rad)
}
export const distance = (a: Coord, b: Coord) => Math.hypot(eastWest(a, b), b[1] - a[1]) * 111195
export const bearing = (a: Coord, b: Coord) => Math.atan2(eastWest(a, b), b[1] - a[1]) / rad
/** Signed, shortest rotation between two compass bearings, in degrees. */
export const turnAngle = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180
export function move(p: Coord, angle: number, meters: number): Coord {
  return [
    p[0] + (Math.sin(angle * rad) * meters) / (111195 * Math.cos(p[1] * rad)),
    p[1] + (Math.cos(angle * rad) * meters) / 111195,
  ]
}

export const transitBounds = { west: 2.45, south: 49.45, east: 6.45, north: 51.55 } as const
export const inBelgium = (p: unknown): p is Coord =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every(Number.isFinite) &&
  p[0] >= transitBounds.west &&
  p[0] <= transitBounds.east &&
  p[1] >= transitBounds.south &&
  p[1] <= transitBounds.north
export function track(coords: Coord[]) {
  const lengths = [0]
  for (let i = 1; i < coords.length; i++)
    lengths.push(lengths[i - 1] + distance(coords[i - 1], coords[i]))
  const total = lengths.at(-1)!
  function lowerBound(offset: number) {
    let lo = 0,
      hi = lengths.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (lengths[mid] < offset) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  function at(offset: number): Coord {
    if (offset <= 0 || !total) return coords[0]
    if (offset >= total) return coords.at(-1)!
    const hi = lowerBound(offset),
      lo = hi - 1
    return mix(coords[lo], coords[hi], (offset - lengths[lo]) / (lengths[hi] - lengths[lo]))
  }
  function project(p: Coord, from = 0, to = total) {
    let best = { offset: from, distance: Infinity, point: at(from), index: 0 }
    for (let i = Math.max(1, lowerBound(from)); i < coords.length && lengths[i - 1] <= to; i++) {
      const a = coords[i - 1],
        b = coords[i],
        x = eastWest(a, b),
        y = b[1] - a[1]
      if (!x && !y) continue
      const t = clamp((eastWest(a, p) * x + (p[1] - a[1]) * y) / (x * x + y * y), 0, 1)
      const offset = clamp(lengths[i - 1] + (lengths[i] - lengths[i - 1]) * t, from, to)
      const point =
          offset === lengths[i]
            ? b
            : offset === lengths[i - 1]
              ? a
              : mix(a, b, (offset - lengths[i - 1]) / (lengths[i] - lengths[i - 1])),
        d = distance(p, point)
      if (d < best.distance) best = { offset, point, distance: d, index: i }
    }
    return best
  }
  function slice(from: number, to: number) {
    let start = lowerBound(from)
    while (start < lengths.length && lengths[start] === from) start++
    return [at(from), ...coords.slice(start, lowerBound(to)), at(to)]
  }
  return {
    at,
    lowerBound,
    project,
    slice,
    total,
    lengths,
    coords,
    bearingAt: (d: number, r = 12) => bearing(at(d - r), at(d + r)),
  }
}
export type Track = ReturnType<typeof track>
/** A verified target can break a near-tie between two legs at a crossing.
 * The observation itself and its timestamp always stay untouched. */
export function projectVehicle(path: Track, offsets: number[], point: Coord, end?: number) {
  const hit = path.project(point)
  if (end == null || !(end > 0 && end < offsets.length) || hit.distance > 55) return hit
  const a = offsets[end - 1],
    b = offsets[end]
  if (!(a < b) || (hit.offset >= a - 25 && hit.offset <= b + 25)) return hit
  const other = path.project(point, a, b)
  return other.distance <= 55 && other.distance <= hit.distance + 10 ? other : hit
}
export const normalize = (s: string) =>
  s
    .toLocaleLowerCase('fr-BE')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
