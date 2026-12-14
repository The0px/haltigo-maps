import { waterlooAccess } from './access'
import type { Batch } from './batch'
import { surface } from './blocks'
import { blocksPath, offset, place, point, type Clearance, type Frame } from './space'

const blue = '#244789',
  silver = '#bbc6cb',
  dark = '#242f40',
  porcelain = '#f6f7f2'
const sides = [-1, 1]

// A few strokes, in a 6 × 8 grid, are sufficient at street scale.
// Each inscription goes into the building mesh, with no textures or DOM labels.
const strokes: Record<string, string[]> = {
  ' ': [],
  A: ['003860', '1353'],
  C: ['671806021061'],
  G: ['6718060210606434'],
  H: ['0800', '6860', '0464'],
  U: ['080210506268'],
  V: ['083068'],
  E: ['68080060', '0454'],
  I: ['3830'],
  L: ['080060'],
  O: ['100206185866625010'],
  P: ['00085867655404'],
  R: ['00085867655404', '3460'],
  S: ['68180705045463611000'],
  T: ['0868', '3830'],
  W: ['0810355068'],
}
export function letters(
  g: Batch,
  f: Frame,
  word: string,
  span: number,
  h: number,
  ink: string,
  thick: number,
) {
  const pitch = span / word.length
  for (const [index, c] of [...word].entries()) {
    const x = (index + 0.5 - word.length / 2) * pitch
    for (const path of strokes[c]) {
      const at = (i: number) =>
        point(f, x + ((Number(path[i]) - 3) * pitch) / 8, (Number(path[i + 1]) * h) / 8)
      for (let j = 2; j < path.length; j += 2) g.rod(at(j - 2), at(j), thick, ink, 4)
    }
  }
}

export function metroSymbol(g: Batch, f: Frame, w: number, colour = porcelain) {
  for (const s of sides) {
    const p = (x: number, y: number) => point(f, x * s * w, y * w)
    g.quad(p(0, -0.125), p(0.23, 0.26), p(0.396, 0.26), p(0.15, -0.125), colour)
    g.quad(p(0.5, -0.27), p(0.5, 0.26), p(0.38, 0.26), p(0.38, -0.27), colour)
    g.quad(p(0.38, 0.26), p(0.38, -0.27), p(0.25, -0.27), p(0.25, 0.029), colour)
  }
}

function descent(g: Batch, f: Frame, w: number, len: number, stairs: boolean) {
  const metal = '#97a5b1'
  g.box(f, 0, 0.071, len / 2, w, 0.047, len, '#192232')
  for (let i = 0; i < 9; i++) {
    const c = stairs ? '#aab0b4' : '#717883'
    g.box(f, 0, 0.118, 0.12 + i * 0.26, w - 0.15, 0.032, 0.205, c, (1 - i / 10) ** 2)
  }
  for (const s of sides) {
    const x = s * (w / 2 - 0.083)
    const head = offset(f, 0, 0, 0.32),
      foot = offset(f, 0, -0.96, 2.4)
    if (!stairs) {
      g.box(f, x, 0.12, -0.07, 0.19, 0.76, 0.93, metal)
      g.box(f, x, 0.88, -0.08, 0.21, 0.091, 0.96, dark)
      g.beam(head, foot, x, 0.12, 0.19, 0.76, metal)
      g.beam(head, foot, x, 0.88, 0.21, 0.091, dark)
      g.box(f, x, 0.57, -0.549, 0.117, 0.11, 0.025, '#42c894')
    } else {
      g.box(f, x, 0.11, 0.32, 0.067, 0.9, 0.084, silver)
      g.beam(head, foot, x, 1, 0.072, 0.089, silver)
    }
  }
}

