import type { Coord } from '../../shared/types'

// Metres east, up and south from Charleroi. Both cameras share the same ground plan.
export type Vec = [x: number, y: number, z: number]
export type Frame = { x: number; z: number; y: number; sin: number; cos: number }
export type Clearance = (x: number, z: number) => boolean
export function blocksPath(clearance: Clearance | undefined, f: Frame, x: number, along: number) {
  if (!clearance) return false
  const [u, , v] = point(f, x, 0, along)
  return clearance(u, v)
}
export const origin: Coord = [4.445, 50.412]
export const scale: Coord = [Math.round(111195 * Math.cos((origin[1] * Math.PI) / 180)), -111195]
export function location([lon, lat]: Coord) {
  return [(lon - origin[0]) * scale[0], (lat - origin[1]) * scale[1]] as const
}
export function coordinates({ x, z }: Pick<Frame, 'x' | 'z'>): Coord {
  return [origin[0] + x / scale[0], origin[1] + z / scale[1]]
}
export function place(x: number, z: number, degrees = 0, y = 0): Frame {
  const a = (degrees * Math.PI) / 180
  return { x, y, z, sin: Math.sin(a), cos: Math.cos(a) }
}
export function point(f: Frame, x: number, y: number, along = 0): Vec {
  return [f.x + f.cos * x + f.sin * along, f.y + y, f.z + f.sin * x - f.cos * along]
}
export function offset(f: Frame, x: number, y = 0, along = 0): Frame {
  const [u, v, w] = point(f, x, y, along)
  return { ...f, x: u, y: v, z: w }
}
