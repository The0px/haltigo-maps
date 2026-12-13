import surveyed from '../../data/rails.json'
import { clamp, track } from '../../shared/geo'
import type { Coord } from '../../shared/types'
import type { Batch } from './batch'
import { seedAt } from './plan'
import { coordinates, location, offset, place, point, type Frame } from './space'

export const upperDeck = 13.8
const mouth = place(-651.18, -408.93, -73.4, upperDeck - 0.13)
const steel = '#465160',
  sides = [-1, 1]
export function atPigesMouth(f: Frame) {
  return Math.hypot(f.x - mouth.x, f.z - mouth.z) < 7
}
// Avoid a railing or a mast across either route at the turnout.
export function openJunction(f: Frame, edge: number) {
  if (f.x < -643 || f.x > -593 || f.z < -428 || f.z > -387 || f.y < 12) return false
  const p = offset(f, edge)
  const x = p.x + 607,
    z = p.z + 398
  return x < 7 && z < 4 + 0.29 * x && z > -25 && x > -31
}

const leaves = ['#5f905f', '#859b4e', '#588367', '#729951', '#57844a', '#73a577', '#a5ab55']
function foliage(g: Batch, x: number, y: number, z: number, radius: number) {
  const seed = seedAt(Math.round(x), Math.round(z))
  const r = radius * (0.87 + 0.045 * (seed % 7))
  const f = place(x, z, seed % 75, y)
  const h = r * (1.34 + 0.096 * (seed % 9))
  g.lathe(
    f,
    [
      [-0.56, r * 0.42, 0.4],
      [h * 0.36, r, 0.61],
      [h * 0.82, r * 0.73, 0.96],
      [h, 0, 1.33],
    ],
    leaves[seed % leaves.length],
    7,
  )
}

// Both apertures share the same world location when the camera reverses.
// The M2 is open all the way through. In the other views the shaded
// recesses substitute for the part of the tunnel that isn't loaded.
function tunnel(g: Batch, through: boolean) {
  const stone = '#9c9993',
    f = mouth,
    w = 7.17
  const p = (x: number, y: number, d: number) => point(f, x, y, d)
  const block = (x: number, y: number, d: number, a: number, h: number, b: number, c: string) =>
    g.box(f, x, y, d, a, h, b, c, 1, true)
  block(0, -0.28, 1, 0.57, 6, 2.52, '#848384')
  if (!through) block(0, -0.45, 6.78, 0.59, 6, 9.45, '#282d37')
  block(0, 5.55, 1.35, 2 * w + 2, 1.48, 3.54, stone)
  block(0, 6.99, 1, 2 * w + 2.42, 0.23, 3.08, '#bdbbb2')
  block(0, 7.21, 0, 2 * w, 0.85, 0.155, '#727a72')
  block(0, 8.35, 0, 2 * w, 0.081, 0.082, steel)
  for (let i = -6; i <= 6; i++) block((i * w) / 6, 7.18, 0, 0.068, 1.22, 0.076, '#acb8b2')
  for (const s of sides) {
    const x = s * (w + 0.46)
    block(x, -0.3, 1, 0.99, 5.92, 3, stone)
    block(s * 3.77, 5.41, -0.49, 6.84, 0.17, 0.22, '#535358')
    g.quad(
      p(x, -0.42, -0.33),
      p(x, -0.42, -9.6),
      p(x, 1.16, -9.6),
      p(x, 6.51, -0.33),
      stone,
      0.5,
      0.92,
      'cement',
    )
    block(x, -0.4, -5.27, 0.42, 1.43, 10.57, '#acaaa5')
    block(x, -0.35, -11.4, 0.21, 6.72, 0.23, steel)
    if (!through) {
      block(s * 3.74, -0.45, 11.38, 7.01, 6, 0.22, '#171c27')
      block(s * 7.1, -0.28, 5.82, 0.33, 5.96, 11.7, '#363844')
      block(s * 3.74, 5.56, 5.72, 7.4, 0.28, 11.6, '#161b25')
      block(s * 3.74, -0.43, 5.72, 7.4, 0.12, 11.6, '#2c3037')
      for (const q of sides) {
        const x = s * 4.29 + q * 0.5
        g.quad(
          p(x - 0.08, 0.165, 0),
          p(x + 0.08, 0.165, 0),
          p(x + 0.08, 0.123, 11.5),
          p(x - 0.08, 0.123, 11.5),
          '#999b9b',
          0.92,
          0.17,
        )
      }
    }
  }
  block(0, 6.17, -11.4, 15.77, 0.27, 0.25, steel)
  // Match the viaduct's height with a wooded embankment. The back
  // slope must stay above the M2 when the interior is being drawn.
  const skirt = -f.y - 0.34
  g.quad(p(-8, skirt, 0), p(8, skirt, 0), p(8, -0.25, 0), p(-8, -0.25, 0), '#716d64')
  for (const s of sides) {
    // Anchor both rows of shrubs to the bank, even on the steep side
    // facing the viaduct. Each root sits on the seam of two strips.
    const slope = (u: number, v: number) => {
      const foot = 7.9 + 33.1 * u
      const top = 7.9 + 28.1 * u
      return p(
        s * (foot + v * (top - foot)),
        skirt + v * (7.15 - 3.65 * u - skirt),
        -7 * u + v * (0.62 + 10.38 * u),
      )
    }
    for (let k = 1; k <= 9; k++) {
      const a = (k - 1) / 9,
        b = k / 9
      g.quad(slope(a, 0), slope(b, 0), slope(b, 1), slope(a, 1), '#688258', 0.53, 0.92)
      if (k === 9) break
      const [x, y, z] = slope(b, 0.89 + 0.032 * (k % 3))
      foliage(g, x, y, z, 3.54)
      const [u, v, w] = slope(b, 0.53 + 0.053 * ((k + s) % 4))
      foliage(g, u, v, w, 3.17)
    }
    g.quad(
      p(s * 7.9, skirt, 0),
      p(s * 7.9, 7.15, 0.62),
      p(s * 7.9, 1.08, -9.57),
      p(s * 7.9, skirt, -9.57),
      '#827f75',
      0.58,
      0.91,
    )
  }
  const ridge = [
    [0.48, 7.09, 8],
    [6, 9.12, 35],
    [23, 16.3, 44],
    [49, 23.7, 62],
    [77, 21.87, 57],
    [113, through ? 14 : skirt, 36],
  ]
  const vertex = (i: number, u: number) => {
    const [d, y, r] = ridge[i]
    return p(r * u, y - 4.8 * u * u * (i === 0 ? 0 : 1), d)
  }
  for (let i = 1; i < ridge.length; i++) {
    for (let j = -4; j < 4; j++) {
      const a = j / 4,
        b = (j + 1) / 4
      g.quad(vertex(i - 1, a), vertex(i - 1, b), vertex(i, b), vertex(i, a), '#78a462', 0.55, 0.91)
      // Set the first hedge behind the parapet so its base stays hidden.
      const u = (j + 0.42) / 4
      const [x, y, z] = i === 1 ? p(10 * u, 7.24, 3.8) : vertex(i - 1, u)
      foliage(g, x, y, z, i > 1 ? 4.7 : 2.69)
    }
    for (const s of sides) {
      const a = vertex(i - 1, s),
        b = vertex(i, s)
      g.quad(a, b, [b[0] + s * 21, skirt, b[2]], [a[0] + s * 21, skirt, a[2]], '#76995c', 0.84, 0.46)
    }
  }
}

