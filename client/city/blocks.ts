import earcut from 'earcut'
import { hipRoof } from './hipRoof'
import { Batch } from './batch'
import { dimensions, seedAt, type Feature, type Crossing } from './plan'
import { place, point, type Vec } from './space'
import { architecture, walls, awning } from './architecture'

export function surface(g: Batch, path: number[], h: number, color: string) {
  const ids = earcut(path)
  const v = (i: number): Vec => [path[2 * i], h, path[2 * i + 1]]
  for (let i = 0; i < ids.length; i += 3) g.triangle(v(ids[i]), v(ids[i + 1]), v(ids[i + 2]), color)
}

type RoofPoint = { x: number; z: number; u: number }

function cut(a: RoofPoint, b: RoofPoint, u: number): RoofPoint {
  const t = (u - a.u) / (b.u - a.u)
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, u }
}

function halfPlane(polygon: RoofPoint[], limit: number, sign: number) {
  const kept: RoofPoint[] = []
  let prev = polygon[polygon.length - 1]
  for (const p of polygon) {
    if ((p.u - limit) * (prev.u - limit) < 0) kept.push(cut(prev, p, limit))
    if ((p.u - limit) * sign >= 0) kept.push(p)
    prev = p
  }
  return kept
}

// Clip the roof by slope rather than replacing an irregular footprint with
// a rectangle. Cutting the same outline on the walls closes every gable.
export function roofTop(
  g: Batch,
  path: number[],
  shape: ReturnType<typeof dimensions>,
  roof: string,
  wall: string,
) {
  const { h, rise, angle, bays } = shape
  if (!rise) return surface(g, path, h, roof)
  const dx = Math.cos((angle * Math.PI) / 180),
    dz = Math.sin((angle * Math.PI) / 180)
  if (shape.hip > 0 && bays === 1 && hipRoof(g, path, shape, dx, dz, roof, wall)) return
  let min = Infinity,
    max = -Infinity
  const ring: RoofPoint[] = []
  for (let i = 0; i < path.length; i += 2) {
    const x = path[i],
      z = path[i + 1],
      u = x * dx + z * dz
    ring.push({ x, z, u })
    min = Math.min(min, u)
    max = Math.max(max, u)
  }
  if (max - min < 0.1) return surface(g, path, h, roof)
  for (const p of ring) p.u = ((p.u - min) * 2 * bays) / (max - min)
  const base = (p: RoofPoint): Vec => [p.x, h, p.z]
  const top = (p: RoofPoint): Vec => [p.x, h + rise * (1 - Math.abs(1 - (p.u % 2))), p.z]
  for (let i = 0; i < ring.length; i++) {
    let a = ring[i],
      b = ring[(i + 1) % ring.length]
    if (a.u > b.u) [a, b] = [b, a]
    const first = Math.floor(a.u) + 1,
      end = Math.max(first, Math.ceil(b.u))
    for (let n = first; n <= end; n++) {
      const c = n < b.u ? cut(a, b, n) : b
      const from = top(a),
        to = top(c)
      if (from[1] > h + 0.02 || to[1] > h + 0.02) g.quad(base(a), base(c), to, from, wall, 0.72, 0.91)
      a = c
    }
  }
  const light = (dx * 0.7 + dz * 0.7) * 0.22
  for (let n = 0; n < 2 * bays; n++) {
    const span = halfPlane(halfPlane(ring, n, 1), n + 1, -1)
    if (span.length < 3) continue
    const shade = 0.91 + (n % 2 ? light : -light)
    const points = span.map(top)
    if (points.length === 3) g.triangle(points[0], points[1], points[2], roof, shade)
    else {
      const ids = earcut(span.flatMap((p) => [p.x, p.z]))
      for (let i = 0; i < ids.length; i += 3)
        g.triangle(points[ids[i]], points[ids[i + 1]], points[ids[i + 2]], roof, shade)
    }
  }
}

