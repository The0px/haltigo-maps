import type { Coord } from '../../shared/types'
import type { Mode } from '../../shared/transit'
import { clamp } from '../../shared/geo'
import data from '../../data/tunnels.json'

// Coordinates are rounded to 1e-5° in the OSM extract. Index only the mode
// being viewed. A road crossing over a metro line must stay in daylight.
type Feature = [Mode, ...number[]]
type Edge = { x: number; y: number; dx: number; dy: number; length: number }
const cell = 400
const cellId = (x: number, y: number) => Math.floor(x / cell) * 10000 + Math.floor(y / cell)
const maximum = { train: 34, metro: 28, tram: 15, bus: 10 }
type Covered = (coord: Coord, heading: number) => boolean
const lookups = new Map<Mode, Covered>()
export function lookupTunnels(mode: Mode, rows?: Feature[]): Covered {
  if (rows) return build(mode, rows)
  let cached = lookups.get(mode)
  if (!cached) {
    cached = build(mode, data as Feature[])
    lookups.set(mode, cached)
  }
  return cached
}
function build(mode: Mode, rows: Feature[]): Covered {
  const bins = new Map<number, Edge[]>()
  const limit = maximum[mode]
  for (const [kind, ...points] of rows) {
    if (
      kind !== mode &&
      !((mode === 'tram' || mode === 'metro') && (kind === 'tram' || kind === 'metro'))
    )
      continue
    for (let i = 2; i < points.length; i += 2) {
      const x = points[i - 2],
        y = points[i - 1],
        endX = points[i],
        endY = points[i + 1]
      const dx = (endX - x) * 0.71,
        dy = (endY - y) * 1.112
      const length = Math.hypot(dx, dy)
      if (!length) continue
      const segment = { x, y, dx: dx / length, dy: dy / length, length }
      const margin = Math.ceil(limit / 0.68)
      for (let u = Math.min(x, endX) - margin; u < Math.max(x, endX) + margin + cell; u += cell)
        for (let v = Math.min(y, endY) - margin; v < Math.max(y, endY) + margin + cell; v += cell) {
          const id = cellId(u, v)
          const local = bins.get(id)
          if (local) local.push(segment)
          else bins.set(id, [segment])
        }
    }
  }
  return ([lon, lat]: Coord, heading: number) => {
    const x = lon * 1e5,
      y = lat * 1e5
    const candidates = bins.get(cellId(x, y))
    if (!candidates) return false
    const degrees = (heading * Math.PI) / 180
    const east = Math.sin(degrees),
      north = Math.cos(degrees)
    return candidates.some((edge) => {
      const { dx, dy, length } = edge
      if (Math.abs(east * dx + north * dy) < 0.72) return false
      const px = (x - edge.x) * 0.71,
        py = (y - edge.y) * 1.112
      const run = px * dx + py * dy
      // Allow for the width of parallel tracks, but keep the entrance close
      // to the actual portal along the direction of travel.
      if (run < -6 || run > length + 6) return false
      const along = clamp(run, 0, length)
      return (px - dx * along) ** 2 + (py - dy * along) ** 2 <= limit * limit
    })
  }
}