// Extract the two tracks of the other line from the same OSM survey as
// the moving tram. The local station section never draws its own rails twice.
function arms(line: 'M2' | 'M3') {
  return surveyed
    .filter((r) => r.line === line)
    .map((r) => {
      const route = r.coords as Coord[]
      const reverse = line === 'M3' ? route[0][1] > route.at(-1)![1] : route[0][0] < route.at(-1)![0]
      const path = track(reverse ? route.toReversed() : route)
      const start = path.project(coordinates({ x: -603.5, z: -396.6 })).offset
      const end = line === 'M2' ? path.project(coordinates(mouth)).offset + 1.6 : start + 330
      return track(path.slice(start, end))
    })
}
const guides = new Map<string, ReturnType<typeof arms>>()
function branch(g: Batch, line: 'M2' | 'M3', map: boolean) {
  let pair = guides.get(line)
  if (!pair) guides.set(line, (pair = arms(line)))
  const [outside, inside] = pair
  if (!outside || !inside) return
  const length = outside.total
  const pairAt = (d: number) => {
    const a = outside.at(d)
    const projected = inside.project(a)
    const u = clamp((d - 16) / (length - 16), 0, 1)
    const y =
      line === 'M2'
        ? upperDeck + ((mouth.y - upperDeck) * d) / length
        : upperDeck * (1 - u * u * (3 - 2 * u))
    const at = (p: Coord, bearing: number) => {
      const [x, z] = location(p)
      return place(x, z, bearing, y)
    }
    return [at(a, outside.bearingAt(d, 3)), at(projected.point, inside.bearingAt(projected.offset, 3))]
  }
  let prev = pairAt(0)
  for (let d = 0; d < length; d += 3) {
    const next = pairAt(Math.min(d + 3, length))
    const [a, b] = prev,
      [c, e] = next
    const level = map ? -0.21 : -0.176
    g.quad(
      point(a, -2.36, level),
      point(b, 2.36, level),
      point(e, 2.36, level),
      point(c, -2.36, level),
      '#918776',
      0.87,
      1,
      'ballast',
    )
    for (let i = 0; i < 2; i++) {
      const p = prev[i],
        q = next[i]
      for (const x of [-0.5, 0.5]) {
        g.strip(p, q, x - 0.115, 0.012, x + 0.115, 0.012, '#644e42')
        g.strip(p, q, x - 0.066, 0.103, x + 0.066, 0.103, '#dedede')
      }
      if (!map) {
        g.strip(p, q, -0.016, 4.92, 0.016, 4.95, steel)
        if (d < 48)
          for (let k = 0; k < 4; k++) {
            const tie = offset(p, 0, 0, k * 0.75)
            g.strip(tie, offset(tie, 0, 0, 0.24), -1.11, -0.051, 1.11, -0.051, '#8e8176')
          }
      }
      const x = i === 0 ? -2.28 : 2.28
      if (d > (line === 'M2' ? (i ? 31 : 4) : i ? 16 : 37)) {
        g.strip(p, q, x, -0.96, x, 0.27, '#939289', 0.56, 1)
        g.beam(p, q, x, 1.03, 0.095, 0.102, steel)
        if (d % 6 === 0) g.box(p, x, 0.15, 0, 0.106, 0.9, 0.09, steel, 1, true)
        if (d % 24 === 0) {
          g.box(p, x, 0, 0, 0.169, 5.93, 0.185, steel, 1, true)
          g.box(p, x * 0.48, 5.82, 0, 2.86, 0.119, 0.1, steel, 1, true)
        }
      }
    }
    if (d > 24 && d % 24 === 0 && a.y > 1.3) g.box(a, 2, -a.y, 0, 2.51, a.y - 0.22, 1.81, '#9b9b93')
    prev = next
  }
}

export function pigesJunction(g: Batch, view: 'M2' | 'M3' | 'map') {
  tunnel(g, view === 'M2')
  branch(g, view === 'M3' ? 'M2' : 'M3', view === 'map')
}
