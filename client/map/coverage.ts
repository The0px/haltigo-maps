import type { FilterSpecification } from 'maplibre-gl'
import surveyed from '../../data/rails.json'
import type { Coord } from '../../shared/types'
import { coordinates, location } from '../city/space'
import { clamp } from '../../shared/geo'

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
      const t = clamp((u * dx + v * dz) / (dx * dx + dz * dz || 1), 0, 1)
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

// Match the central 40 m cells in extract_scenery.py. The two directions
// sometimes take different streets (notably the northern end of M3).
const min = -23 * 40,
  max = 24 * 40
const centre = [
  [min, min],
  [max, min],
  [max, max],
  [min, max],
  [min, min],
].map(([x, z]) => coordinates({ x, z }))
const lines = surveyed.map((r) => centreline(r.coords as Coord[]))
const radius = 150
// Allow for rounded metre coordinates, tile quantisation and the difference
// between the local projection and the vector worker's distance calculation.
const margin = 6

export function outsideCity(): FilterSpecification {
  return [
    'all',
    ['>', ['distance', { type: 'Polygon', coordinates: [centre] }], margin],
    ['>', ['distance', { type: 'MultiLineString', coordinates: lines }], radius + margin],
  ]
}

const segments = lines.flatMap((line) => {
  const local = line.map(location)
  return local.slice(1).map(([x1, z1], i) => {
    const [x, z] = local[i],
      dx = x1 - x,
      dz = z1 - z
    return {
      x,
      z,
      dx,
      dz,
      length2: dx * dx + dz * dz || 1,
      left: Math.min(x, x1) - radius,
      right: Math.max(x, x1) + radius,
      top: Math.min(z, z1) - radius,
      bottom: Math.max(z, z1) + radius,
    }
  })
})

// An imported outline can extend past the railway corridor. Only draw it
// over vector tiles if the same mask excludes its extrusion there.
export function ownsBuilding(path: number[]) {
  for (let i = 0; i < path.length; i += 2) {
    const x = path[i],
      z = path[i + 1]
    if (x >= min && x <= max && z >= min && z <= max) return true
    for (const s of segments) {
      if (x < s.left || x > s.right || z < s.top || z > s.bottom) continue
      const u = x - s.x,
        v = z - s.z
      const t = clamp((u * s.dx + v * s.dz) / s.length2, 0, 1)
      if ((u - t * s.dx) ** 2 + (v - t * s.dz) ** 2 <= radius ** 2) return true
    }
  }
  return false
}
