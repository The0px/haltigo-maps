import type { Coord } from '../../shared/types'
import { platformsAt } from '../../shared/platforms'
import { place, point, type Frame } from '../city/space'
import { Batch } from '../city/batch'
import { steel } from './rails'

// Do not draw the boarding platform a second time. Parallel islands may
// also overlap in plan at a multi-level station. Keep only one per strip.
export function nearbyPlatforms(eye: Coord, heading: number) {
  const found = platformsAt(eye, heading, 8).sort((a, b) => Math.abs(a.cross) - Math.abs(b.cross))
  const selected: typeof found = []
  for (const p of found) {
    const gap = Math.abs(p.cross) - p.width / 2
    if (gap < (p.cross < 0 ? 5 : 8) || gap > 72) continue
    const half = Math.min(140, p.length / 2)
    if (gap - Math.abs(Math.sin((p.yaw * Math.PI) / 180)) * half < 4) continue
    if (selected.some((q) => Math.abs(p.cross - q.cross) < (p.width + q.width) / 2 + 2)) continue
    selected.push(p)
  }
  return selected
}

// The island axes and dimensions come from the independent platform
// survey. Roof construction and lights are deliberately illustrative.
export function stationYard(g: Batch, frame: Frame, eye: Coord, heading: number, height: number) {
  const islands = nearbyPlatforms(eye, heading)
  if (!islands.length) return
  const left = Math.min(-4, ...islands.map((v) => v.cross - v.width / 2 - 4))
  const right = Math.max(6, ...islands.map((v) => v.cross + v.width / 2 + 4))
  const ends = (n: number) => {
    const [x, , z] = point(frame, 0, 0, n)
    return place(x, z, heading)
  }
  g.strip(ends(-135), ends(135), left, -0.397, right, -0.397, '#978f81', 1, 1, 'ballast')
  for (const p of islands) {
    const a = Math.max(-142, p.along - p.length / 2)
    const b = Math.min(142, p.along + p.length / 2)
    const f = place(frame.x, frame.z, p.direction)
    const mid = (a + b) / 2
    const length = b - a
    const w = Math.min(p.width, 10)
    const x = p.cross
    g.box(f, x, -0.38, mid, w, height + 0.38, length, '#afa89f', 1, true)
    for (const sign of [-1, 1]) {
      const rim = x + sign * (w / 2 - 0.15)
      g.box(f, rim, height, mid, 0.28, 0.033, length, '#f3ead5', 1, true)
      g.box(f, rim - sign * 0.49, height + 0.002, mid, 0.22, 0.032, length, '#dac07d', 1, true)
    }
    const roof = Math.max(1.7, w - 0.56)
    const level = height + 3.46
    g.box(f, x, level, mid, roof, 0.14, length, '#bfc9cf', 1, true)
    for (const sign of [-1, 1]) {
      const rim = x + sign * (roof / 2 - 0.02)
      g.box(f, rim, level - 0.11, mid, 0.099, 0.24, length - 0.04, '#486283', 1, true)
      g.box(f, rim - sign * 0.24, level - 0.09, mid, 0.094, 0.076, length - 0.11, '#fff0c8', 1.45, true)
    }
    for (let d = Math.ceil(a / 13) * 13; d < b; d += 13) {
      g.box(f, x, height, d, 0.28, 3.46, 0.32, steel, 1, true)
      g.box(f, x, level - 0.18, d, 0.85 * roof, 0.175, 0.3, '#718290', 1, true)
      if (d % 39 === 0) g.box(f, x, height + 1.79, d, 1.92, 0.49, 0.45, '#264970', 1, true)
    }
  }
}