function pavilion(g: Batch, { at: f, width, length }: (typeof waterlooAccess)[number]) {
  const w = width / 2,
    l = length / 2
  const concrete = '#b5ac99',
    orange = '#bf5937'
  const front = offset(f, 0, 0, -l)
  g.box(f, 0.59, 0.017, -0.41, width + 0.95, 0.048, length + 1.6, '#a8b2bc')
  g.box(f, 0, 0.065, 0, width, 0.05, length, '#444a55')
  if (length > 8) {
    for (const s of sides)
      descent(g, offset(front, (s * (w - 0.43)) / 2, 0, 0.78), w - 0.46, length - 1, false)
  } else descent(g, offset(front, 0, 0, 0.7), width - 0.64, length - 1, true)

  for (const s of sides) {
    const x = s * (w - 0.11)
    g.box(f, x, 0, 0, 0.19, 0.94, length - 0.58, silver)
    g.box(f, x, 0.94, 0, 0.126, 1.35, length - 0.58, '#7292ac')
    g.box(f, x, 2.28, 0, 0.234, 0.24, length, orange)
    g.box(f, x - s * 0.14, 2.26, 0, 0.08, 0.095, length - 0.6, '#fff0bb')
    g.box(f, x - s * 0.12, 0, -l + 0.185, 0.47, 2.47, 0.37, '#395884')
    g.box(f, x - s * 0.09, 0, l - 0.19, 0.39, 2.57, 0.38, concrete)
    for (let d = -l + 0.61; d < l; d += 1.36) {
      g.box(f, x, 0.92, d, 0.191, 1.39, 0.063, dark, 1, true)
      g.box(f, x - s * 0.15, 2.43, d, 0.08, 0.51, 0.057, dark, 1, true)
    }
    const p = (i: number, d: number) => {
      const angle = (Math.PI * i) / 10
      return point(f, s * (w - 0.79 + 0.79 * Math.cos(angle)), 2.51 + 0.79 * Math.sin(angle), d)
    }
    for (let i = 0; i < 5; i++) {
      const light = 0.56 + 0.12 * i
      g.quad(p(i, -l), p(i, l), p(i + 1, l), p(i + 1, -l), concrete, light, light + 0.11)
      g.triangle(p(i, l), p(i + 1, l), point(f, s * (w - 0.79), 2.51, l), concrete, 0.84)
    }
  }
  g.box(f, 0, 2.97, 0, width - 1.54, 0.33, length, concrete)
  g.box(f, 0, 0, l - 0.08, width - 0.59, 2.51, 0.1, '#7898ab')
  g.box(f, 0, 2.48, l - 0.18, width - 1.52, 0.68, 0.37, concrete)
  g.box(f, 0, 2.1, l + 0.1, 0.82, 1.61, 0.3, orange)
  g.box(f, 0, 3.3, 0, 0.59, 0.094, length, '#a9543c')
  g.box(f, 0, 2.34, -l + 0.11, width + 0.42, 1.15, 0.85, '#91a7bb')
  g.box(f, 0, 2.59, -l - 0.33, width + 0.27, 0.53, 0.066, porcelain, 1.21)
  g.box(f, -w + 0.46, 2.59, -l - 0.365, 1.18, 0.53, 0.04, blue)
  metroSymbol(g, offset(front, -w + 0.46, 2.85, -0.401), 0.85)
  letters(g, offset(front, 0.58, 2.72, -0.408), 'WATERLOO', width - 1.29, 0.279, blue, 0.027)
}

export function waterlooEntrances(g: Batch) {
  for (const access of waterlooAccess) pavilion(g, access)
}

