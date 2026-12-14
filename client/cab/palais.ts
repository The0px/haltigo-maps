import { halls } from './stations'
import { level, sides, silver, steel, white, type Hall } from './hall'

const tile = '#eee8db'
const blue = '#283458'
const metal = '#636876'
const canopy = '#ced1d1'

// The main colonnade is formed by flared, panelled capitals. Small
// uplights warm the lower panels, with a much darker roof between them.
function capital({ g, at, box, height }: Hall, d: number) {
  const shape = [
    [level, 0.645, 0.67],
    [4.11, 0.645, 1.05],
    [5.41, 0.78, 1.9],
    [5.95, 0.98, 2.1],
    [6.36, 1.28, 1.93],
    [height - 0.18, 4.36, 0.83],
  ]
  const corner = (s: number, k: number, i: number, u: number, inset = 0) => {
    const [y, r] = shape[i]
    const v = r * u
    return k ? at(v, y, d + s * (r + inset)) : at(s * (r + inset), y, d + v)
  }
  for (const s of sides)
    for (const k of [0, 1]) {
      for (let i = 1; i < shape.length; i++) {
        const n = i >= 3 ? 4 : 2
        for (let j = 0; j < n; j++) {
          const a = (2 * j) / n - 1,
            b = (2 * (j + 1)) / n - 1
          const base = shape[i - 1][2],
            top = shape[i][2]
          const glow = 1 - 0.11 * Math.abs(j - (n - 1) / 2)
          g.quad(
            corner(s, k, i - 1, a),
            corner(s, k, i - 1, b),
            corner(s, k, i, b),
            corner(s, k, i, a),
            i < 3 ? tile : '#ffca77',
            base * glow,
            top * glow,
          )
          if (j > 0) {
            const p = (z: number, u: number) => corner(s, k, z, u, 0.014)
            g.quad(p(i - 1, a), p(i - 1, a + 0.013), p(i, a + 0.007), p(i, a), '#967b5f')
          }
        }
      }
    }
  for (const y of [level + 0.32, 2.54, 4.16]) box(0, y, d, 1.318, 0.022, 1.318, '#746a60')
  for (const s of sides) {
    box(s * 0.77, 4.04, d, 0.49, 0.31, 0.52, metal)
    box(s * 0.8, 4.36, d, 0.41, 0.046, 0.41, '#ffe89b', 1.8)
    box(s * 0.65, level, d, 0.102, 1.02, 0.65, '#605b52')
  }
}

// Smoked half-domes cover both the island and the unused platform.
// Two bands, a luminous underside, and ribs make the edge readable at a distance.
function dome({ g, at, box, place }: Hall, x: number, d: number, r: number) {
  const y = 3.47
  const p = (i: number, angle: number) => {
    const a = (Math.PI * i) / 8,
      u = r * Math.cos(angle)
    return at(x + u * Math.cos(a), y + 0.91 * r * Math.sin(angle), d + u * Math.sin(a))
  }
  const rings = [0, 0.53, 1.02, Math.PI / 2]
  for (let i = 0; i < 16; i++) {
    const light = 0.63 + 0.39 * Math.cos(0.393 * i - 0.33)
    for (let j = 1; j < rings.length; j++) {
      const a = rings[j - 1],
        b = rings[j]
      g.quad(
        p(i, a),
        p(i + 1, a),
        p(i + 1, b),
        j === rings.length - 1 ? null : p(i, b),
        i % 5 === 1 ? '#e7e5df' : canopy,
        light * 0.8,
        light + 0.16,
      )
      if (i % 4 === 0) {
        const trim = (v: number) => {
          const q = p(i, v)
          q[1] += 0.026
          return q
        }
        g.quad(trim(a), p(i + 0.14, a), p(i + 0.14, b), trim(b), metal, 0.5)
      }
    }
    const low = (j: number) => {
      const q = p(j, 0)
      q[1] -= 0.25
      return q
    }
    g.quad(p(i, 0), p(i + 1, 0), low(i + 1), low(i), '#777a7b', light * 1.1, light * 0.75)
    g.triangle(low(i), low(i + 1), at(x, y - 0.26, d), '#fffae5', 1.22)
  }
  const side = Math.sign(x)
  box(x - side * r * 0.57, level, d, 0.16, y - level, 0.15, silver)
  box(x, 3.11, d, 1.4 * r, 0.15, 0.13, metal)
  const lamp = place(d, x - side * r * 0.57)
  g.lathe(
    lamp,
    [
      [level, 0.18],
      [level + 0.12, 0.165],
      [level + 0.16, 0.089],
    ],
    metal,
    6,
  )
}

