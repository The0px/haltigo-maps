import { point, type Frame } from '../../shared/space'
export * from '../../shared/space'
export type Clearance = (x: number, z: number) => boolean
export function blocksPath(clearance: Clearance | undefined, f: Frame, x: number, along: number) {
  if (!clearance) return false
  const [u, , v] = point(f, x, 0, along)
  return clearance(u, v)
}