// The bus loop is on top of the hall. Preserve the island, the two
// long platform kerbs and the footway to the eastern entrance.
function busStation(g: Batch, path?: Clearance) {
  const edge = '#e2dacf'
  surface(
    g,
    [
      -176.8, -335.5, -93.5, -323.9, -71.8, -320.5, -73.1, -313.5, -68.4, -312.5, -67.3, -293.9, -81,
      -290.5, -94, -288.9, -182.4, -298.6,
    ],
    0.025,
    '#b1b8c2',
  )
  surface(
    g,
    [
      -157.8, -321.4, -94.5, -311.5, -83.3, -305.5, -99, -298.4, -158.6, -306, -164.6, -311, -163.7,
      -317.2,
    ],
    0.062,
    '#dcd7cb',
  )
  surface(
    g,
    [
      -178, -302.5, -97.5, -292.1, -82.6, -298.9, -80, -296.6, -92.1, -287.7, -112.2, -287, -178.4,
      -295.9,
    ],
    0.072,
    '#e1dcd5',
  )
  const loop = place(-138.3, -293.5, 8)
  for (const s of [-1, 1]) {
    g.box(loop, 0, 0.07, 2.1 * s, 65, 0.105, 0.23, edge)
    g.box(loop, 0, 0.085, 1.31 * s, 65, 0.103, 0.172, '#f9f6ec')
  }
  for (const x of [-30, -17, -4, 9, 21]) {
    for (const z of [-1.12, 1.12])
      if (![x - 5, x - 3, x - 1].some((u) => blocksPath(path, loop, u, z)))
        g.box(loop, x - 3, 0.12, z, 3.92, 0.47, 0.54, '#8e928c')
    if (blocksPath(path, loop, x, 0)) continue
    g.box(loop, x, 0.12, 0, 0.135, 3.38, 0.14, dark, 1, true)
    g.box(loop, x + 0.26, 2.76, 0, 0.75, 0.73, 0.147, '#ffc540')
    g.box(loop, x + 0.26, 2.64, 0, 0.75, 0.132, 0.148, '#ad3b29')
    g.box(loop, x + 0.26, 1.17, 0, 0.51, 1.21, 0.084, '#566271')
    g.box(loop, x + 0.26, 1.27, -0.052, 0.424, 1.03, 0.026, porcelain)
  }
  for (let i = 0; i < 8; i++) {
    const x = -171 + 12 * i
    const f = place(x, -335 + 0.143 * (x + 171), 8)
    g.box(f, 0, 0, 0, 0.165, 6.1, 0.195, dark, 1, true)
    g.box(f, 0, 6.06, -0.861, 0.21, 0.23, 1.91, dark)
    g.box(f, 0, 6.02, -1.31, 0.2, 0.05, 1, porcelain)
    if (i === 7) break
    for (const y of [0.5, 1.06]) g.box(f, 6, y, 0, 12.2, 0.063, 0.071, '#58616c', 1, true)
  }
  for (let i = 0; i < 8; i++)
    g.box(place(-81.74, -299.7, 62), 0, 0.085, i * 0.91, 4.52, 0.012, 0.39, porcelain, 1, true)
}

