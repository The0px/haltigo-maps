import type { Batch } from '../city/batch'
import { point, type Vec } from '../city/space'
import type { Stock } from '../../shared/fleet'
import { alloy, disc, front, graphite, sides, trim, tube } from './fittings'
import type { CabLayout } from './interior'

const panel = '#354454'
const ink = '#121a25'
const polymer = '#232b34'

function steeringWheel(g: Batch, l: CabLayout, accent: string) {
  // The wheel tilts away from the driver. Its rim clears the passenger
  // information screen even when the windscreen is narrow in portrait.
  const radius = Math.min(0.235, l.w * 0.506)
  const depth = l.distance * 0.52
  const screenBottom = (l.centerY - l.screenH / 2 - 0.012) / (l.distance - 0.035)
  const y = screenBottom * (depth + radius * 0.79) - radius * 0.607 - 0.023
  const p = (u: number, v: number, z = 0): Vec =>
    point(front, radius * u, y + radius * v * 0.607 + z * 0.79, depth + radius * v * 0.79 - z * 0.607)
  const rim = (angle: number, z = 0) => p(Math.sin(angle), Math.cos(angle), z)
  g.rod(p(0, 0), point(front, 0, l.bottom - 0.25, l.distance - 0.07), 0.054, graphite, 12)
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24,
      b = a + Math.PI / 24
    g.rod(rim(a), rim(b), 0.019, i % 12 === 0 ? '#39404b' : ink, 10)
    if (i % 2 === 0) g.rod(rim(a, 0.018), rim(b, 0.018), 0.0014, alloy, 4)
  }
  for (const s of sides) {
    const a = p(s * 0.91, 0.15),
      b = p(s * 0.26, 0)
    g.rod(a, b, 0.025, polymer, 8)
    g.rod(p(s * 0.88, 0.245, 0.01), p(s * 0.24, 0.15, 0.01), 0.005, alloy, 6)
    g.rod(p(s * 0.53, -0.86), p(s * 0.19, -0.12), 0.018, graphite, 6)
    for (let i = 0; i < 3; i++)
      g.rod(
        p(s * (0.48 + i * 0.09), 0.052, 0.024),
        p(s * (0.48 + i * 0.09), 0.074, 0.024),
        0.006,
        i === 0 ? accent : alloy,
      )
    g.rod(p(s * 0.21, 0.19, -0.081), p(s * 1.14, 0.36, -0.081), 0.011, graphite)
    g.rod(p(s * 0.94, 0.33, -0.081), p(s * 1.14, 0.36, -0.081), 0.018, polymer, 8)
  }
  g.rod(p(0, 0, -0.045), p(0, 0, 0.027), 0.081, polymer, 10)
  g.rod(p(0, 0, 0.026), p(0, 0, 0.035), 0.069, '#3f4954', 10)
  g.rod(p(-0.14, 0, 0.036), p(0.14, 0, 0.036), 0.008, accent)
}

function controller(g: Batch, l: CabLayout, s: number, accent: string) {
  const x = s * Math.min(l.w * 0.69, 0.386),
    d = l.distance * 0.68,
    y = l.bottom * 0.76
  g.box(front, x, y - 0.22, d, 0.143, 0.228, 0.23, polymer, 1, true)
  g.box(front, x, y + 0.009, d, 0.105, 0.018, 0.213, ink, 1, true)
  for (let i = 0; i < 7; i++)
    g.box(
      front,
      x + s * 0.042,
      y + 0.028,
      d - 0.081 + i * 0.027,
      0.013,
      0.004,
      0.006,
      i === 4 ? accent : alloy,
    )
  tube(
    g,
    [point(front, x, y, d), point(front, x, y + 0.092, d), point(front, x, y + 0.123, d + 0.02)],
    0.018,
    alloy,
  )
  g.rod(
    point(front, x - 0.075, y + 0.123, d + 0.02),
    point(front, x + 0.075, y + 0.123, d + 0.02),
    0.033,
    graphite,
    12,
  )
  g.rod(point(front, x - 0.049, y + 0.145, d), point(front, x + 0.049, y + 0.145, d), 0.007, accent)
}

export function fleetDesk(g: Batch, l: CabLayout, vehicle: Stock) {
  const { distance: d, screenW, centerY: y } = l
  const { kind, trim: accent } = vehicle
  const bus = kind === 'bus',
    train = kind === 'train'
  const w = Math.min(0.322, (0.635 - screenW / 2) * 0.82)
  const h = Math.min(l.screenH * 1.07, 0.2)
  const x = screenW / 2 + 0.065 + w / 2
  for (const s of sides) {
    g.box(front, s * 0.318, l.top - 0.028, d - 0.026, 0.622, 0.012, 0.02, accent, 1, true)
    trim(
      g,
      front,
      s * x,
      y,
      w,
      h,
      0.014,
      [
        [0, d - 0.002, graphite],
        [0.007, d - 0.012, panel],
        [0.014, d - 0.016, ink],
      ],
      ink,
    )
    if (train || s === -1) {
      // Speed scale, signal strip and pressure dials.
      const r = h * 0.355,
        u = s * (x - w * 0.19)
      disc(g, front, u, y, d - 0.021, r, '#314760', 22)
      disc(g, front, u, y, d - 0.024, r * 0.87, ink, 22)
      const tick = (a: number, size: number) =>
        point(front, u + Math.sin(a) * r * size, y + Math.cos(a) * r * size, d - 0.028)
      for (let j = -9; j <= 9; j++)
        g.rod(
          tick(j * 0.241, j % 3 ? 0.78 : 0.66),
          tick(j * 0.241, 0.92),
          0.0019,
          j > 6 ? '#f8995a' : alloy,
          4,
        )
      g.rod(tick(0, 0), tick(-0.86, 0.8), 0.0035, '#a5eff2')
      for (let j = 0; j < 5; j++)
        g.box(
          front,
          s * (x + w * 0.21),
          y + (j - 2.25) * h * 0.16,
          d - 0.023,
          w * (0.27 - 0.03 * j),
          h * 0.063,
          0.005,
          j === 4 ? accent : '#6796b7',
          1,
          true,
        )
    } else {
      const inks = [accent, '#99cb93', '#c15949', '#dca643']
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 3; j++)
          g.box(
            front,
            s * x + (i - 1.5) * w * 0.205,
            y + (j - 1.4) * h * 0.23,
            d - 0.023,
            w * 0.158,
            h * 0.175,
            0.019,
            j === 2 ? inks[i] : panel,
            1,
            true,
          )
    }
    const rail = s * 0.658
    g.rod(
      point(front, rail, l.top + 0.04, d + 0.081),
      point(front, rail, 0.565, d + 0.081),
      bus ? 0.024 : 0.013,
      accent,
      8,
    )
  }
  if (bus) steeringWheel(g, l, accent)
  else {
    controller(g, l, -1, accent)
    if (train) controller(g, l, 1, '#ed5c4d')
    else {
      const x = Math.min(l.w * 0.668, 0.368)
      for (let i = 0; i < 4; i++)
        disc(g, front, x + i * 0.044, l.bottom - 0.027, d - 0.038, 0.017, i ? accent : '#56c18c', 12)
    }
  }
}
