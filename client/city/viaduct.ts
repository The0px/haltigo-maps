import surveyed from '../../data/rails.json'
import type { Coord } from '../../shared/types'
import { clamp, track } from '../../shared/geo'
import { type Batch } from './batch'
import { location, offset, place, point, type Frame } from './space'

import { openJunction, pigesJunction, upperDeck } from './piges'
import { metroSymbol } from './entrances'
export { upperDeck } from './piges'
export function canopyPoint(f: Frame, radius: number, i: number) {
  return point(f, radius * Math.cos((i * Math.PI) / 12), 4.21 + 2.42 * Math.sin((i * Math.PI) / 12))
}

export const atProvidence = ({ x, z }: Frame) => x > -3128 && x < -2260 && z > -127 && z < 172

// The grey panel faces dip at the cantilever supports above the Sambre.
// Use the same silhouette from street level, the cab and the city view.
export function parapet(
  g: Batch,
  a: Frame,
  b: Frame,
  side: number,
  s: number,
  t: number,
  fromMap = false,
) {
  const outer = side * 2.7
  const support = (d: number) => Math.max(0, 1 - Math.abs(d / 24 - Math.round(d / 24)) * 6)
  const edge = (f: Frame, d: number) => {
    const y = support(d)
    return {
      low: point(f, outer, -0.98 - y * 1.84),
      high: point(f, outer, 1.31 - 0.38 * y),
      inset: point(f, side * 2.5, 1.34 - 0.38 * y),
    }
  }
  const p = edge(a, s),
    q = edge(b, t)
  g.quad(p.low, q.low, q.high, p.high, '#abadb0', 0.51, 0.99, fromMap ? undefined : 'porcelain')
  g.quad(p.high, q.high, q.inset, p.inset, '#e1e3df', 1, 0.84)
  g.quad(
    p.inset,
    q.inset,
    point(b, side * 2.5, -0.3),
    point(a, side * 2.5, -0.3),
    '#aaa9a1',
    0.98,
    0.49,
    fromMap ? undefined : 'porcelain',
  )
  g.quad(p.low, p.high, p.inset, point(a, side * 2.5, -0.65), '#484951')
  g.quad(
    p.low,
    p.high,
    point(a, outer + side * 0.04, 1.31 - 0.38 * support(s), 0.08),
    point(a, outer + side * 0.04, -0.98 - 1.84 * support(s), 0.08),
    '#4a5056',
  )
  g.strip(a, b, side * 2.58, 1.59, side * 2.58, 1.67, '#676e77')
}

// The line on the map has no rail mesh of its own. Use the two mapped
// tracks for the deck width, including the island at the station.
function elevatedLine(g: Batch, station: 'Piges' | 'Providence') {
  const arch = station === 'Piges'
  const routes = surveyed.filter((r) => r.line === 'M2')
  const decks = routes.map((r) => {
    const span = arch
      ? r.upper.find(([a, b]) => b - a > 15)
      : r.bridges.find(
          ([a, b]) => b - a > 15 && Math.abs(location(r.coords[a] as Coord)[0] + 2680) < 470,
        )
    if (!span) return
    const [start, end] = span
    // Include the last short section on the bank, right up to the tunnel.
    const westFirst = r.coords[start][0] < r.coords[end][0]
    const points = r.coords.slice(
      start - (arch && westFirst ? 1 : 0),
      end + 1 + (arch && !westFirst ? 1 : 0),
    ) as Coord[]
    if (points[0][0] > points.at(-1)![0]) points.reverse()
    return track(points)
  })
  const [south, north] = decks
  if (!south || !north) return
  const length = south.total
  const section = (d: number) => {
    const xy = south.at(d)
    const [x, z] = location(xy)
    const [u, v] = location(north.project(xy).point)
    const grade = clamp((length - d) / 153, 0, 1)
    const y = arch
      ? upperDeck * grade * grade * (3 - 2 * grade)
      : 6 * clamp(Math.min(d, length - d) / 64, 0, 1)
    const angle = south.bearingAt(d, 6)
    return [place(x, z, angle, y), place(u, v, angle, y)]
  }
  const steel = arch ? '#476170' : '#68534c'
  const middle = (a: Frame, b: Frame) => offset(a, -Math.hypot(a.x - b.x, a.z - b.z) * 0.5)
  let prev = section(0)
  for (let d = 0; d < length; d += 3) {
    const t = Math.min(length, d + 3)
    const next = section(t)
    const [a, b] = prev,
      [c, e] = next
    const gap = Math.hypot(a.x - b.x, a.z - b.z)
    const center = middle(a, b)
    const after = middle(c, e)
    const platform = arch && Math.abs(center.x + 555) < 36
    // Narrow contact shadow below each deck. A convex outline of the full
    // viaduct would cover unrelated streets on the inside of a bend.
    const shadow = (f: Frame) =>
      place(f.x + f.y * 0.32, f.z - f.y * 0.29, (Math.atan2(f.sin, f.cos) * 180) / Math.PI, 0.107)
    const reach = gap * 0.5 + 3
    g.strip(shadow(center), shadow(after), -reach, 0, reach, 0, arch ? '#b9bdc2' : '#a8b5b8')
    for (const level of [-0.24, -1.03])
      g.quad(
        point(a, 2.7, level),
        point(b, -2.7, level),
        point(e, -2.7, level),
        point(c, 2.7, level),
        '#8f8781',
        0.66,
        1,
      )
    for (const i of [0, 1]) {
      const f = prev[i],
        h = next[i]
      if (!arch) parapet(g, f, h, i ? -1 : 1, d, t, true)
      else if (!openJunction(f, i ? -2.56 : 2.56)) {
        const x = i ? -2.56 : 2.56
        g.beam(f, h, x, -1.03, 0.28, 1.66, '#bbbab3')
        g.beam(f, h, x, 1.09, 0.105, 0.118, steel)
        if (d % 6 === 0) g.box(f, x, 0.21, 0, 0.137, 0.88, 0.137, steel)
      }
      for (const s of [-1, 1]) g.strip(f, h, s * 0.47, 0, s * 0.61, 0, '#e5e2d9')
      if (d % 24 === 0 && !platform && !openJunction(f, i ? -2.31 : 2.31)) {
        g.box(f, i ? -2.31 : 2.31, 0, 0, 0.219, 6.12, 0.238, steel)
        g.box(f, i ? -2.5 : 2.5, 1.1, 0, 0.11, 0.57, 0.11, '#677084')
      }
    }
    if (d % 24 === 0) {
      if (!platform && !openJunction(b, -2.31))
        g.box(center, 0, 5.97, 0, gap + 4.78, 0.208, 0.231, arch ? steel : '#945336')
      if (!arch || (Math.abs(center.x + 380) > 13 && Math.abs(center.x + 521) > 15))
        g.box(center, 0, -a.y, 0, 2.58, a.y, 1.67, '#9b9b98')
      g.box(center, 0, -2.12, 0, gap + 4.11, 1.09, 2.48, '#a4a19a')
    }
    if (platform) pigesCanopy(g, center, after, d)
    if (a.x > -2718 && a.x < -2555 && gap > 6) {
      g.beam(center, after, 0, -0.24, gap - 2.95, 0.94, '#ce9277')
      if (a.x > -2685 && a.x < -2594) {
        g.beam(center, after, 0, 4.27, gap - 3.1, 0.39, '#9ba6b7')
        if (d % 9 === 0) g.box(center, 0, 0.47, 0, 0.42, 3.87, 0.42, '#937362')
      }
    }
    prev = next
  }
}

