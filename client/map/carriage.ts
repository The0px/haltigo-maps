import type { Vec } from '../city/space'
import { coach } from './coach'
import { seam } from './dimensions'
import { panels } from './panels'
import { stock, type Fleet, type Stock } from '../../shared/fleet'

const rubber = '#181e29',
  glass = '#1a2c3f',
  steel = '#9aa8b7',
  bright = '#f3f8ff',
  shadow = '#414956'
const sides = [-1, 1]
export type Section = 'front' | 'rear' | 'coach' | 'collector'

// A single combined vertex-coloured mesh per repeated section. The curved
// front, window belt, door reveals, wheel rims and roof are physical surfaces.
export function carriage(name: Fleet, part: Section, low = false) {
  const v: Stock = stock[name]
  const { p, panel, b, flank, box } = coach()
  const train = v.kind === 'train',
    street = v.kind === 'tram',
    bus = v.kind === 'bus',
    metro = v.kind === 'metro'
  const lead = part === 'front' || part === 'rear'
  const h = v.height,
    w = v.width * 0.5
  const a = -v.unit / 2 + seam(v),
    end = v.unit / 2 - (lead ? 0 : seam(v)),
    z0 = bus ? 0.33 : train ? 0.86 : 0.47
  const shoulder = end - (lead ? v.taper : 0),
    knee = train ? 1.54 : bus ? 1.11 : 0.99,
    top = h - 0.33
  const windowBase = v.double ? 1.14 : knee + 0.08
  const windowTop = train && !v.double ? 3.29 : top - 0.22
  const frontSink = train ? 0.93 : bus ? 0.16 : street ? 0.56 : 0.4
  const bevel = h - 0.12
  const ridge = w - 0.076
  const nose = (angle: number, z: number): Vec => {
    const slope = Math.max(0, (z - knee - 0.14) / (h - knee - 0.14))
    const depth = v.taper - (z === h || z === z0 ? 0.065 : 0) - frontSink * slope
    const radius = z === h ? ridge : w
    return p(radius * Math.cos(angle), shoulder + Math.sin(angle) * depth, z)
  }
  // Body edges join the nose and the end caps at the same vertices.
  panel(p(-ridge, a, h), p(ridge, a, h), p(ridge, shoulder, h), p(-ridge, shoulder, h), v.body)
  panel(p(-w, a, z0), p(w, a, z0), p(w, shoulder, z0), p(-w, shoulder, z0), v.skirt, true)
  for (const s of sides) {
    panel(
      p(s * w, a, bevel),
      p(s * w, shoulder, bevel),
      p(s * ridge, shoulder, h),
      p(s * ridge, a, h),
      v.body,
      s < 0,
      0.92,
      1.08,
    )
    if (s > 0 && lead) continue
    const y = s < 0 ? a : shoulder
    const end = panels()
    end.paint(-w, w, z0, bevel, v.body)
    if (bus) {
      end.paint(-w, w, z0, z0 + 0.27, v.skirt)
      end.paint(-w + 0.14, w - 0.14, 1.33, 2.42, glass, 0.6, 1.4)
      for (const side of sides)
        end.paint(side * (w - 0.19) - 0.08, side * (w - 0.19) + 0.08, 0.72, 1.21, '#b52f24')
      if (!low)
        for (let i = 0; i < 4; i++) end.paint(-0.925, 0.925, 0.68 + i * 0.124, 0.73 + i * 0.124, shadow)
    }
    end.draw((l, r, b, t, c, lo, hi) =>
      panel(p(l, y, b), p(r, y, b), p(r, y, t), p(l, y, t), c, s > 0, lo, hi),
    )
    panel(p(-w, y, bevel), p(w, y, bevel), p(ridge, y, h), p(-ridge, y, h), v.body, s > 0)
  }
  box(0, (a + shoulder) / 2, 0.28, w * 1.67, shoulder - a - 0.04, 0.37, rubber)

  const wheel = (s: number, pos: number) => {
    const r = bus ? 0.545 : train ? 0.51 : 0.41
    const n = bus ? 14 : 10
    if (low) return flank(s, w - 0.07, pos - r * 0.85, pos + r * 0.85, 0.02, r * 1.66, rubber)
    const rim = (angle: number, depth: number, radius: number) =>
      p(s * depth, pos + Math.cos(angle) * radius, r + 0.01 + Math.sin(angle) * radius)
    const depth = w + (bus ? 0.039 : -0.08)
    for (let j = 0; j < n; j++) {
      const l = (2 * Math.PI * j) / n,
        d = (2 * Math.PI * (j + 1)) / n
      panel(
        rim(l, depth - 0.32, r),
        rim(d, depth - 0.32, r),
        rim(d, depth, r),
        rim(l, depth, r),
        rubber,
        s < 0,
      )
      panel(
        rim(l, depth, r),
        rim(d, depth, r),
        rim(d, depth, r * 0.56),
        rim(l, depth, r * 0.56),
        rubber,
        s < 0,
      )
      const mid = rim(l, depth + 0.025, 0)
      const left = rim(l, depth, r * 0.56),
        right = rim(d, depth, r * 0.56)
      b.quad(mid, s > 0 ? left : right, s > 0 ? right : left, null, steel, 0.85, 1.08)
    }
  }
  for (const s of sides) {
    const side = panels()
    const skin = side.paint
    skin(a, shoulder, z0, bevel, v.body, 0.88, 1.07)
    skin(a, shoulder, z0, z0 + 0.27, v.skirt)
    skin(a, shoulder, z0 + 0.27, name === 'lijnBus' ? 1.09 : z0 + (bus ? 0.54 : 0.39), v.trim)
    if (!train) skin(a, shoulder, top + 0.035, top + 0.176, v.trim)
    if (!low) {
      if (bus) skin(a + 0.22, a + 1.84, 0.9, 1.17, v.trim)
      if (lead && train) skin(shoulder - 1.64, shoulder, knee - 0.38, knee - 0.14, v.nose)
      if (!bus) skin(a, shoulder, h - 0.154, bevel, steel)
    }
    const pane = (l: number, r: number, bottom: number, upper: number) => {
      if (low) return skin(l, r, bottom, upper, glass, 0.68, 1.42)
      skin(l, r, bottom, upper, rubber)
      skin(l + 0.046, r - 0.046, bottom + 0.053, upper - 0.048, glass, 0.62, 1.49)
    }
    // Reserve door positions before filling the remaining bays with windows.
    const doorWidth = bus ? 1.32 : train ? 1.79 : 1.39
    const doors = bus
      ? s > 0
        ? [-4.67, 0.35, 4.68]
        : []
      : street
        ? [lead ? a + 1.1 : (a + shoulder) * 0.5]
        : metro
          ? [a + 2.18, (a + shoulder) * 0.5, shoulder - 2.18]
          : [a + 3.46, shoulder - 3.63]
    const bay = (from: number, to: number) => {
      const count = Math.max(1, Math.round((to - from) / (train ? 1.79 : 1.46)))
      const width = (to - from) / count
      if (width < 0.28) return
      for (let j = 0; j < count; j++) {
        const l = from + width * j + 0.043,
          r = from + width * (j + 1) - 0.043
        if (v.double) {
          pane(l, r, windowBase, 2.24)
          pane(l, r, 2.8, 3.98)
        } else pane(l, r, windowBase, windowTop)
      }
    }
    let prev = a + 0.14
    for (const door of doors) {
      const l = door - doorWidth / 2,
        r = door + doorWidth / 2
      bay(prev, l)
      const upper = v.double ? 3.41 : windowTop + 0.04
      skin(l, r, z0 + 0.09, upper, rubber)
      skin(l + 0.05, r - 0.05, z0 + 0.14, upper - 0.04, v.doors)
      skin(l + 0.13, r - 0.13, train ? 1.7 : 0.91, upper - 0.13, glass, 0.73, 1.34)
      skin(door - 0.043, door + 0.043, z0 + 0.14, upper, shadow)
      if (!low) {
        skin(l + 0.095, r - 0.095, z0 + 0.17, z0 + 0.225, v.trim)
        skin(l + 0.082, l + 0.155, 1.26, 1.37, '#e1de51')
      }
      prev = r
    }
    bay(prev, shoulder - 0.034)
    side.draw((l, r, b, t, color, lo, hi) => {
      // The glass highlight shares its two edges with the surrounding panes.
      if (low || color !== glass || r - l < 0.75 || t - b < 0.54) {
        flank(s, w, l, r, b, t, color, lo, hi)
        return
      }
      const at = (u: number, z: number) => p(s * w, l + u * (r - l), z)
      panel(at(0, b), at(0.23, b), at(0.48, t), at(0, t), color, s < 0, lo, hi)
      panel(at(0.23, b), at(0.35, b), at(0.6, t), at(0.48, t), '#405568', s < 0, 0.52, 1.11)
      panel(at(0.35, b), at(1, b), at(1, t), at(0.6, t), color, s < 0, lo, hi)
    })
    for (const d of bus
      ? [-3.32, 3.02]
      : street
        ? [lead ? shoulder - 1.11 : 0]
        : [a + 2.3, shoulder - 2.22]) {
      if (train || metro) {
        if (!low) box(s * (w - 0.315), d, 0.29, 0.45, 2.62, 0.45, rubber)
        wheel(s, d - 0.8)
        wheel(s, d + 0.8)
      } else wheel(s, d)
    }
  }
  if (lead) {
    // All colours share one profile, including the windshield and lights.
    // In particular a chord of the rounded nose can never cover a lamp.
    const inset = bus ? 0.13 : street ? 0.28 : 0.39
    const half = low
      ? [0, inset, 0.62, 0.98, 1.25]
      : [0, inset, (inset + 0.62) / 2, 0.62, 0.68, 0.945, 1.01, 1.19, 1.42, 1.533]
    const angles = [
      ...half,
      ...half
        .slice()
        .reverse()
        .map((a) => Math.PI - a),
    ]
    const lamp = part === 'rear' ? '#ff3e39' : bright
    for (let i = 1; i < angles.length; i++) {
      const l = angles[i - 1],
        r = angles[i]
      const middle = (l + r) / 2
      const u = Math.min(middle, Math.PI - middle)
      let from = z0
      const band = (to: number, color: string, light = 0.94, high = 1.04) => {
        if (to <= from) return
        panel(nose(l, from), nose(r, from), nose(r, to), nose(l, to), color, false, light, high)
        from = to
      }
      band(z0 + 0.24, v.skirt)
      if (u > 0.62 && u < 1.01) {
        band(knee - 0.27, v.nose)
        if (!low) band(knee - 0.2, shadow)
        band(knee - 0.057, low || (u > 0.68 && u < 0.945) ? lamp : shadow)
        if (!low) band(knee + 0.07, shadow)
      }
      band(knee + 0.14, v.nose)
      if (u > inset && (low || train || u < 1.533)) {
        band(knee + 0.235, rubber)
        if (!low) {
          band(top - 0.44, glass, 0.58, 1.47)
          band(top - 0.38, '#62829a')
        }
        band(top - 0.25, glass, low ? 0.6 : 1.41, 1.68)
      }
      if (u > 1.19 && !low) {
        band(top - 0.18, rubber)
        band(top - 0.106, '#ffb93d')
      }
      band(top, rubber)
      band(bevel, v.nose)
      band(h, v.nose, 1.04, 1.1)
      b.triangle(p(0, shoulder, h), nose(l, h), nose(r, h), v.nose)
      b.triangle(p(0, shoulder, z0), nose(r, z0), nose(l, z0), v.skirt)
    }
    if (bus && !low)
      for (const s of sides) {
        b.rod(p(s * w, shoulder - 0.43, 2.76), p(s * (w + 0.31), shoulder + 0.17, 2.6), 0.04, rubber, 5)
        box(s * (w + 0.31), shoulder + 0.16, 2.2, 0.17, 0.22, 0.46, rubber)
      }
  }

  // Roof hatches, battery enclosures, ventilation grilles and collector arms.
  const mid = (a + shoulder) / 2
  const span = shoulder - a
  if (bus || lead || part === 'coach') {
    const pos = bus ? -1.85 : mid,
      len = bus ? 5.81 : span * 0.49
    box(0, pos, h - 0.015, w * 1.32, len, 0.227, '#b4bdc7')
    box(0, pos, h + 0.202, w * 1.08, len * 0.82, 0.045, steel)
    if (!low) {
      for (let j = 0; j < 8; j++)
        box(0, pos + ((j - 3.5) / 9) * len, h + 0.239, w, Math.min(0.11, len * 0.048), 0.029, '#e2e8eb')
      for (const s of sides) box(s * (w - 0.18), mid, h - 0.01, 0.08, span - 0.39, 0.096, v.body)
    }
    if (bus) box(0, 2.65, h - 0.01, 1.22, 1.36, 0.1, '#bcc8ca')
    if (train)
      for (const s of sides) box(0, mid + s * span * 0.35, h - 0.01, 1.78, 1.71, 0.13, '#82919d')
  } else {
    box(0, mid, h - 0.012, 1.44, 2.32, 0.19, steel)
    for (const s of sides) {
      const u = s * 0.41
      b.rod(p(u, mid + 0.87, h + 0.16), p(u, mid - 1.18, h + 0.99), 0.06, rubber, 4)
      b.rod(p(u, mid - 1.18, h + 0.99), p(u, mid + 0.61, h + 1.74), 0.06, shadow, 4)
    }
    box(0, mid + 0.61, h + 1.71, 2.14, 0.12, 0.099, shadow)
  }
  const { geometry } = b.finish()
  geometry.computeVertexNormals()
  return geometry
}
