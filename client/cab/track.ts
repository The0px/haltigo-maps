import { color } from '../../shared/metro'
import { clamp } from '../../shared/geo'
import { underground, type Rail } from '../map/railNetwork'
import { Batch } from './batch'
import { bridge, frame, point, type Frame } from './path'

export const sectionLength = 72
const other = -3.4
const halfPlatform = 31
const sides = [-1, 1] as const
const axes = [other, 0]
export type Board = { index: number; at: Frame; x: number; y: number; turn: number; width: number }

function lighting(m: number) {
  // Lamps repeat every 12 m. Keep their pools of light aligned at section seams.
  const wave = 0.5 + 0.5 * Math.cos((m * Math.PI) / 6)
  return 0.25 + 0.85 * wave ** 2
}

function platformPart(
  g: Batch,
  a: Frame,
  b: Frame,
  inside: boolean,
  stripe: string,
  l: number,
  r: number,
) {
  for (const side of sides) {
    const x = side > 0 ? 0 : other
    const rail = (u: number) => x + side * u
    const near = rail(1.48),
      far = rail(4.9)
    g.strip(a, b, near, -0.2, near, 0.79, '#475162', l, r)
    g.strip(a, b, near, 0.79, rail(2.4), 0.79, '#d7d4cb', l, r)
    g.strip(a, b, rail(2.4), 0.79, rail(4.16), 0.79, '#b3b8b8', l, r)
    g.strip(a, b, rail(4.16), 0.79, far, 0.79, '#8e999f', l, r)
    for (const x of [2.4, 3.28, 4.16]) g.strip(a, b, rail(x), 0.8, rail(x + 0.027), 0.8, '#777e89', l, r)
    g.strip(a, b, near, 0.8, rail(1.62), 0.8, '#edeadd', l, r)
    g.strip(a, b, rail(1.72), 0.805, rail(1.87), 0.805, '#ffca30', l, r)
    g.strip(a, b, rail(2.05), 0.805, rail(2.08), 0.805, '#767a7f', l, r)
    g.beam(a, b, rail(1.52), 0.6, 0.15, 0.13, '#fff5d5', l, r)
    if (inside) {
      g.strip(a, b, far, 0.79, far, 4.52, '#93a2b3', l, r)
      g.strip(a, b, rail(4.88), 1.43, rail(4.88), 2.02, stripe, l, r)
      g.strip(a, b, rail(4.88), 2.02, rail(4.88), 2.1, '#ffcd38', l, r)
    } else {
      g.beam(a, b, rail(4.84), 0.79, 0.08, 1.14, '#617282')
      g.beam(a, b, rail(4.84), 1.93, 0.11, 0.08, '#d7d9de')
    }
    g.beam(a, b, rail(3.21), 4.4, 3.8, 0.22, '#697886', l, r)
    g.beam(a, b, rail(1.35), 4.35, 0.14, 0.3, stripe, l, r)
    g.beam(a, b, rail(1.78), 4.29, 0.21, 0.115, '#fff9e2', 1.25)
    g.beam(a, b, rail(4.16), 4.29, 0.16, 0.115, '#fff9e2', 1.15)
  }
}

function tunnelPart(
  g: Batch,
  a: Frame,
  b: Frame,
  station: boolean,
  stripe: string,
  l: number,
  r: number,
) {
  // Cut-and-cover section with two chamfered shoulders and a cable walkway.
  const wall = station ? 5 : 2.86
  for (const side of sides) {
    const x = side > 0 ? 0 : other
    const rail = (u: number) => x + side * u
    const edge = rail(wall)
    g.strip(a, b, edge, -0.25, edge, 4.55, '#58697d', l, r)
    g.strip(a, b, edge, 4.55, rail(wall - 1.05), 5.64, '#45536a', l, r)
    if (station) continue
    g.strip(a, b, rail(1.84), -0.12, rail(1.84), 0.4, '#384150', l, r)
    g.strip(a, b, rail(1.84), 0.4, edge, 0.4, '#687486', l, r)
    g.beam(a, b, rail(1.87), 0.39, 0.06, 0.05, '#c7ac65', l, r)
    for (const y of [0.66, 0.89, 1.14, 3.27, 3.53])
      g.beam(a, b, rail(2.69), y, 0.13, 0.105, '#252b37', l, r)
    g.strip(a, b, rail(2.83), 1.6, rail(2.83), 1.9, stripe, l, r)
    g.strip(a, b, rail(2.82), 1.9, rail(2.82), 1.96, '#dce7f1', l, r)
    g.beam(a, b, rail(2.78), 3.88, 0.18, 0.27, '#273445', l, r)
  }
  g.strip(a, b, other - wall + 1.05, 5.64, wall - 1.05, 5.64, '#334055', l, r)
}

