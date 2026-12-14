import type { Coord } from '../../shared/types'

// MapKit's automatic framing can zoom out to the whole country in a short
// WebView. Reserve room for pin heads and controls in the actual viewport.
export function placeBounds(points: Coord[], width: number, height: number) {
  if (!points.length || width < 1 || height < 1) return
  const lons = points.map((p) => p[0]),
    lats = points.map((p) => p[1])
  const west = Math.min(...lons),
    east = Math.max(...lons),
    south = Math.min(...lats),
    north = Math.max(...lats)
  const dx = Math.max(0.0022, ((east - west) * width) / Math.max(width - 76, width * 0.48))
  const dy = Math.max(0.0014, ((north - south) * height) / Math.max(height - 98, height * 0.34))
  return { lat: (north + south) / 2 + dy * 0.035, lon: (west + east) / 2, dx, dy }
}

type Point = { x: number; y: number }
// Keep the geographic tip fixed. Spread only the numbered circles when stops
// share a platform or are a few metres from the chosen place.
export function pinLayout(points: Point[], left: number, width: number) {
  const placed: Point[] = []
  return points.map(({ x, y }) => {
    const sign = x - left < width / 2 ? 1 : -1
    let best = { dx: 0, dy: 0 },
      minimum = Infinity
    for (const dy of [0, -32])
      for (const step of [0, 1, -1, 2, -2]) {
        const dx = step * sign * 32
        const cost =
          Math.hypot(dx, dy) +
          (x + dx - left < 16 || x + dx - left > width - 16 ? 1000 : 0) +
          placed.filter((p) => Math.hypot(p.x - x - dx, p.y - y - dy) < 31).length * 1000
        if (cost < minimum) {
          minimum = cost
          best = { dx, dy }
        }
      }
    placed.push({ x: x + best.dx, y: y + best.dy })
    return best
  })
}