function globe({ g, place, box }: Hall, x: number, d: number) {
  box(x, level, d, 0.124, 3.42, 0.124, metal)
  for (const [i, j] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    const c = place(d + j * 0.41, x + i * 0.41)
    g.lathe(
      c,
      [
        [3.48, 0.055],
        [3.57, 0.22, 1.48],
        [3.76, 0.307],
        [3.98, 0.275],
        [4.1, 0.16],
        [4.16, 0],
      ],
      '#fffaef',
      8,
    )
    g.lathe(
      c,
      [
        [3.73, 0.32],
        [3.88, 0.32],
      ],
      metal,
      8,
    )
  }
  box(x, 3.75, d, 0.51, 0.09, 0.49, metal)
}

function wallBays({ box, deck, face, half, height, g, at }: Hall, side: number, edge: number) {
  const n = 8
  const stride = (2 * half) / n
  const x = side * edge
  for (let i = 0; i < n; i++) {
    const d = -half + (i + 0.5) * stride
    const a = d - stride / 2,
      b = d + stride / 2
    const lit = i === 0 ? 0.65 : i === n - 1 ? 1.14 : 0.93
    face(x, level, height, a, b, '#f3ede0', 'cement', 0.71 * lit, 0.96 * lit)
    for (let j = 0; j < 5; j++)
      box(x - side * 0.012, level, a + (j * stride) / 5, 0.028, 5.9, 0.024, '#877f74')
    for (const y of [2.41, 4.24, 5.6]) box(x - side * 0.021, y, d, 0.042, 0.024, stride, '#937f6e')
    // Deep lateral skylights, bevelled sills, and narrow mullions.
    g.quad(
      at(x, 5.6, a),
      at(x, 5.6, b),
      at(x + side * 1.38, 6.74, b),
      at(x + side * 1.38, 6.74, a),
      '#c3cad0',
      0.83,
      1.29,
    )
    face(x - side * 0.06, 6.64, 8.52, a, b, '#d7efff', 'glass', 1.31, 1.98)
    box(x - side * 0.35, 5.61, a, 1.14, 3.31, 1.62, tile, 0.98)
    box(x - side * 0.18, 6.56, d, 0.4, 0.11, stride, white)
    for (const r of [-2.7, -1.34, 0, 1.34, 2.7])
      box(x - side * 0.15, 6.64, d + r, 0.07, 1.92, 0.049, steel)
    deck(x - side * 2.35, x, height - 0.42, a, b, tile, 'porcelain', 0.74, 0.94)
    g.quad(
      at(x - side * 2.35, height - 0.42, a),
      at(x - side * 2.35, height - 0.42, b),
      at(x, 8.58, b),
      at(x, 8.58, a),
      tile,
      0.82,
      1.05,
      'cement',
    )
    if (side > 0 && i !== 0 && i !== n - 1) {
      box(x - 0.26, level, a, 0.61, 4.88, 1.56, '#243047')
      box(x - 0.59, level, a, 0.12, 4.88, 0.32, '#d9d4c3')
      box(x - 0.61, 2.08, a, 0.16, 1.68, 1.36, '#d9d4c3')
      box(x - 0.67, 2.32, a, 0.13, 1.2, 0.91, blue)
    }
  }
}