function portal(g: Batch, f: Frame, wall: number, inside: boolean) {
  for (const side of sides) {
    const edge = side > 0 ? 0 : other
    const x = edge + side * wall
    const width = inside ? wall - 2.86 : 0.8
    g.box(f, x + side * (inside ? -0.5 * width : 0.5 * width), -0.23, 0, width, 5.95, 0.25, '#677283')
    g.quad(
      point(f, x, 4.52),
      point(f, x, 5.74),
      point(f, x - side * 1.1, 5.74),
      point(f, x - side * 1.1, 5.6),
      '#606e82',
    )
  }
  if (!inside) {
    g.box(f, other * 0.5, 5.63, 0, 2 * wall - other + 1.62, 1.1, 0.4, '#687986')
    g.box(f, other * 0.5, 6.69, 0, 2 * wall - other + 1.8, 0.14, 0.57, '#b3bfc5')
    g.box(f, other * 0.5, 5.75, -0.26, 1.35, 0.22, 0.11, '#ffcf36')
  }
}

function tunnelArch(g: Batch, f: Frame, wall: number, lamp: boolean) {
  for (const side of sides) {
    const edge = side > 0 ? 0 : other,
      x = edge + side * wall
    g.box(f, x - side * 0.1, 0, 0, 0.2, 4.56, 0.16, '#3b4a60')
    g.quad(
      point(f, x, 4.53),
      point(f, x - side * 0.19, 4.5),
      point(f, x - side * 1.12, 5.44),
      point(f, x - side * 1.05, 5.64),
      '#36485a',
    )
    if (lamp) {
      g.box(f, x - side * 0.23, 3.88, 0, 0.24, 0.18, 2.4, '#fff5cc', 1.55)
      g.box(f, x - side * 0.11, 1.83, 0, 0.14, 0.22, 0.33, '#f3edc6', 1.28)
    }
  }
  g.box(f, other * 0.5, 5.46, 0, 2 * wall - other - 2.1, 0.19, 0.2, '#303a4b')
}

