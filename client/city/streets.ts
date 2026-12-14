import type { Batch } from './batch'
import type { Crossing, Parked, Feature, Kind } from './plan'
import { place, point, type Frame, type Vec } from './space'

const colours = ['#a64232', '#567f9f', '#e3e3da', '#a7aaaf', '#49697c', '#254664', '#dfc38d', '#c2c7ca']

export function parkedCar(g: Batch, [x, z, heading]: Parked, map = false, ground = map ? 0.09 : -0.296) {
  const f = place(x, z, heading, ground)
  const colour = colours[Math.round(Math.abs(x * 3 + z)) % colours.length]
  const rear = (x + z) % 3 ? 0.86 : 1.32
  const p = (u: number, y: number, d: number) => point(f, u, y, d)
  g.quad(
    p(-1, 0.03, -2.14),
    p(1, 0.03, -2.14),
    p(1, 0.03, 2.14),
    p(-1, 0.03, 2.14),
    '#636971',
    0.76,
    0.46,
  )
  g.box(f, 0, 0.172, 0, 1.71, 0.633, 4.01, colour)
  for (const s of [-1, 1]) {
    const end = s > 0 ? 1.18 : -1.71,
      top = s > 0 ? 0.48 : -rear
    g.quad(
      p(-0.821, 0.799, end),
      p(0.821, 0.799, end),
      p(0.675, 1.43, top),
      p(-0.675, 1.43, top),
      '#344658',
      0.61,
      1.44,
    )
    g.quad(
      p(s * 0.823, 0.79, -1.7),
      p(s * 0.823, 0.79, 1.18),
      p(s * 0.675, 1.43, 0.48),
      p(s * 0.675, 1.43, -rear),
      '#354a58',
      0.75,
      1.3,
    )
    if (!map)
      for (const d of [-1.25, 1.31]) {
        g.box(f, s * 0.816, 0, d, 0.156, 0.52, 0.56, '#36383e')
        g.box(f, s * 0.844, 0.104, d, 0.124, 0.296, 0.336, '#a8b2b1')
        g.box(
          f,
          s * 0.531,
          0.44,
          d < 0 ? -2.01 : 2.01,
          0.429,
          0.2,
          0.04,
          d < 0 ? '#ab422a' : '#ffeeb1',
          1.31,
        )
      }
  }
  g.quad(
    p(-0.68, 1.43, -rear),
    p(0.68, 1.43, -rear),
    p(0.68, 1.43, 0.48),
    p(-0.68, 1.43, 0.48),
    colour,
    1.18,
    1.42,
  )
}

export function lights(
  g: Batch,
  [x, z, bearing, width]: Crossing,
  blocked: (x: number, z: number) => boolean,
) {
  for (const s of [-1, 1]) {
    const f = place(x, z, bearing + (s === 1 ? 180 : 0), -0.27)
    const p = point(f, width * 0.5 + 1, 0, 2.19)
    if (blocked(p[0], p[2])) continue
    const lamp = place(p[0], p[2], bearing + (s === 1 ? 180 : 0), p[1])
    g.box(lamp, 0, 0, 0, 0.128, 3.54, 0.136, '#4e5661')
    for (let i = 0; i < 5; i++) g.box(lamp, 0, 0.31 + i * 0.414, 0, 0.131, 0.211, 0.144, '#e7e4da')
    g.box(lamp, 0, 2.276, -0.1, 0.474, 1.157, 0.279, '#20272d')
    for (let n = 0; n < 3; n++) {
      const y = 2.509 + n * 0.351
      g.box(lamp, 0, y + 0.105, -0.286, 0.331, 0.038, 0.194, '#2f3641')
      g.box(lamp, 0, y - 0.126, -0.238, 0.217, 0.227, 0.028, ['#325b54', '#765842', '#a34637'][n])
    }
  }
}

function highway(g: Batch, a: Frame, b: Frame, edge: boolean) {
  for (const s of [-1, 1]) {
    g.beam(a, b, s * 4.74, 7.19, 0.416, 0.91, '#b2b3b0')
    g.beam(a, b, s * 3.1, 6.52, 0.68, 1.15, '#bbbcbc')
    g.beam(a, b, s * 4.81, 8.35, 0.125, 0.129, '#69818e')
    g.strip(a, b, s * 4.09, 7.887, s * 4.22, 7.887, '#fff9ec')
    g.beam(a, b, s * 4.97, 7.71, 0.14, 0.212, '#d7c6a9')
  }
  g.beam(a, b, 0, 7.2, 9.52, 0.65, edge ? '#9ea2a0' : '#babaaf')
  g.strip(a, b, -4.58, 7.851, 4.58, 7.851, '#9197a0')
  g.strip(a, b, -0.061, 7.871, 0.061, 7.871, '#f9f7ef')
}

