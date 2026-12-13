import type { Rail } from '../map/railNetwork'
import { clamp } from '../../shared/geo'
import { inSpan } from '../map/railNetwork'
import type { Coord } from '../../shared/types'

export type Vec = [x: number, y: number, z: number]
export type Frame = { x: number; z: number; y: number; sin: number; cos: number }
export const origin: Coord = [4.445, 50.412]
export const scale: Coord = [Math.round(111195 * Math.cos((origin[1] * Math.PI) / 180)), -111195]
export function location([lon, lat]: Coord) {
  return [(lon - origin[0]) * scale[0], (lat - origin[1]) * scale[1]] as const
}
export function bridge(rail: Rail, s: number) {
  return inSpan(rail.bridges, s)
}
const slope = (x: number) => {
  const u = clamp(x, 0, 1)
  return u * u * (3 - 2 * u)
}
// Ease onto the deck well before a viaduct. Heights are illustrative. Tunnel
// walls, sleepers, and camera share this exact longitudinal profile.
export function elevation(rail: Rail, s: number) {
  let deck = 0
  for (const [a, b] of rail.bridges ?? []) {
    const h = clamp((b - a) * 0.022, 1, 6)
    const length = h * 24
    deck = Math.max(deck, h * slope(1 - Math.max(a - s, s - b, 0) / length))
  }
  return deck
}
export function frame(rail: Rail, distance: number): Frame {
  const offset = clamp(distance, 0, rail.path.total)
  const [x, z] = location(rail.path.at(offset))
  const angle = (rail.path.bearingAt(offset, 3) * Math.PI) / 180
  const sin = Math.sin(angle),
    cos = Math.cos(angle)
  return {
    x: x + (distance - offset) * sin,
    z: z - (distance - offset) * cos,
    y: elevation(rail, offset),
    sin,
    cos,
  }
}
// Local X goes to the driver's right and local Z follows the rails.
export function point(f: Frame, x: number, y: number, along = 0): Vec {
  return [f.x + f.cos * x + f.sin * along, f.y + y, f.z + f.sin * x - f.cos * along]
}
export function cameraView(rail: Rail, s: number) {
  const here = frame(rail, s)
  const sight = frame(rail, s + 7)
  const camera = point(here, 0, 2.38)
  const target = point(sight, 0, 1.91)
  return { camera, target }
}

// The fog is opaque after 114 m inside a tunnel. Prepare the open-air track
// gradually before the portal, without rendering the town behind the tunnel.
export function sightDistance(toExit: number | undefined) {
  const distance = toExit ?? 0
  const enclosed = distance > 150
  return {
    enclosed,
    far: enclosed ? 140 : 400,
    prepareTown: distance <= 260,
    prepareTrack: clamp(510 - distance, 155, 360),
  }
}

export type Travel = { from: number; to: number; start: number; duration: number }
export function interpolate(t: Travel, now: number) {
  if (!t.duration) return t.to
  const pct = clamp((now - t.start) / t.duration, 0, 1)
  return t.from + (t.to - t.from) * pct
}
export function advance(
  before: Travel | undefined,
  target: number,
  now: number,
  interval: number,
  preview: boolean,
): Travel {
  const from = before ? interpolate(before, now) : target
  const distance = target - from
  // Seeking and GPS discontinuities must not race through unrelated stations.
  const continuous = distance > 0 && distance < (preview ? 140 : 430)
  const duration =
    interval && continuous ? (preview ? interval : Math.min(6000, Math.max(interval, distance * 44))) : 0
  return { from, to: target, start: now, duration }
}
