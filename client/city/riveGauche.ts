import { placeVerte } from './access'
import type { Batch } from './batch'
import { surface } from './blocks'
import { letters } from './entrances'
import { blocksPath, offset, point, type Frame, type Clearance } from './space'

const stone = '#bfa395'
const dark = '#223444'
const gilded = '#f2cc75'

// Local x goes across the square towards Rue de Marchienne. OSM way
// 1416807007 includes the long return on Rue Puissant d'Agimont. Keep its
// setbacks so neither the side street nor the neighbouring tower is closed.
function volume(g: Batch, f: Frame) {
  const outline = [
    [0, 7.6],
    [63, 7.6],
    [61, 50.8],
    [14, 47.6],
    [9, 41.9],
    [-12, 60.8],
    [-31.4, 52.9],
    [-47.6, 35.4],
    [-57, 34.3],
    [-62, 35.3],
    [-68, 48],
    [-107.5, 36.1],
    [-120.4, 73.2],
    [-115.9, 89.6],
    [-161.6, 102.5],
    [-163, 96],
    [-130.5, -20.9],
    [0, 5],
  ]
  const edges = outline.map(([x, z]) => offset(f, x, 0, z))
  const roof = 20.7
  for (let i = 0; i < edges.length; i++) {
    const a = edges[i],
      b = edges[(i + 1) % edges.length]
    g.strip(a, b, 0, 0, 0, roof, stone, 0.55, 0.99)
    if (i === edges.length - 2) {
      const n = 24
      for (let j = 0; j < n; j++) {
        const x = -129 + j * 5.31
        const at = (d: number, h: number) => point(f, x + d, h, 4.92 + (x + d) * 0.1985)
        g.quad(at(0, 0), at(4.62, 0), at(4.62, 4.4), at(0, 4.4), '#608394', 0.44, 1.14, 'store')
      }
    }
  }
  surface(
    g,
    edges.flatMap((v) => [v.x, v.z]),
    roof,
    '#d7c8b7',
  )
  // Roof lights above the arcade.
  for (const z of [16, 28, 40]) {
    g.box(f, 32, roof, z, 44, 0.65, 7.2, '#829fab')
    for (let i = 0; i < 6; i++)
      g.box(f, 11 + i * 8.4, roof + 0.65, z, 0.32, 0.18, 7.35, '#f1eada', 1, true)
  }
}

