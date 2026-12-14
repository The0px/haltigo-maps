import type { Batch } from './batch'
import type { Vec } from './space'

// One sun in local east, up, south coordinates. Only swept walls facing
// away from the light cast beyond the footprint. A narrow courtyard stays open.
export const sun = { dx: 0.46, dz: 0.39, ground: 0.118, colour: '#486085' }
export function projectShadow(g: Batch, a: Vec, b: Vec, height: number) {
  const shift = (p: Vec): Vec => [p[0] + sun.dx * height, sun.ground, p[2] + sun.dz * height]
  g.quad(a, b, shift(b), shift(a), sun.colour)
}
