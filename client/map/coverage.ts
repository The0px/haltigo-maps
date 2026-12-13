import type { FilterSpecification } from 'maplibre-gl'
import surveyed from '../../data/rails.json'
import type { Coord } from '../../shared/types'
import { location, origin } from '../city/space'

// Retain bends to within 22 m, but don't ask a vector tile worker to
// compare every building polygon with every GPS vertex in both directions.
export function centreline(points: Coord[]) {
  const local = points.map(location)
  const out: Coord[] = [points[0]]
  function simplify(a: number, b: number) {
    const [x, z] = local[a],
      dx = local[b][0] - x,
      dz = local[b][1] - z
    let worst = 22 * 22,
      index = 0
    for (let i = a + 1; i < b; i++) {
      const u = local[i][0] - x,
        v = local[i][1] - z
      const t = Math.max(0, Math.min(1, (u * dx + v * dz) / (dx * dx + dz * dz || 1)))
      const error = (u - t * dx) ** 2 + (v - t * dz) ** 2
      if (error > worst) {
        worst = error
        index = i
      }
    }
    if (index) {
      simplify(a, index)
      simplify(index, b)
    } else out.push(points[b])
  }
  simplify(0, points.length - 1)
  return out
}

let filter: FilterSpecification | undefined
export function outsideCity() {
  if (!filter) {
    const unique = new Map(surveyed.map((r) => [r.line, r.coords as Coord[]]))
    const coordinates = [...unique.values()].map(centreline)
    filter = [
      'all',
      ['>', ['distance', { type: 'Point', coordinates: origin }], 885],
      ['>', ['distance', { type: 'MultiLineString', coordinates }], 106],
    ]
  }
  return filter
}