function atrium(g: Batch, f: Frame) {
  const mullion = '#35505c'
  const glass = ['#73aab9', '#8bb7c8', '#6e9ead', '#7ba8bf', '#6fa4b6']
  const panel = (x: number, v: number, u: number, w: number, count: number) => {
    const at = (s: number, y: number, d = 0) =>
      point(f, x + ((u - x) * s) / count, y, v + ((w - v) * s) / count + d)
    for (let i = 0; i < count; i++) {
      const colour = glass[(i * 3 + Math.floor(i / 4)) % glass.length]
      // Lower panes reflect the masonry opposite, the upper ones the sky.
      for (const [low, high, tint, above] of [
        [4.25, 8.4, 0.33, 0.68],
        [8.4, 12, 0.78, 1.09],
        [12, 16, 1.08, 1.48],
      ]) {
        g.quad(at(i, low), at(i + 1, low), at(i + 1, high), at(i, high), colour, tint, above)
      }
      const skyline = 8 + Math.sin(i * 3.3) * 1.3
      g.quad(
        at(i, 6, -0.05),
        at(i + 0.99, 6, -0.05),
        at(i + 0.99, skyline, -0.05),
        at(i, skyline + 0.4, -0.05),
        '#588492',
        0.69,
        1.11,
      )
      g.quad(
        at(i, 4.24, -0.09),
        at(i + 0.045, 4.24, -0.09),
        at(i + 0.045, 16, -0.09),
        at(i, 16, -0.09),
        mullion,
      )
    }
    for (const y of [4.25, 8.4, 12, 16])
      g.quad(
        at(0, y, -0.1),
        at(count, y, -0.1),
        at(count, y + 0.077, -0.1),
        at(0, y + 0.077, -0.1),
        mullion,
      )
    g.quad(at(0, 16.08), at(count, 16.08), at(count, 16.08, 6), at(0, 16.08, 6), '#abc4ce')
    g.quad(at(0, 4.24), at(count, 4.24), at(count, 4.24, 6.8), at(0, 4.24, 6.8), '#44606a')
  }
  panel(12, 5.75, 48.5, 0.46, 18)
  panel(48.5, 0.46, 57.8, 5.75, 5)
  // A sloping edge and deep recess leave a walkable passage under the corner.
  for (const x of [18, 27, 36, 45, 56]) g.box(f, x, 0, 5.9, 0.31, 4.23, 0.31, '#334756', 1, true)
  for (let i = 0; i < 12; i++) {
    const x = 12 + i * 2.7
    g.box(f, x + 1.35, 0, 6.71, 2.64, 4.2, 0.17, '#638294', 1, true)
  }
  g.box(f, 50.85, 0, 7.02, 13.2, 4.18, 0.48, dark)
  for (const x of [45.7, 48.6, 51.5, 54.4]) {
    for (const s of [-1, 1]) {
      g.box(f, x + s * 0.682, 0.075, 6.65, 1.29, 2.45, 0.11, '#739caf', 1.22, true)
      g.box(f, x + s * 0.682, 1.06, 6.56, 1.26, 0.094, 0.056, '#f4d276', 1, true)
      g.box(f, x + s * 0.18, 0.58, 6.52, 0.044, 1.02, 0.08, '#f4ebde', 1, true)
    }
    g.box(f, x, 2.6, 6.65, 2.18, 0.065, 0.09, '#ffe7b0', 1.34, true)
  }
  // The lower sign stays legible from the footway on a narrow phone.
  g.box(f, 50.05, 2.73, 6.41, 12.8, 0.69, 0.88, '#243240')
  letters(g, offset(f, 50.05, 2.91, 5.92), 'RIVE GAUCHE', 2.68, 0.303, '#fff9e8', 0.021)
  // The escalator is visible diagonally through the side glazing.
  const a = point(f, 12, 0.18, 5.43)
  const b = point(f, 34, 4.49, 2.46)
  g.rod(a, b, 0.12, '#b3c9cf', 5)
}

function forecourt(g: Batch, f: Frame, path?: Clearance) {
  const p = (u: number, z: number) => point(f, u, 0.093, z)
  for (let j = 0; j < 42; j++) {
    const x = -2 + j * 1.76
    const end = x + 1.76
    g.quad(p(x, -69), p(end, -69), p(end, 6), p(x, 6), j % 2 ? '#e7e0d4' : '#c3c0bb', 0.86, 1)
  }
  // Low tapered seats on the east edge of the square.
  for (const x of [6, 11, 16, 21, 26, 31, 37, 43, 49, 55, 61, 67]) {
    if (blocksPath(path, f, x, -54)) continue
    const seat = offset(f, x, 0, -54)
    g.lathe(
      seat,
      [
        [0.1, 0.6, 0.77],
        [0.54, 0.87],
        [0.585, 0.86, 1.15],
        [0.585, 0],
      ],
      '#eee8df',
      4,
    )
  }
}

export function riveGauche(g: Batch, block: Frame, path?: Clearance) {
  const f = placeVerte(block)
  volume(g, f)
  forecourt(g, f, path)
  // Stone piers either side of the glass corner, set back from the footway.
  g.box(f, 6, 0, 6.1, 12, 17.5, 3.1, stone)
  g.box(f, 60.45, 0, 6.25, 5.1, 22.75, 2.8, stone)
  g.box(f, 57.32, 16.17, 6.25, 8.6, 6.6, 2.98, stone)
  g.box(f, 32.5, 16.17, 6.37, 41, 1.3, 2.51, stone)
  g.box(f, 26.5, 17.47, 6.58, 53, 5.1, 2.05, '#495f69')
  for (let i = 0; i < 44; i++) {
    const x = 0.58 + i * 1.22
    const depth = 0.85 + 1.2 * Math.sin((i / 44) * Math.PI)
    g.box(f, x, 17.49, 5.62 - depth / 2, 0.27, 5.25, depth, gilded, 1.25, true)
  }
  g.box(f, 26.5, 19.65, 5.29, 53, 0.13, 0.25, '#b2894b')
  letters(g, offset(f, 57.96, 20.31, 4.64), 'RIVE GAUCHE', 9.4, 1.08, '#fff9e7', 0.085)
  atrium(g, f)
}
