import { level, sides, silver, steel, type Hall } from './hall'

// There is no longer a third track beside the old lateral platform.
// Keep the strip of dark ballast and the unused platform across it.
export function waterloo(h: Hall) {
  const { g, at, half, height, gap, box, face, deck, mirror, poster, sign, bench } = h
  const w = gap / 2 - 1.42
  const north = 10.14,
    south = -5.4
  const warm = '#be8253',
    yellow = '#efb84c'
  const pier = '#aaa295'
  const opening = 0.72
  // The mezzanine is below the rails. Leave the escalator well open.
  for (let d = -half; d < half; d += 2) {
    const t = Math.min(half, d + 2)
    const bright = 0.84 + 0.12 * Math.cos(((d + 1) * Math.PI) / 6)
    for (const s of sides) {
      const inner = d >= -6 && d < 4 ? s * opening : 0
      const warning = s * (w - 0.31),
        line = s * (w - 0.21),
        rim = s * (w - 0.06)
      deck(inner, warning, level, d, t, warm, 'pavers', bright, 1.25)
      deck(warning, line, level, d, t, yellow)
      deck(line, rim, level, d, t, warm, undefined, 0.94, 1.03)
      deck(rim, s * w, level, d, t, '#c38b5e')
      face(s * w, -0.2, level, d, t, '#564741', 'cement', 0.35, 0.84)
    }
    deck(4.53, 7.36, -0.148, d, t, '#5c5856', 'ballast', 0.73)
    deck(7.36, north, level, d, t, '#c39976', 'pavers', 0.84, 1.09)
    face(7.36, -0.22, level, d, t, '#473733', 'cement', 0.45, 0.78)
  }
  // The narrow dark ceiling has rust-red latticework over the island.
  deck(south, north, height, -half, half, '#191a22', 'dark')
  for (const s of sides) {
    const x = s > 0 ? north : south
    face(x, -0.24, height, -half, half, '#59535a', undefined, 0.5, 0.2)
    for (let d = -half; d < half; d += 3) {
      const offset = s * 1.14
      box(offset, 4.7, d + 1.5, 0.34, 0.25, 3, steel)
      box(offset, 4.674, d + 1.5, 0.227, 0.04, 2.52, '#fffae7', 1.45)
      box(x - s * 0.49, 4.16, d + 1.5, 0.19, 0.13, 3, '#493f44')
      box(x - s * 0.49, 4.124, d + 1.5, 0.131, 0.043, 2.88, '#fff5ce', 1.3)
      // Triangulated steel over the wall lights.
      for (let j = 0; j < 4; j++) {
        const a = d + j * 0.75,
          b = a + 0.75
        const u = x - s * 0.57
        g.quad(at(u, 4.29, a), at(u, 4.389, a), at(u, 5.22, b), at(u, 5.11, b), '#8c463a', 0.91, 0.54)
        g.quad(
          at(u - s * 0.036, 5.11, a),
          at(u - s * 0.036, 5.22, a),
          at(u - s * 0.036, 4.389, b),
          at(u - s * 0.036, 4.29, b),
          '#6b342b',
          0.54,
          0.87,
        )
      }
      box(x - s * 0.56, 4.28, d + 1.5, 0.114, 0.11, 3, '#893e31')
      for (const z of [0.72, 2.22]) {
        const d0 = d + z
        g.quad(
          at(0, 4.8, d0),
          at(0, 4.9, d0),
          at(offset, 5.25, d0 + 0.63),
          at(offset, 5.14, d0 + 0.63),
          '#76443d',
        )
        g.quad(
          at(offset, 4.8, d0),
          at(offset, 4.9, d0),
          at(0, 5.25, d0 + 0.63),
          at(0, 5.14, d0 + 0.63),
          '#62332e',
        )
      }
    }
    box(s * 0.53, 4.81, 0, 0.07, 0.09, 2 * half, '#6b3b32')
    for (const d of [-half + 10, half - 10]) sign('name', x - s * 0.45, 3.54, d, 2.32, 0.43, s, true)
  }
  for (let d = -half; d < half; d += 2) box(2, 5.22, d, 16, 0.47, 0.14, '#323038')
  // An off-white and umber wall on the disused side, a coloured
  // geometric ribbon along the other track, each lit from above.
  const length = 2 * half - 14
  poster('ivory', north, 2.41, 5, length, 3.18, -Math.PI / 2)
  poster('colour', south, 2.27, 0, 2 * half - 2, 3.52, Math.PI / 2)
  for (const [a, b] of [
    [-half, 5 - length / 2],
    [5 + length / 2, half],
  ]) {
    face(north - 0.12, level, 4.18, a, b, '#c4a384', 'brick', 0.91, 1.16)
    box(north - 0.22, level, (a + b) / 2, 0.27, 3.37, 0.99, pier)
  }
  box(north - 0.25, level, -half + 2.42, 0.165, 2.82, 2.47, '#293778')
  box(north - 0.28, level + 1.04, -half + 6.6, 0.23, 1.41, 1.18, '#202d6b')
  box(north - 0.46, level + 1.15, -half + 6.6, 0.14, 1.19, 1.03, '#e1d7bc')
  // Cast concrete columns, fluorescent strips and black litter bins.
  for (const d of [-half + 4, -13.1, 13.1, half - 4]) {
    box(0, level, d, 0.72, 4.7, 0.92, pier, 0.85)
    for (const s of sides)
      for (let k = -4; k <= 4; k++) box(s * 0.36, level, d + k * 0.098, 0.016, 4.49, 0.026, '#756f66')
    box(0, level, d, 0.77, 0.12, 0.97, '#443a35')
    box(0, level + 0.19, d + 0.68, 0.53, 0.77, 0.37, '#273133')
    box(0, level + 0.94, d + 0.68, 0.57, 0.06, 0.421, '#61615c')
  }
  downStairs(h)
  bench(-0.15, 8.82, 2.8, -1)
  bench(0.13, -8.97, 2.72, 1)
  for (const s of sides) {
    mirror(0.9 * s, (half - 1.52) * s, s)
    sign('name', s * 0.54, 3.23, s * 17.94, 2.04, 0.41, s, false, 4.81)
    sign('lines', s * 0.5, 3.96, -s * 5.74, 2.15, 0.57, s, false, 4.81)
    sign('led', s * 0.51, 3.67, s * 11.23, 2.12, 0.71, s, false, 4.82)
  }
  const cap = gap / 2 + 2.86
  // Transition back into the tunnel box without capping the driver's track.
  for (const d of [-half, half]) {
    const mid = (north + cap) / 2
    const inside = d - Math.sign(d) * 0.13
    box(mid, -0.19, d, north - cap, 5.82, 0.24, '#887a69', 0.61)
    g.quad(
      at(cap, -0.19, inside),
      at(north, -0.19, inside),
      at(north, 5.42, inside),
      at(cap, 5.42, inside),
      '#b2a495',
      0.32,
      0.69,
      'cement',
    )
    for (const x of [cap + 0.13, 7.36, north - 0.15]) box(x, -0.16, inside, 0.21, 5.59, 0.27, pier, 0.68)
    box(mid, 4.14, inside, north - cap, 0.24, 0.39, '#534a44')
    box(8.82, 4.1, inside, 2.38, 0.055, 0.46, '#fff2cd')
    box(south - 0.18, -0.21, d, 0.57, 5.75, 0.33, '#433c39')
    box((north + south) / 2, 5.41, d, north - south, 0.27, 0.33, '#463f3e')
  }
}

