import type { Frame } from '../city/space'
import type { Batch } from '../city/batch'
export const steel = '#475565'
export function rails(
  g: Batch,
  a: Frame,
  b: Frame,
  tunnel: boolean,
  street: boolean,
  l: number,
  r: number,
  gauge = 1,
  wire = true,
) {
  const dark = tunnel ? '#857e7c' : '#b0a698'
  if (street) g.strip(a, b, -1.7, -0.053, 1.7, -0.053, '#d7a185', l, r, 'pavers')
  else g.strip(a, b, -1.65, -0.153, 1.65, -0.153, dark, l, r, 'ballast')
  for (const x of [-gauge / 2, gauge / 2]) {
    g.strip(a, b, x - 0.16, -0.142, x + 0.16, -0.142, '#473c33', l, r)
    g.strip(a, b, x - 0.084, -0.014, x + 0.085, -0.014, '#6a5046', l, r)
    g.beam(a, b, x, -0.06, 0.073, 0.1, '#86675b', l, r)
    g.strip(a, b, x - 0.05, 0.093, x + 0.05, 0.093, '#f3f6fa', l * 1.14, r * 1.14)
    for (const edge of [x - 0.05, x + 0.05]) g.strip(a, b, edge, 0.027, edge, 0.093, '#b7b3af', l, r)
  }
  if (!wire) return
  g.beam(a, b, 0, 4.92, 0.025, 0.026, '#473f3d', l, r)
  if (!tunnel) g.strip(a, b, -0.011, 5.75, 0.011, 5.785, steel)
}
