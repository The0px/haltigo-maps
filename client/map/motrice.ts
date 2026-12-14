import { Batch } from '../city/batch'
import type { Vec } from '../city/space'
import { halfGap } from './motion'

const yellow = '#ffca05',
  sun = '#ffda32',
  seam = '#b27608'
const rubber = '#171d2a',
  glass = '#2d4257',
  sky = '#86a4b7',
  steel = '#94a2af'
const sides = [-1, 1]
const edge = 1.838
const shoulder = 9.57
const roof = 4.34

// Coordinates are transverse, longitudinal and up, in model metres.
// Rotate the rear car through 180° instead of reflecting its normals.
// Both the large and the network-scale version use the same body profile.
export function motrice(direction: 1 | -1 | 0, distant = false) {
  const b = new Batch()
  const sign = direction || 1
  const p = (x: number, d: number, z: number): Vec => [sign * x, sign * d, z]
  function panel(a: Vec, c: Vec, d: Vec, e: Vec, colour: string, reverse = false, low = 1, high = low) {
    if (reverse) b.quad(c, a, e, d, colour, low, high)
    else b.quad(a, c, d, e, colour, low, high)
  }
  function flank(
    s: number,
    x: number,
    from: number,
    to: number,
    bottom: number,
    top: number,
    colour: string,
    low = 1,
    high = low,
  ) {
    panel(
      p(s * x, from, bottom),
      p(s * x, to, bottom),
      p(s * x, to, top),
      p(s * x, from, top),
      colour,
      s < 0,
      low,
      high,
    )
  }
  function box(x: number, d: number, z: number, w: number, l: number, h: number, colour: string) {
    const lft = x - w / 2,
      r = x + w / 2,
      a = d - l / 2,
      c = d + l / 2,
      t = z + h
    for (const s of sides) {
      const u = x + (s * w) / 2,
        v = d + (s * l) / 2
      panel(p(u, a, z), p(u, c, z), p(u, c, t), p(u, a, t), colour, s < 0)
      panel(p(lft, v, z), p(r, v, z), p(r, v, t), p(lft, v, t), colour, s > 0)
    }
    panel(p(lft, a, t), p(r, a, t), p(r, c, t), p(lft, c, t), colour)
    panel(p(lft, a, z), p(r, a, z), p(r, c, z), p(lft, c, z), colour, true)
  }
  function truck() {
    if (distant) return box(0, 0, 0.012, 2.92, 2.51, 0.831, rubber)
    box(0, 0, 0.33, 2.4, 2.26, 0.526, rubber)
    for (const s of sides)
      for (const d of [-0.79, 0.79]) {
        const n = 12
        const rim = (i: number, x: number, r = 0.509) =>
          p(s * x, d + Math.cos((i * 2 * Math.PI) / n) * r, 0.515 + Math.sin((i * 2 * Math.PI) / n) * r)
        for (let i = 0; i < n; i++) {
          panel(rim(i, 1.128), rim(i + 1, 1.128), rim(i + 1, 1.475), rim(i, 1.475), rubber, s < 0)
          const a = rim(i, 1.475),
            v = rim(i + 1, 1.475),
            c = p(s * 1.475, d, 0.515)
          b.triangle(c, s < 0 ? v : a, s < 0 ? a : v, '#28303f')
          const hub = rim(i, 1.486, 0.26),
            next = rim(i + 1, 1.486, 0.26)
          b.triangle(p(s * 1.486, d, 0.515), s < 0 ? next : hub, s < 0 ? hub : next, '#707a88')
        }
      }
  }

  function nose() {
    // The rebuilt Charleroi ends have a raked wraparound windscreen
    // and a protruding yellow cap above the black destination recess.
    const profile: [number, number, number, string][] = [
      [0.552, 11.38, 1.241, yellow],
      [0.68, 11.54, 1.278, yellow],
      [1.113, 11.489, 1.316, yellow],
      [1.171, 11.486, 1.324, seam],
      [2.011, 11.38, 1.367, yellow],
      [2.068, 11.371, 1.364, rubber],
      [3.605, 10.96, 1.408, glass],
      [3.683, 10.945, 1.422, rubber],
      [3.746, 11.225, 1.486, yellow],
      [4.227, 11.263, 1.497, yellow],
      [roof, 11.167, 1.472, sun],
    ]
    const a = (i: number, s: number) => p(s * profile[i][2], profile[i][1], profile[i][0])
    const c = (i: number, s: number) => p(s * edge, shoulder, profile[i][0])
    for (let i = 1; i < profile.length; i++) {
      const colour = profile[i][3]
      panel(
        a(i - 1, -1),
        a(i - 1, 1),
        a(i, 1),
        a(i, -1),
        colour,
        true,
        i === 6 ? 0.49 : 0.93,
        i === 6 ? 1.68 : 1.04,
      )
      for (const s of sides) {
        panel(
          c(i - 1, s),
          a(i - 1, s),
          a(i, s),
          c(i, s),
          colour,
          s < 0,
          i === 6 ? 0.6 : 0.92,
          i === 6 ? 1.76 : 1.05,
        )
      }
    }
    for (const i of [0, profile.length - 1]) {
      panel(c(i, -1), c(i, 1), a(i, 1), a(i, -1), i === 0 ? seam : yellow, i === 0)
    }
    const display = (x: number, z: number, layer = 0) => p(x, 11.24 + (z - 3.746) * 0.079 + layer, z)
    panel(
      display(-1.301, 3.789),
      display(1.301, 3.789),
      display(1.301, 4.163),
      display(-1.301, 4.163),
      rubber,
      true,
    )
    panel(
      display(-1.217, 3.826, 0.012),
      display(1.217, 3.826, 0.012),
      display(1.217, 4.109, 0.012),
      display(-1.217, 4.109, 0.012),
      '#171f26',
      true,
      0.56,
      1.38,
    )
    const plate = (x: number, z: number, shift = 0) => p(x, 11.527 - (z - 1.11) * 0.126 + shift, z)
    panel(
      plate(-0.89, 1.229),
      plate(0.89, 1.229),
      plate(1.18, 1.685),
      plate(-1.18, 1.685),
      '#f1f3eb',
      true,
      0.76,
      1.11,
    )
    const light = (x: number, z: number, r: number, c: string, n: number, shift: number) => {
      const v = (i: number) =>
        plate(x + r * Math.sin((2 * Math.PI * i) / n), z + r * Math.cos((2 * Math.PI * i) / n), shift)
      for (let i = 0; i < n; i++) b.triangle(v(i), v(i + 1), plate(x, z, shift + 0.011), c, 0.72, 1.31)
    }
    for (const s of sides) {
      if (!distant) light(s * 0.793, 1.441, 0.188, '#46515b', 12, 0.022)
      light(s * 0.793, 1.441, 0.143, sign === 1 ? '#fffbd9' : '#ff2521', distant ? 6 : 12, 0.05)
      if (!distant) {
        light(s * 1.013, 1.561, 0.069, sign > 0 ? '#dce4ef' : '#ef3626', 8, 0.023)
        light(s * 0.345, 1.372, 0.092, '#505967', 8, 0.023)
        light(s * 0.345, 1.372, 0.043, '#e5f1ff', 6, 0.042)
      }
    }
    if (distant) return
    light(0, 1.381, 0.073, steel, 8, 0.023)
    const window = (x: number, z: number, depth = 0.015) => p(x, 11.371 - (z - 2.068) * 0.267 + depth, z)
    panel(
      window(-1.24, 2.128),
      window(-0.887, 2.128),
      window(0.236, 3.568),
      window(-0.129, 3.568),
      '#466176',
      true,
      0.49,
      1.26,
    )
    for (const x of [-0.12, 0.012])
      panel(
        window(x, 2.061, 0.038),
        window(x + 0.038, 2.061, 0.038),
        window(x + 0.476, 2.794, 0.038),
        window(x + 0.438, 2.794, 0.038),
        rubber,
        true,
      )
    panel(
      window(0.281, 2.253, 0.058),
      window(0.352, 2.253, 0.058),
      window(0.534, 3.454, 0.058),
      window(0.463, 3.454, 0.058),
      rubber,
      true,
    )
    for (const s of sides) {
      const jamb = (u: number, z: number) =>
        p(s * (edge - 0.444 * u + 0.018), shoulder + (1.952 - (z - 2.047) * 0.287) * u, z)
      panel(jamb(0, 2.006), jamb(0.061, 2.006), jamb(0.061, 3.659), jamb(0, 3.659), yellow, s < 0)
      panel(jamb(0.949, 2.065), jamb(1, 2.065), jamb(1, 3.651), jamb(0.949, 3.651), rubber, s < 0)
      const upper = (u: number, z: number) => p(s * (edge - 0.343 * u + 0.018), shoulder + 1.671 * u, z)
      for (let i = 0; i < 8; i++) {
        const d = 0.161 + i * 0.079
        panel(
          upper(d, 3.852),
          upper(d + 0.022, 3.852),
          upper(d + 0.091, 4.122),
          upper(d + 0.069, 4.122),
          seam,
          s < 0,
        )
      }
      // Small red operator marking on the side of each cab.
      const mark = (u: number, z: number, depth: number) =>
        p(s * (edge - 0.522 * u + depth), shoulder + 1.927 * u, z)
      const stroke = (x: number, y: number, w: number, h: number, c: string, depth = 0.019) => {
        const m = (u: number, v: number) => mark(0.513 + s * (u - 0.5) + v * 0.058, 1.34 + v, depth)
        panel(m(x, y), m(x + w, y), m(x + w, y + h), m(x, y + h), c)
      }
      stroke(0.174, 0.112, 0.652, 0.044, '#fffdf1', 0.013)
      stroke(0.248, 0, 0.054, 0.228, '#de2240')
      stroke(0.185, 0.228, 0.177, 0.067, '#de2240')
      for (const x of [0.383, 0.591]) {
        stroke(x, 0.068, 0.048, 0.154, '#de2240')
        for (const z of [0, 0.222]) stroke(x, z, 0.172, 0.068, '#de2240')
      }
      stroke(0.431, 0.118, 0.101, 0.05, '#de2240')
    }
  }

  function doors(s: number, centre: number, width: number, leaves: number) {
    const from = centre - width / 2,
      to = centre + width / 2
    flank(s, edge + 0.016, from, to, 0.634, 3.98, rubber)
    if (distant) {
      flank(s, edge + 0.036, from + 0.06, to - 0.06, 0.72, 1.016, yellow)
      return
    }
    const step = width / leaves
    for (let i = 0; i < leaves; i++) {
      const left = from + i * step + 0.036,
        right = from + (i + 1) * step - 0.036
      flank(s, edge + 0.035, left, right, 0.705, 3.916, '#1c2330')
      flank(s, edge + 0.05, left, right, 3.566, 3.916, yellow)
      flank(s, edge + 0.05, left, right, 0.709, 1.017, yellow)
      flank(s, edge + 0.052, left + 0.052, right - 0.052, 1.121, 2.067, glass, 0.35, 1)
      flank(s, edge + 0.052, left + 0.052, right - 0.052, 2.153, 3.466, glass, 0.61, 1.44)
      flank(s, edge + 0.062, left + 0.058, right - 0.058, 3.273, 3.337, sky)
      if (!i) flank(s, edge + 0.068, left + 0.038, left + 0.132, 1.766, 1.928, '#51bf7b')
    }
    box(s * (edge + 0.048), centre, 0.532, 0.332, width + 0.13, 0.088, rubber)
    flank(s, edge + 0.221, from - 0.064, to + 0.064, 0.571, 0.6, steel)
  }

  function car() {
    const a = halfGap,
      h = shoulder - a
    box(0, (a + shoulder) / 2, 0.394, 2.932, h, 0.406, rubber)
    for (const s of sides) {
      flank(s, edge, a, shoulder, 0.552, 4.185, yellow, 0.846, 1.07)
      panel(
        p(s * edge, a, 4.185),
        p(s * edge, shoulder, 4.185),
        p(s * 1.667, shoulder, roof),
        p(s * 1.667, a, roof),
        sun,
        s < 0,
      )
      b.triangle(
        p(s * edge, shoulder, 4.185),
        p(s * edge, shoulder, roof),
        p(s * 1.667, shoulder, roof),
        yellow,
      )
      for (const [left, right] of [
        [a + 0.098, 2.638],
        [4.166, 8.225],
      ]) {
        flank(s, edge + 0.009, left, right, 1.986, 3.669, rubber)
        flank(s, edge + 0.026, left + 0.064, right - 0.064, 2.06, 3.594, glass, 0.55, 1.76)
        if (!distant) {
          const n = right > 7 ? 3 : 1
          for (let j = 1; j < n; j++) {
            const mid = left + ((right - left) * j) / n
            flank(s, edge + 0.062, mid - 0.048, mid + 0.048, 2.013, 3.646, '#ddb538')
          }
          flank(s, edge + 0.032, left + 0.061, right - 0.061, 3.104, 3.168, rubber)
          flank(s, edge + 0.032, left + 0.061, right - 0.061, 3.352, 3.428, '#638094')
        }
      }
      doors(s, 3.399, 1.382, 2)
      doors(s, 8.856, 1.036, 1)
      if (!distant) {
        flank(s, edge + 0.023, a + 0.03, shoulder, 0.942, 0.971, seam)
        flank(s, edge + 0.014, a + 0.03, shoulder, 4.084, 4.113, seam)
        for (const y of [4.23, 4.914]) {
          flank(s, edge + 0.026, y, y + 0.594, 1.358, 1.876, '#835d16')
          flank(s, edge + 0.039, y + 0.024, y + 0.57, 1.39, 1.842, yellow)
        }
        flank(s, edge + 0.052, 6.771, 6.828, 1.399, 1.569, '#e73626')
        box(s * 1.914, 9.418, 3.564, 0.198, 0.188, 0.132, rubber)
        box(s * 1.594, (a + shoulder) / 2, roof, 0.109, h - 0.076, 0.061, sun)
      }
    }
    panel(p(-edge, a, 0.552), p(edge, a, 0.552), p(edge, a, 4.185), p(-edge, a, 4.185), yellow)
    panel(p(-edge, a, 4.185), p(edge, a, 4.185), p(1.667, a, roof), p(-1.667, a, roof), sun)
    panel(
      p(-1.667, a, roof),
      p(1.667, a, roof),
      p(1.667, shoulder, roof),
      p(-1.667, shoulder, roof),
      sun,
    )
    panel(
      p(-edge, a, 0.552),
      p(edge, a, 0.552),
      p(edge, shoulder, 0.552),
      p(-edge, shoulder, 0.552),
      seam,
      true,
    )
    box(0, 5.896, roof, 2.83, 6.99, 0.071, '#edf0ed')
    box(0, 7.521, roof + 0.069, 2.324, 2.571, 0.299, '#bac3cf')
    if (!distant) box(0, 7.5, roof + 0.369, 1.92, 2.12, 0.048, '#728295')
    box(0, 3.565, roof + 0.078, 1.992, 1.89, 0.144, steel)
    if (!distant) {
      for (let j = -4; j <= 4; j++) box(0, 7.5 + j * 0.214, roof + 0.413, 1.91, 0.068, 0.042, '#d7dcde')
      for (const s of sides) box(s * 1.189, 4.24, roof + 0.088, 0.089, 3.314, 0.091, '#8e9ba8')
    }
    if (sign < 0) {
      const arm = (s: number, from: number, h0: number, to: number, h1: number) => {
        const x = s * 0.698
        b.rod(p(x, from, h0), p(x, to, h1), 0.064, rubber, 4)
      }
      for (const s of sides) {
        arm(s, 4.524, 4.551, 2.07, 5.47)
        arm(s, 2.07, 5.47, 4.548, 6.196)
      }
      if (!distant) box(0, 2.07, 5.412, 1.58, 0.13, 0.115, rubber)
      box(0, 4.548, 6.157, 2.8, 0.14, 0.123, rubber)
      box(0, 4.53, 4.47, 1.78, 0.215, 0.169, '#434952')
    }
    nose()
  }
  if (direction === 0) truck()
  else car()
  const { geometry } = b.finish()
  geometry.computeVertexNormals()
  return geometry
}
