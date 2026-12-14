import { distance } from '../../shared/geo'
import type { TransitRequests } from '../../shared/transit'
import type { Coord } from '../../shared/types'

export type Area = { center: Coord; radius: number; zoom: number }
type AreaQuery = TransitRequests['area'][0]
const steps = [1200, 1800, 2700, 4100, 6300, 9600, 15000]

// Query a buffer outside the screen. A small pinch, wheel tick or drag
// normally stays inside the same area, even on a tilted map.
export function coverageFor(next: Area, previous?: Area): Area {
  const size = Math.max(500, next.radius)
  if (previous) {
    const shift = distance(previous.center, next.center)
    if (
      shift < Math.min(800, Math.max(175, previous.radius * 0.19)) &&
      (shift + size <= previous.radius || (size >= 15000 && previous.radius === 15000)) &&
      previous.radius <= Math.max(1800, size * 3.2)
    )
      return previous
  }
  const radius = steps.find((s) => s >= size * 1.24) ?? 15000
  return { ...next, radius }
}

// Keep drawing a valid snapshot until the replacement arrives. Never
// substitute today's vehicles for tomorrow's, or mix operators or lines.
export function relatedAreas(a?: AreaQuery, b?: AreaQuery) {
  return (
    !!a &&
    !!b &&
    a.operator === b.operator &&
    a.mode === b.mode &&
    a.line === b.line &&
    a.at === b.at &&
    a.tracks === b.tracks &&
    distance(a.center, b.center) <= Math.min(a.radius, b.radius)
  )
}