function downStairs({ g, place, box, deck }: Hall) {
  const guard = '#9a9084'
  deck(-0.75, 0.75, -0.123, -6, 4, '#1c2028')
  for (let i = 0; i < 8; i++) {
    box(0, level - 0.153 * i - 0.15, 3.82 - 0.32 * i, 1.25, 0.15, 0.33, '#6e7174')
    box(0, level - 0.153 * i, 3.96 - 0.32 * i, 1.22, 0.008, 0.037, '#ceba79')
  }
  for (const s of sides) {
    const x = s * 0.68
    box(x, -0.11, -1, 0.15, 1.93, 10.06, guard)
    box(x, 1.82, -1, 0.175, 0.04, 10.08, '#cfbda5')
    g.beam(place(4), place(1, 0), x - s * 0.111, 1.4, 0.103, 0.083, silver)
    const lower = place(-0.38, 0, -1.25)
    g.beam(place(2.06), lower, x - s * 0.23, 1.54, 0.131, 0.091, '#20242c')
    box(x - s * 0.19, level, 3.51, 0.2, 0.66, 1.09, silver)
    box(x - s * 0.19, level + 0.19, 4.072, 0.141, 0.086, 0.041, '#70b5d7')
  }
  box(0, level, -5.95, 1.48, 1.04, 0.17, guard)
}