const autumn = [
  '#76be77',
  '#70c693',
  '#69bc80',
  '#96c96c',
  '#57b382',
  '#a5d474',
  '#86be63',
  '#75bc88',
  '#e5ad59',
]
export function tree(g: Batch, x: number, z: number, detail = true, ground = -0.36) {
  const seed = seedAt(x, z),
    f = place(x, z, seed % 25, ground)
  const h = 5.8 + (seed % 7) * 0.69,
    r = h * (0.34 + (seed % 5) * 0.023)
  const shade = autumn[seed % autumn.length]
  if (!detail) {
    // At network scale a compact crown takes the place of fine branches.
    g.lathe(
      f,
      [
        [0.13, r * 0.26, 0.48],
        [h * 0.6, r],
        [h, 0, 1.42],
      ],
      shade,
      5,
    )
    return
  }
  g.box(f, 0, -0.08, 0, 0.4, h * 0.58, 0.4, '#896349')
  const steps = 8
  const p = (j: number, w: number, y: number): Vec =>
    point(
      f,
      Math.sin((j * 2 * Math.PI) / steps) * r * w,
      h * y,
      Math.cos((j * 2 * Math.PI) / steps) * r * w,
    )
  for (let i = 0; i < steps; i++) {
    const a = (2 * Math.PI * (i + 0.5)) / steps
    const light = 0.76 + 0.29 * Math.cos(a + 0.92)
    const disk = (j: number): Vec => [
      x + 1.5 + r * 1.1 * Math.sin((j * 2 * Math.PI) / steps),
      ground + 0.018,
      z - 1 + r * 0.9 * Math.cos((j * 2 * Math.PI) / steps),
    ]
    g.triangle(
      disk(i),
      disk(i + 1),
      [x, ground + 0.018, z],
      ground < 0 ? '#84a366' : '#8bc395',
      0.9,
      0.45,
    )
    g.quad(
      p(i, 0.4, 0.23),
      p(i + 1, 0.4, 0.23),
      p(i + 1, 1, 0.52),
      p(i, 1, 0.52),
      shade,
      0.32,
      light * 0.74,
    )
    g.quad(
      p(i, 1, 0.52),
      p(i + 1, 1, 0.52),
      p(i + 1, 0.73, 0.85),
      p(i, 0.73, 0.85),
      shade,
      light * 0.64,
      light * 1.17,
    )
    g.triangle(p(i, 0.73, 0.85), p(i + 1, 0.73, 0.85), p(0, 0, 1.02), shade, light * 0.7 + 0.46, 1.34)
  }
}

export function crossing(g: Batch, [x, z, bearing, width]: Crossing, y: number) {
  const f = place(x, z, bearing, y)
  const n = Math.floor(width / 1.05)
  for (let i = 0; i < n; i++) {
    const a = (i - (n - 1) / 2) * 1.05
    g.quad(
      point(f, a - 0.27, 0, -1.7),
      point(f, a + 0.27, 0, -1.7),
      point(f, a + 0.27, 0, 1.7),
      point(f, a - 0.27, 0, 1.7),
      '#fffdf3',
    )
  }
}

export function facadeCell(width: number, h: number) {
  if (width < 2.1 || h < 2.7) return 0
  const u = width < 4.92 ? 0 : width < 8.24 ? 1 : width < 15 ? 2 : width < 29 ? 3 : 4
  return Math.min(24, 1 + u + (h < 4.8 ? 15 : h < 9 ? 0 : h < 14 ? 5 : h < 23 ? 10 : 20))
}
export function townHouse(g: Batch, feature: Feature, detail = true) {
  const path = feature[2],
    seed = seedAt(path[0], path[1])
  const shape = dimensions(feature, seed, detail)
  const { h } = shape
  const { front, factory, office, shop, accent, wall, roof } = architecture(feature, seed, true)
  walls(path, front, (side) => {
    const { at: p, length, light } = side
    const windows = factory || (side.end && !office && length < 18) ? 0 : facadeCell(length, h)
    g.quad(p(0, 0), p(1, 0), p(1, h), p(0, h), wall, light * 0.65, light * 1.06, windows)
    if (!detail) return
    if (shop && side.front) awning(g, side, Math.min(3.21, h - 0.38), accent)
    if (factory && length > 7) {
      g.quad(
        p(0, h * 0.65, 0.12),
        p(1, h * 0.65, 0.12),
        p(1, h * 0.82, 0.12),
        p(0, h * 0.82, 0.12),
        '#7a92a4',
        0.66,
        1.18,
      )
      for (let d = 0; d < length - 1; d += 8)
        g.quad(
          p(d / length, 0, 0.2),
          p((d + 0.44) / length, 0, 0.2),
          p((d + 0.44) / length, h, 0.2),
          p(d / length, h, 0.2),
          '#af8f82',
        )
    }
  })
  roofTop(g, path, shape, roof, wall)
}