export function palaisEntrance(g: Batch, f: Frame, path?: Clearance) {
  const steel = '#2a3644'
  const paving = '#c6bdb5'
  busStation(g, path)
  // Portal and stairs lie along the short approach, with an open colonnade
  // on the long side towards the bus platforms.
  g.box(f, 0, 0.013, 0, 18.9, 0.048, 27.1, paving)
  for (let i = -12; i <= 12; i++) g.box(f, 0, 0.061, i, 18.86, 0.006, 0.014, '#a8a299', 1, true)
  for (const s of sides) {
    g.box(f, s * 9.38, 0, 0, 0.18, 0.114, 27.18, '#dfdad4')
    for (let i = -4; i <= 4; i++)
      if (!blocksPath(path, f, s * 8.64, i * 3.1))
        g.box(f, s * 8.64, 0.07, i * 3.1, 0.105, 1.14, 0.105, steel, 1, true)
    for (const d of [-11.56, 9.84]) {
      const x = s * 8.83
      if (blocksPath(path, f, x, d)) continue
      g.box(f, x, 0, d, 0.154, 5.6, 0.145, steel, 1, true)
      g.box(f, x + s * 0.84, 5.52, d, 1.97, 0.115, 0.22, steel)
      g.box(f, x + s * 1.33, 5.491, d, 0.89, 0.036, 0.154, porcelain, 1.61)
    }
  }
  for (const x of [-5.66, 5.66]) {
    if (blocksPath(path, f, x, -8.51)) continue
    g.box(f, x, 0.07, -8.51, 0.49, 0.91, 0.49, steel)
    g.box(f, x, 0.92, -8.51, 0.51, 0.133, 0.51, '#647688')
    g.box(f, x, 1.055, -8.51, 0.38, 0.012, 0.38, '#1c2026')
  }
  g.box(f, 1, 0.062, 1, 14.2, 0.032, 20.8, '#9295a0')
  g.box(f, 0, 0.095, -9.66, 0.47, 0.029, 5.08, porcelain)
  g.box(f, 4.16, 0.093, -10.65, 7.88, 0.027, 0.47, porcelain)
  descent(g, offset(f, 0, 0, -7.2), 3.16, 15.95, true)
  for (const s of sides) {
    descent(g, offset(f, 2.41 * s, 0, -7.2), 1.52, 15.95, false)
    const x = 3.28 * s
    g.box(f, x, 0.07, 0.61, 0.22, 1.04, 16.92, silver)
    g.box(f, x, 1.11, 0.61, 0.253, 0.123, 16.92, steel)
    for (let i = 0; i <= 6; i++) {
      const d = -7.76 + i * 2.79
      g.box(f, x, 1.21, d, 0.116, 3.18, 0.116, steel, 1, true)
      if (i === 6) break
      for (let j = 1; j < 11; j++)
        g.box(f, x, 1.2, d + j * 0.253, 0.044, 3.26, 0.046, '#5d6b77', 1, true)
    }
    for (let i = 0; i < 6; i++) {
      const d = -10.31 + i * 4.12
      g.box(f, s * 6.86, 0.05, d, 0.16, 4.52, 0.17, steel, 1, true)
      g.box(f, s * 6.86, 0.06, d, 0.23, 0.17, 0.23, silver, 1, true)
    }
    g.box(f, 6.86 * s, 4.37, 0, 0.25, 0.49, 20.96, steel)
    g.box(f, 0, 4.37, s * 10.36, 13.8, 0.51, 0.22, steel)
    g.box(f, s * 3.23, 4.17, 0, 0.29, 0.26, 20.6, steel)
    for (const d of [-7.82, 0.64, 9.12]) g.box(f, x, 1.23, d, 0.18, 2.93, 0.19, steel, 1, true)
  }
  g.box(f, 0, 1.21, 8.94, 6.62, 3.19, 0.16, '#516979')
  g.box(f, 0, 0, 9.65, 6.79, 4.37, 1.66, '#c7c9c5')
  g.box(f, 5.21, 0.06, 8.83, 3.21, 4.34, 3.06, '#d7dcde')
  g.box(f, 5.21, 0.09, 7.27, 1.96, 2.59, 0.18, steel)
  g.box(f, 5.21, 0.09, 7.15, 1.72, 2.47, 0.09, '#93a9b5')
  g.box(f, 5.21, 0.1, 7.09, 0.043, 2.47, 0.048, steel)
  for (let i = 0; i < 6; i++) g.box(f, 0, 4.24, -10.31 + i * 4.12, 13.64, 0.24, 0.14, steel, 1, true)
  for (let i = 0; i < 65; i++)
    g.box(
      f,
      -6.69 + i * 0.209,
      4.48,
      0,
      0.143,
      0.103,
      20.58,
      i % 4 === 0 ? '#2d3946' : '#435060',
      1,
      true,
    )
  for (const x of [-2, 0, 2]) g.box(f, x, 4.17, 0.54, 0.12, 0.066, 17.2, '#fff8dc', 1.31)
  g.box(f, 0, 3.21, -7.83, 6.64, 0.98, 0.14, steel)
  metroSymbol(g, offset(f, 0, 3.72, -7.926), 1.29)
  const badge = offset(f, 3.43, 3.53, -6.3)
  g.box(f, 3.36, 3.04, -6.3, 0.082, 0.97, 2.13, steel)
  metroSymbol(g, { ...badge, cos: f.sin, sin: -f.cos }, 1.26)
  const side = offset(f, 6.86, 4.86, -8.22)
  letters(g, { ...side, cos: f.sin, sin: -f.cos }, 'PALAIS', 4.14, 1, '#1b2533', 0.065)
}
