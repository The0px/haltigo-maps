import rows from '../data/platforms.json'
import type { Coord } from './types'
import { bearing, distance, move, turnAngle } from './geo'

// Independent OpenStreetMap survey of the long axes of Belgian train
// platforms. The names and numbered tracks still come from the operator.
type Platform = { center: Coord; heading: number; length: number; width: number }
const cells = new Map<number, Platform[]>()
const cell = ([lon, lat]: Coord) => Math.floor(lon * 100) * 10000 + Math.floor(lat * 100)
for (const [lon, lat, yaw, length, width] of rows) {
  const center: Coord = [lon / 1e6, lat / 1e6]
  const id = cell(center)
  const list = cells.get(id) ?? []
  list.push({ center, heading: yaw / 10, length, width: width / 10 })
  cells.set(id, list)
}

const rad = Math.PI / 180
const nearby = new WeakMap<Coord, Platform[]>()
function around(center: Coord) {
  const hit = nearby.get(center)
  if (hit) return hit
  const entries = []
  const index = cell(center)
  for (const col of [-10000, 0, 10000])
    for (const row of [-1, 0, 1])
      for (const p of cells.get(index + col + row) ?? [])
        if (distance(p.center, center) < p.length / 2 + 125) entries.push(p)
  nearby.set(center, entries)
  return entries
}

// Project into the rider's frame. Parallel platforms can have opposite
// survey directions and a station may have two unrelated levels.
export function platformsAt(point: Coord, course: number, maxAngle = 30) {
  return around(point).flatMap((platform) => {
    const { center, length, width } = platform
    let yaw = turnAngle(course, platform.heading)
    if (Math.abs(yaw) > 90) yaw -= 180 * Math.sign(yaw)
    if (Math.abs(yaw) > maxAngle) return []
    const direction = course + yaw
    const theta = turnAngle(direction, bearing(point, center)) * rad
    const metres = distance(point, center)
    const cross = metres * Math.sin(theta)
    const along = metres * Math.cos(theta)
    if (Math.abs(cross) > 110 || Math.abs(along) > length / 2 + 16) return []
    return [{ center, direction, yaw, width, length, cross, along }]
  })
}

export function boardingAxis(station: Coord, course: number) {
  let best = Infinity
  let axis: { coord: Coord; heading: number; length: number } | undefined
  for (const p of platformsAt(station, course)) {
    if (Math.abs(p.along) > p.length / 2 - 14) continue
    // Put the running line beside the platform. This is a visual centre
    // line, not a reconstruction of a specific signal or track number.
    // Without a surveyed rail, pick the nearer edge in a fixed geographic
    // frame. Reversing the service must not switch sides of an island.
    const side = Math.abs(p.cross) >= 0.3 ? Math.sign(p.cross) : turnAngle(0, p.direction) >= 0 ? 1 : -1
    const delta = p.cross - side * (p.width / 2 + 1.86)
    const score = Math.abs(delta) + Math.abs(p.yaw) * 1.3
    if (Math.abs(delta) > 42 || score >= best) continue
    best = score
    axis = { coord: move(station, p.direction + 90, delta), heading: p.direction, length: p.length }
  }
  return axis
}