// These structures are independent of the tracked tram. Skip supports
// near rails, including where a road crosses the route on a higher deck.
export function structure(
  g: Batch,
  [kind, , path]: Feature,
  blocked?: (x: number, z: number) => boolean,
) {
  const map = !blocked
  let d = 0
  for (let i = 2; i < path.length; i += 2) {
    const x = path[i - 2],
      z = path[i - 1],
      dx = path[i] - x,
      dz = path[i + 1] - z
    const length = Math.hypot(dx, dz)
    if (!length) continue
    const angle = (Math.atan2(dx, -dz) * 180) / Math.PI
    const a = place(x, z, angle),
      b = place(x + dx, z + dz, angle)
    if (kind === 'overpass') {
      highway(g, a, b, map)
      for (; d < length; d += 33) {
        const p = point(a, 0, 0, d)
        if (blocked?.(p[0], p[2])) continue
        g.box(a, 0, -0.413, d, 2.38, 7.58, 1.83, '#b9b8af')
        g.box(a, 0, 5.884, d, 7.611, 0.72, 1.99, '#a3aaa5')
        for (const s of [-1, 1]) g.box(a, s * 4.89, 8.065, d, 0.138, 0.42, 0.094, '#778591')
      }
      d -= length
    } else if (kind === 'rail') {
      g.strip(a, b, -1.72, -0.218, 1.72, -0.218, '#908a80', 1, 1, 'ballast')
      for (const s of [-1, 1]) g.strip(a, b, s * 0.7, -0.196, s * 0.82, -0.196, '#675d51')
    } else if (kind === 'path') {
      g.strip(a, b, -0.935, -0.292, 0.935, -0.292, '#ded4c0', 1, 1, 'pavers')
    } else {
      const fence = kind === 'fence',
        green = kind === 'hedge'
      const h = fence ? 1.62 : green ? 1.39 : 2.28
      if (blocked?.(x, z) || blocked?.(b.x, b.z) || blocked?.(x + dx * 0.5, z + dz * 0.5)) continue
      g.strip(
        a,
        b,
        0,
        -0.41,
        0,
        h,
        green ? '#acc285' : fence ? '#8f9999' : '#b79b86',
        0.46,
        1.03,
        green ? 'verdure' : fence ? 'grille' : 'brick',
      )
      g.beam(a, b, 0, h, green ? 0.52 : 0.274, 0.132, green ? '#759952' : '#9e9b90')
    }
  }
}

export function avenue(
  g: Batch,
  path: number[],
  kind: Kind,
  streetExtent: (
    path: number[],
    segment: number,
    half: number,
  ) => { left: number; right: number; widths?: number[] } = (_path, _segment, half) => ({
    left: half,
    right: half,
  }),
) {
  const major = kind === 'avenue',
    water = kind === 'river',
    half = major ? 5 : water ? 13 : 2.9
  const y = water ? -0.32 : major ? -0.235 : -0.27
  // Neighbouring road outlines overlap at junctions. Give every face on a
  // common plane the same finish so a new viewing angle cannot reveal a
  // different texture or gradient. Keep the kerb below intersecting lanes.
  const shade = water ? '#56b6d2' : major ? '#797f8b' : '#868b94'
  let before: [Vec, Vec] | undefined
  for (let i = 2; i < path.length; i += 2) {
    const x = path[i - 2],
      z = path[i - 1]
    const dx = path[i] - x,
      dz = path[i + 1] - z,
      d = Math.hypot(dx, dz)
    if (!d) continue
    const a = dz / d,
      b = -dx / d
    const p = (u: number, v: number, h = y): Vec => [x + a * u + dx * v, h, z + b * u + dz * v]
    // Positive lateral coordinates are left of this digitised street.
    // Match each side separately. Road centre lines are often asymmetric.
    const { left, right, widths } = streetExtent(path, i / 2 - 1, half)
    const l = p(left, 0),
      r = p(-right, 0)
    if (before) {
      g.triangle(before[0], [x, y, z], r, shade)
      g.triangle(before[1], [x, y, z], l, shade)
    }
    before = [p(-right, 1), p(left, 1)]
    g.quad(r, l, before[1], before[0], shade)
    if (major || widths)
      for (const side of [-1, 1]) {
        const edge = side > 0 ? left : right
        const band = (inside: number, outside: number, h: number, tone: string) => {
          const from = side * (edge + inside),
            to = side * (edge + outside)
          g.quad(p(from, 0, h), p(to, 0, h), p(to, 1, h), p(from, 1, h), tone)
        }
        if (widths?.[side > 0 ? 0 : 1]) band(-0.08, 2.1, -0.289, '#e1dbd1')
        if (major || widths?.[side > 0 ? 0 : 1]) band(-0.08, 0.14, -0.28, '#faf6e9')
      }
  }
}
