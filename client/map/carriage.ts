import type { Vec } from '../city/space'
import { coach } from './coach'
import { stock, type Fleet, type Stock } from './fleet'

const rubber = '#181e29',
  glass = '#1a2c3f',
  steel = '#9aa8b7',
  bright = '#f3f8ff',
  shadow = '#414956'
const sides = [-1, 1]
export type Section = 'front' | 'rear' | 'coach' | 'collector'
export const seam = (v: Stock) => (v.kind === 'bus' ? 0 : v.kind === 'tram' ? 0.49 : 0.59)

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
  const face = (angle: number, z: number, extra = 0): Vec => {
    const round = z <= z0 + 0.2 || z >= h - 0.07 ? 0.07 : 0
    const x = (w - round + extra) * Math.cos(angle)
    const slope = Math.max(0, (z - knee) / (h - knee))
    const depth = v.taper - round + extra - frontSink * slope
    return p(x, shoulder + Math.sin(angle) * depth, z)
  }
  function visor(
    from: number,
    to: number,
    bottom: number,
    upper: number,
    color: string,
    push = 0,
    light = 0.92,
  ) {
    const count = low ? 6 : 14
    for (let j = 0; j < count; j++) {
      const u = from + ((to - from) * j) / count,
        d = from + ((to - from) * (j + 1)) / count
      panel(
        face(u, bottom, push),
        face(d, bottom, push),
        face(d, upper, push),
        face(u, upper, push),
        color,
        false,
        light,
        1.04,
      )
    }
  }
  const band = (l: number, r: number, c: string, push = 0) => visor(0, Math.PI, l, r, c, push)
  // Undercarriage. Axle positions are different on a rigid bus and on a bogie.
  box(0, (a + shoulder) / 2, 0.28, w * 1.67, shoulder - a, 0.37, rubber)
  box(0, (a + shoulder) / 2, z0, w * 2, shoulder - a, h - z0 - 0.12, v.body)
  box(0, (a + shoulder) / 2, h - 0.12, w * 1.86, shoulder - a, 0.13, v.body)
  const wheel = (s: number, pos: number) => {
    const r = bus ? 0.545 : train ? 0.51 : 0.41
    const n = low ? 8 : 14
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
    const skin = (
      from: number,
      to: number,
      base: number,
      cap: number,
      color: string,
      detail = 0,
      light = 1,
      highlight = light,
    ) => {
      if (to > from && cap > base)
        flank(s, w + 0.009 + detail * 0.01, from, to, base, cap, color, light, highlight)
    }
    skin(a, shoulder, z0, z0 + 0.27, v.skirt)
    skin(a, shoulder, z0 + 0.27, z0 + (bus ? 0.54 : 0.39), v.trim, 1)
    if (name === 'lijnBus') skin(a, shoulder, 0.77, 1.09, v.trim, 1)
    if (!train) skin(a, shoulder, top + 0.035, top + 0.176, v.trim)
    const pane = (from: number, to: number, bottom: number, upper: number) => {
      skin(from, to, bottom, upper, rubber, 1)
      skin(from + 0.046, to - 0.046, bottom + 0.053, upper - 0.048, glass, 2, 0.62, 1.49)
      if (!low) {
        skin(from + 0.059, to - 0.059, upper - 0.216, upper - 0.17, '#7192a6', 3)
        const t = from + (to - from) * 0.26
        panel(
          p(s * (w + 0.043), t, bottom + 0.086),
          p(s * (w + 0.043), t + 0.17, bottom + 0.086),
          p(s * (w + 0.043), t + 0.49, upper - 0.068),
          p(s * (w + 0.043), t + 0.32, upper - 0.068),
          '#405568',
          s < 0,
          0.52,
          1.11,
        )
      }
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
      skin(l, r, z0 + 0.09, upper, rubber, 1)
      skin(l + 0.05, r - 0.05, z0 + 0.14, upper - 0.04, v.doors, 2)
      skin(l + 0.13, r - 0.13, train ? 1.7 : 0.91, upper - 0.13, glass, 3, 0.73, 1.34)
      skin(door - 0.043, door + 0.043, z0 + 0.14, upper, shadow, 4)
      if (!low) {
        skin(l + 0.095, r - 0.095, z0 + 0.17, z0 + 0.225, v.trim, 4)
        skin(l + 0.082, l + 0.155, 1.26, 1.37, '#e1de51', 4)
      }
      prev = r
    }
    bay(prev, shoulder - 0.034)
    for (const d of bus
      ? [-3.61, 3.02]
      : street
        ? [lead ? shoulder - 1.11 : 0]
        : [a + 2.3, shoulder - 2.22]) {
      if (train || metro) {
        box(s * (w - 0.315), d, 0.29, 0.45, 2.62, 0.45, rubber)
        wheel(s, d - 0.8)
        wheel(s, d + 0.8)
      } else wheel(s, d)
    }
    if (!low) {
      // A contrasting side flash helps identify operators from above.
      if (bus) skin(a + 0.22, a + 1.84, 0.9, 1.17, v.trim, 3)
      if (lead && train) skin(shoulder - 1.64, shoulder, knee - 0.38, knee - 0.14, v.nose, 3)
      if (!bus) skin(a, shoulder, h - 0.26, h - 0.16, steel)
    }
  }
  if (lead) {
    band(z0, z0 + 0.24, v.skirt)
    band(z0 + 0.24, knee + 0.14, v.nose)
    band(knee + 0.14, top, rubber)
    band(top, h, v.nose)
    const inset = bus ? 0.13 : street ? 0.28 : 0.39
    visor(inset, Math.PI - inset, knee + 0.235, top - 0.25, glass, 0.021, 0.64)
    visor(inset + 0.045, Math.PI - inset - 0.045, top - 0.44, top - 0.38, '#62829a', 0.038)
    visor(1.02, 2.12, top - 0.26, top - 0.028, rubber, 0.05)
    if (!low) {
      for (let j = 0; j < 10; j++) {
        const d = 1.19 + j * 0.07
        visor(d, d + 0.045, top - 0.18, top - 0.106, '#ffb93d', 0.059)
      }
      if (!bus && name !== 'urbos') visor(1.52, 1.62, top + 0.055, top + 0.207, bright, 0.044)
      if (!train) visor(1.54, 1.6, knee + 0.15, top - 0.37, '#303a45', 0.041)
    }
    for (const s of sides) {
      const u = s > 0 ? 0.68 : Math.PI - 0.95
      visor(u - 0.06, u + 0.33, knee - 0.27, knee + 0.07, '#313b50', 0.028)
      visor(u, u + 0.265, knee - 0.2, knee - 0.057, part === 'rear' ? '#ff3e39' : bright, 0.067)
      if (bus && !low) {
        b.rod(p(s * w, shoulder - 0.43, 2.76), p(s * (w + 0.31), shoulder + 0.17, 2.6), 0.04, rubber, 5)
        box(s * (w + 0.31), shoulder + 0.16, 2.2, 0.17, 0.22, 0.46, rubber)
      }
    }
    // Fan triangulation closes the rounded roof.
    for (let i = 0; i < 14; i++)
      b.quad(
        p(0, shoulder, h),
        face((Math.PI * i) / 14, h),
        face((Math.PI * (i + 1)) / 14, h),
        null,
        v.nose,
      )
    if (bus) {
      box(0, a - 0.02, 1.33, w * 1.77, 0.061, 1.09, glass)
      for (const s of sides) box(s * (w - 0.19), a - 0.044, 0.72, 0.16, 0.096, 0.49, '#b52f24')
      for (let i = 0; i < 4; i++) box(0, a - 0.039, 0.68 + i * 0.124, 1.85, 0.075, 0.05, shadow)
    }
  }
  // Roof hatches, battery enclosures, ventilation grilles and collector arms.
  const mid = (a + shoulder) / 2
  const span = shoulder - a
  if (bus || lead || part === 'coach') {
    const pos = bus ? -1.85 : mid,
      len = bus ? 5.81 : span * 0.49
    box(0, pos, h + 0.005, w * 1.32, len, 0.227, '#b4bdc7')
    box(0, pos, h + 0.23, w * 1.08, len * 0.82, 0.045, steel)
    if (!low) {
      for (let j = 0; j < 8; j++)
        box(0, pos + ((j - 3.5) / 9) * len, h + 0.278, w, Math.min(0.11, len * 0.048), 0.029, '#e2e8eb')
      for (const s of sides) box(s * (w - 0.18), mid, h + 0.02, 0.08, span - 0.39, 0.096, v.body)
    }
    if (bus) box(0, 2.65, h + 0.01, 1.22, 1.36, 0.1, '#bcc8ca')
    if (train)
      for (const s of sides) box(0, mid + s * span * 0.35, h + 0.01, 1.78, 1.71, 0.13, '#82919d')
  } else {
    box(0, mid, h + 0.025, 1.44, 2.32, 0.19, steel)
    for (const s of sides) {
      const u = s * 0.41
      b.rod(p(u, mid + 0.87, h + 0.22), p(u, mid - 1.18, h + 0.99), 0.06, rubber, 4)
      b.rod(p(u, mid - 1.18, h + 0.99), p(u, mid + 0.61, h + 1.74), 0.06, shadow, 4)
    }
    box(0, mid + 0.61, h + 1.71, 2.14, 0.12, 0.099, shadow)
  }
  const { geometry } = b.finish()
  geometry.computeVertexNormals()
  return geometry
}