function organ({ box, half, height }: Hall) {
  const colors = ['#bb4642', '#e1b537', '#317e82', '#4075a0', '#cd994a', '#9f3749', '#ba6b42']
  for (let i = -54; i <= 54; i++) {
    const x = i * 0.258
    const len = 2.18 + 0.64 * Math.cos(x * 0.52) + 1.16 * (0.5 + 0.5 * Math.cos(x * 2.76))
    box(
      x,
      height - len,
      half - 0.62,
      0.117,
      len,
      0.153,
      colors[(i + 57 + Math.floor(Math.abs(i) / 4)) % colors.length],
    )
  }
}

function mezzanine({ g, place, box, deck, half, sign }: Hall) {
  const d = -half
  const start = d + 10.2
  // Two escalators and a flight of steps on either side of the lift.
  box(0, level, d + 1.24, 2.67, 8.72, 3.06, '#d7d1c5')
  box(0, level, d + 2.86, 1.7, 2.42, 0.26, '#565e6a')
  box(0, level, d + 3.01, 1.53, 2.32, 0.07, '#b3b8bd')
  box(0, level, d + 3.06, 0.025, 2.35, 0.02, '#55504b')
  box(0, 3.72, d + 2.88, 1.83, 4.68, 0.23, '#2d303c')
  box(0, 3.88, d + 3.01, 1.66, 4.31, 0.053, '#191a23')
  for (const s of sides) {
    box(4.41 * s, level, d + 0.48, 1.03, 8.5, 1.57, tile)
    box(4.4 * s, level, d + 1.35, 0.41, 2.72, 0.1, '#a8a9ae')
    for (let i = 0; i < 32; i++) {
      const z = start - i * 0.302
      const y = level + i * 0.16
      box(s * 2.3, y, z, 1.62, 0.17, 0.31, '#b9a998')
      box(s * 3.86, y, z, 1.15, 0.17, 0.31, '#635e5b')
      box(s * 3.86, y + 0.161, z + 0.12, 1.14, 0.017, 0.05, '#ccccbe')
    }
    for (const x of [1.41, 3.18, 4.55]) {
      const bottom = place(start + 0.18),
        top = place(d + 0.49, 0, 5.09)
      g.beam(bottom, top, x * s, level, 0.174, 0.87, silver)
      g.beam(bottom, top, x * s, level + 0.855, 0.2, 0.11, steel)
      box(x * s, level, start + 0.25, 0.18, 0.95, 0.83, silver)
      box(x * s, level + 0.93, start + 0.27, 0.202, 0.078, 0.84, steel)
    }
    box(s * 2.85, 5.97, d + 0.74, 2.59, 2.94, 1.12, '#45495c')
    box(s * 2.85, 8.91, d + 4.25, 0.135, 0.115, 8.57, '#fffada', 1.55)
  }
  sign('exit', 0, 6.65, d + 9.13, 7.83, 0.61, 0, false, 9.3)
  deck(-4.84, 4.84, 9.07, d, d + 11.23, '#263053')
}