function equipment(
  g: Batch,
  f: Frame,
  station: boolean,
  tunnel: boolean,
  viaduct: boolean,
  index: number,
  stripe: string,
) {
  if (tunnel) tunnelArch(g, f, station ? 5 : 2.86, index % 2 === 0 && !station)
  for (const side of sides) {
    const x = side > 0 ? 0 : other
    const rail = (u: number) => x + side * u
    if (station) {
      g.box(f, rail(3.72), 0.79, 0, 0.68, 0.14, 0.68, '#727f8a')
      g.box(f, rail(3.72), 0.84, 0, 0.45, 0.22, 0.46, '#8f949a')
      g.box(f, rail(3.72), 0.79, 0, 0.32, 3.62, 0.35, '#9aa4ab')
      g.box(f, rail(3.72), 1.56, 0, 0.35, 0.55, 0.39, stripe)
      g.box(f, rail(3.15), 4.2, 0, 3.45, 0.15, 0.19, '#586477')
      g.box(f, rail(3.19), 0.794, 0, 3.39, 0.012, 0.055, '#878d93')
      if (index % 2 === 0) {
        g.quad(
          point(f, rail(2.85), 0.805, 1.55),
          point(f, rail(2.85), 0.805, 4.2),
          point(f, rail(3.81), 0.805, 4.2),
          point(f, rail(3.81), 0.805, 1.55),
          '#999f9f',
          0.94,
          0.56,
        )
        for (const z of [-0.88, 0.88]) g.box(f, rail(3.37), 0.79, 2.85 + z, 0.36, 0.4, 0.15, '#343c49')
        g.box(f, rail(3.37), 1.19, 2.85, 0.54, 0.11, 2.35, '#d7a24f')
        g.box(f, rail(3.6), 1.27, 2.85, 0.105, 0.43, 2.35, '#c18a41')
      }
    } else if (viaduct && !tunnel) g.box(f, rail(2.52), 0.23, 0, 0.12, 1.08, 0.12, '#626877')
  }
  if (index % 4 !== 0) return
  if (!tunnel && !station) {
    for (const x of [other - 2.37, 2.37]) {
      g.box(f, x, -0.18, 0, 0.155, 6.56, 0.17, '#485364')
      g.box(f, x, -0.11, 0, 0.46, 0.54, 0.53, '#959e9f')
      g.box(f, x, 1.26, 0, 0.18, 0.21, 0.21, '#e1cf8a')
    }
    g.box(f, other * 0.5, 5.92, 0, 8.34, 0.16, 0.15, '#435061')
    for (const side of sides) {
      const x = side > 0 ? 2.36 : other - 2.36
      g.quad(
        point(f, x, 4.88),
        point(f, x, 5.08),
        point(f, x - 1.08 * side, 5.94),
        point(f, x - 1.28 * side, 5.94),
        '#404959',
      )
      g.box(f, x, 2.05, 0, 0.2, 0.4, 0.19, '#cccfc8')
    }
  }
  for (const x of axes) {
    g.box(f, x, 4.94, 0, 0.065, tunnel ? 0.52 : 1.04, 0.086, '#394457')
    g.box(f, x, 4.94, 0, 1.14, 0.085, 0.11, '#444951')
  }
}