function pigesCanopy(g: Batch, a: Frame, b: Frame, d: number) {
  const steel = '#4f6876',
    radius = 7.04
  g.beam(a, b, 0, -0.2, 5.15, 0.88, '#d7c8ac')
  for (const s of [-1, 1]) {
    g.beam(a, b, s * 2.35, 0.67, 0.26, 0.039, '#ffe7a4')
    g.strip(a, b, s * radius, 0.41, s * radius, 2.74, '#829ea0', 0.67, 1.04)
    g.beam(a, b, s * radius, 2.74, 0.19, 0.146, steel)
    for (const i of [1.2, 1.76, 3.8]) g.beam(a, b, s * radius, i, 0.12, 0.068, '#678e95')
    g.beam(a, b, s * radius, 4.11, 0.29, 0.26, '#539b94')
    if (d % 6 === 0) g.box(a, s * radius, 0, 0, 0.27, 4.22, 0.33, steel)
  }
  for (let i = 0; i < 12; i++) {
    const p = canopyPoint(a, radius, i),
      q = canopyPoint(a, radius, i + 1)
    const tone = 0.9 + 0.28 * Math.cos(0.26 * i - 1.1)
    g.quad(
      p,
      q,
      canopyPoint(b, radius, i + 1),
      canopyPoint(b, radius, i),
      i % 4 === 2 ? '#a1bec5' : '#c7d0cf',
      tone,
      tone * 0.96,
    )
    if (d % 6 === 0) g.rod(p, q, 0.132, steel, 4)
  }
  if (d % 12 === 0) g.box(a, 0, 0.67, 0, 0.33, 4.24, 0.39, '#499484')
}

// Single street access on chaussée de Bruxelles. The two escalators
// flank the stairway under the eastern end of the island.
function pigesEntrance(g: Batch) {
  const entrance = place(-508, -370, -75.5)
  const top = offset(entrance, 0, upperDeck, 24)
  const rail = '#445967',
    rim = '#b8c5c6'
  g.beam(entrance, top, 0, -0.67, 6.11, 0.76, '#999d9d')
  for (let i = 0; i < 60; i++)
    g.box(entrance, 0, (i * upperDeck) / 60, i * 0.4, 2.08, 0.24, 0.41, i % 3 ? '#d7d2c8' : '#e5e3dd')
  for (const s of [-1, 1]) {
    g.beam(entrance, top, s * 1.98, 0.034, 1.52, 0.092, '#67737a')
    for (const x of [1.12, 2.79]) {
      g.beam(entrance, top, s * x, 0, 0.26, 0.92, rim)
      g.beam(entrance, top, s * x, 0.9, 0.29, 0.13, rail)
    }
    g.box(entrance, s * 3.23, 0, 4, 0.46, 4.54, 8.7, '#5e8a8b')
    for (let i = 0; i < 6; i++) g.box(entrance, s * 3.51, 0, 0.6 + i * 1.3, 0.16, 4.46, 0.18, rail)
  }
  g.box(entrance, 0, 4.23, 3.05, 7.44, 0.38, 9.2, '#83aaaa')
  g.box(entrance, 0, 3.39, -1.56, 7.4, 1.06, 0.165, rail)
  g.box(entrance, 0, 3.24, -1.64, 7.41, 0.185, 0.16, '#ffc540')
  g.box(entrance, 0, 3.23, -1.76, 1.86, 1.56, 0.166, '#2174a5')
  metroSymbol(g, offset(entrance, 0, 4.02, -1.86), 1.41)
}

export const providence = (g: Batch) => elevatedLine(g, 'Providence')
export function piges(g: Batch) {
  elevatedLine(g, 'Piges')
  pigesJunction(g, 'map')
  pigesEntrance(g)
}