export function palais(h: Hall) {
  const { g, gap, height, half, at, face, deck, box, mirror, sign, bench } = h
  const w = gap / 2 - 1.42,
    edge = 15.46
  h.shell(edge)
  for (const s of sides) {
    // One bypass track along the main line on each side of the island.
    const extra = gap / 2 + halls.Palais.bypass
    const outer = extra + 1.54
    const end = half + 0.12
    for (let d = -half; d < half; d += 2)
      deck(s * (gap / 2 + 1.62), s * outer, -0.149, d, d + 2, '#81736b', 'ballast', 0.79)
    for (const i of sides) {
      const x = (extra + i * 0.5) * s
      box(x, -0.07, 0, 0.11, 0.133, end * 2, '#674f45')
      box(x, 0.062, 0, 0.095, 0.026, end * 2, '#e5e3db')
    }
    for (let d = -half + 0.34; d < half; d += 0.71)
      deck(s * (extra - 1.08), s * (extra + 1.08), -0.037, d, d + 0.206, '#827773')
    box(s * (gap / 2 + 2.74), -0.2, 0, 0.067, 0.31, half * 2, steel)
    box(s * extra, 4.92, 0, 0.037, 0.034, half * 2, '#4e4442')
    box(s * (w + 0.23), 4.97, 0, 0.045, 0.04, half * 2, metal)
    // Tactile studs along the platform and white walking routes.
    for (let d = -half; d < half; d += 2) {
      const t = Math.min(half, d + 2)
      const glow = 0.88 + 0.18 * Math.cos((Math.PI * d) / 4.5)
      deck(0, s * (w - 0.84), level, d, t, '#909aad', 'pavers', glow, glow * 1.14)
      deck(s * (w - 0.84), s * (w - 0.32), level, d, t, '#ece8e1', 'tactile', 1.14, 1.18)
      deck(s * (w - 0.12), s * w, level, d, t, '#9ca7b5', undefined, glow, 1.03)
      deck(s * outer, s * edge, level, d, t, s > 0 ? '#cbc6c0' : '#b0a695', 'pavers', glow, 1.02)
    }
    for (const x of [w, outer]) {
      face(s * x, -0.23, level - 0.26, -half, half, '#6f6b6d', undefined, 0.48, 0.84)
      face(s * x, level - 0.26, level, -half, half, '#213d76')
    }
    deck(s * (w - 0.32), s * (w - 0.12), level, -half, half, '#fff2dc')
    let previous = -half + 12
    for (const d of [previous, -12.1, 5.9, 22.9, half - 5]) {
      if (d > previous) deck(s * 2.39, s * 2.16, level + 0.014, previous, d, white)
      deck(s * 1.99, s * (w - 0.84), level + 0.014, d, d + 0.24, white)
      previous = d + 0.24
    }
    for (const d of [-half, half])
      box(s * (outer + edge) * 0.5, -0.15, d, edge - outer, 0.96, 0.14, blue)
    wallBays(h, s, edge)
    for (const d of [-22.1, -13.69, 13.69, 29]) {
      dome(h, 3.01 * s, d, 1.71)
      sign('name', s * (w - 0.52), 3.12, d, 2.4, 0.395, -s, true)
      box(s * (w - 0.52), 3.27, d, 0.14, 0.25, 0.06, metal)
      if (s > 0) {
        dome(h, 13.4, d, 1.54)
        bench(14.55, d + 2.47, 2.1, -1)
      }
      bench(2.05 * s, d + 2.65, 2.1, s)
    }
    for (const d of [-19, 0.2, 20]) {
      sign('name', s * (edge - 1.36), 3.12, d, 3.8, 0.56, s, true)
    }
    for (const d of [-17.36, 18.43]) {
      globe(h, s * 2.18, d)
      sign('lines', s * 3.66, 3.61, d, 2.52, 0.71, s, false, 4.04)
      box(s * 3.35, 4.02, d, 2.61, 0.113, 0.091, metal)
    }
    sign('led', s * 4.05, 3.62, s * 11.43, 2.19, 0.73, s, false, 4.79)
    box(s * 2.74, 4.79, s * 11.43, 5.53, 0.083, 0.077, steel)
    box(s * 0.14, 4.79, s * 11.43, 0.075, height - 4.81, 0.076, steel)
    mirror(s * (w - 0.41), s * (half - 1.66), s)
    box(0.0, 0.06, s * half, w * 2, 0.72, 0.12, '#666664')
  }
  for (let d = -half + 0.4; d < half; d += 2.68) {
    box(0, height - 0.54, d, edge * 2 - 4.6, 0.56, 0.26, '#35353f')
    box(0, height - 0.53, d - 0.1, edge * 2 - 4.6, 0.094, 0.19, '#77777a')
  }
  for (const d of [-21, -12, -3, 6, 15, 24, 33]) capital(h, d)
  // The west end has a suspended bank of graduated coloured pipes.
  organ(h)
  mezzanine(h)
  for (const d of [-8, 11, 26]) {
    box(0, level, d, 1.5, 0.52, 0.82, '#a8a398')
    box(0, level + 0.52, d, 1.51, 0.04, 0.83, silver)
    for (const s of sides)
      g.triangle(
        at(0, level + 0.572, d),
        at(s * 0.73, level + 0.57, d + 0.37),
        at(s * 0.73, level + 0.57, d - 0.37),
        white,
      )
  }
}