// Sections are in rail metres, not lon/lat. Use exact platform and tunnel
// boundaries in addition to the regular samples so openings have no cracks.
export function makeSection(rail: Rail, index: number) {
  const g = new Batch(),
    boards: Board[] = []
  const start = index * sectionLength,
    end = start + sectionLength
  const stripe = color(rail.line)
  const inside = (s: number) => underground(rail, clamp(s, 0, rail.path.total))
  const station = (s: number) => rail.offsets.some((x) => Math.abs(s - x) < halfPlatform)
  const cuts = new Set<number>([end])
  for (let m = start + 2; m < end; m += 2) cuts.add(m)
  const spanEnds = [...(rail.tunnels ?? []), ...(rail.bridges ?? [])].flat()
  for (const s of spanEnds) if (start < s && s < end) cuts.add(s)
  for (const [a, b] of rail.tunnels ?? [])
    for (const s of [a, b]) {
      if (s >= start && s < end && s > 0 && s < rail.path.total)
        portal(g, frame(rail, s), station(s) ? 5 : 2.86, false)
    }
  rail.offsets.forEach((s, i) => {
    if (s + halfPlatform < start || s - halfPlatform >= end) return
    for (const t of [s - halfPlatform, s + halfPlatform]) {
      if (t >= start && t < end && inside(t)) portal(g, frame(rail, t), 5, true)
      if (t > start && t < end) cuts.add(t)
    }
    for (const t of [s - 20, s + 12]) {
      if (t < start || t >= end) continue
      const f = frame(rail, t)
      // A forward-facing nameboard, plus the same station on the platform wall.
      g.box(f, 0, 3.54, 0, 3.36, 0.71, 0.12, '#273547')
      for (const x of [-1.25, 1.25]) g.box(f, x, 4.25, 0, 0.06, 0.71, 0.07, '#4e5864')
      boards.push({ index: i, at: f, x: 0, y: 3.895, turn: 0, width: 3.25 })
      for (const side of sides) {
        const x = (side < 0 ? other : 0) + side * 4.25
        g.box(f, x, 1.96, 0, 0.14, 0.92, 4.19, '#202e44')
        for (const z of [-1.7, 1.7]) g.box(f, x, 0.79, z, 0.085, 1.2, 0.085, '#535866')
        boards.push({
          index: i,
          at: f,
          x: x - side * 0.091,
          y: 2.42,
          turn: (-side * Math.PI) / 2,
          width: 4,
        })
      }
    }
  })
  let last = start,
    a = frame(rail, start)
  for (const m of [...cuts].sort((a, b) => a - b)) {
    const b = frame(rail, m),
      s = (m + last) / 2
    const tunnel = inside(s),
      stop = station(s),
      over = bridge(rail, s)
    const brightness = (p: number) => (tunnel ? (stop ? 0.78 + 0.23 * lighting(p) : lighting(p)) : 1)
    const l = brightness(last),
      r = brightness(m)
    const width = stop ? 5 : 2.86
    g.strip(
      a,
      b,
      other - width,
      -0.164,
      width,
      -0.164,
      tunnel ? '#313946' : over ? '#929491' : '#938d83',
      l,
      r,
    )
    for (const x of axes) {
      g.strip(a, b, x - 1.08, -0.153, x + 1.08, -0.153, tunnel ? '#222936' : '#685f56', l, r)
      for (const d of [-0.5, 0.5]) {
        g.strip(a, b, x + d - 0.085, -0.013, x + d + 0.092, -0.013, '#58493f', l, r)
        g.strip(a, b, x + d - 0.063, 0.082, x + d + 0.064, 0.082, '#78787a', l, r)
        g.beam(a, b, x + d, -0.06, 0.075, 0.15, '#9f9180', l, r)
        g.strip(a, b, x + d - 0.05, 0.095, x + d + 0.05, 0.095, '#e6edf2', l, r)
      }
      g.beam(a, b, x, 4.92, 0.025, 0.026, '#433c35')
      if (!tunnel) g.beam(a, b, x, 5.77, 0.018, 0.018, '#485268')
    }
    if (tunnel) tunnelPart(g, a, b, stop, stripe, l, r)
    if (stop) platformPart(g, a, b, tunnel, stripe, l, r)
    if (!tunnel && (over || a.y > 0.15 || b.y > 0.15)) {
      g.beam(a, b, other * 0.5, -0.88, 2 * width - other, 0.7, '#858d93')
      if (!stop)
        for (const x of [other - 2.52, 2.52]) {
          g.beam(a, b, x, -0.19, 0.4, 0.55, '#acb2b2')
          for (const y of [0.65, 0.95, 1.28]) g.beam(a, b, x, y, 0.095, 0.08, '#567282')
        }
    }
    a = b
    last = m
  }
  for (let j = 0; j < 96; j++) {
    const s = start + 0.75 * j,
      f = frame(rail, s)
    const tunnel = inside(s),
      stop = station(s)
    const lit = tunnel && !stop ? lighting(s) : 1
    for (const x of axes)
      g.box(
        f,
        x,
        -0.148,
        0,
        1.96,
        0.122,
        0.22,
        tunnel ? '#51545b' : '#acaba4',
        lit * (j % 3 === 0 ? 0.85 : 1),
      )
    if (j % 2 === 0 && stop)
      for (const side of sides) {
        const x = side > 0 ? 3.2 : other - 3.2
        g.quad(
          point(f, x - 1.67, 0.797),
          point(f, x + 1.67, 0.797),
          point(f, x + 1.67, 0.797, 0.023),
          point(f, x - 1.67, 0.797, 0.023),
          '#797e87',
        )
      }
    if (j % 8 === 0) equipment(g, f, stop, tunnel, bridge(rail, s), Math.round(s / 6), stripe)
    if (!tunnel && f.y > 1.1 && j % 32 === 0)
      g.box(f, other * 0.5, -f.y - 0.4, 0, 2.28, f.y, 1.7, '#909798')
  }
  return { mesh: g.finish(), boards }
}
