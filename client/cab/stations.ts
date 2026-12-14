import type { Batch, Tile } from '../city/batch'
import { offset, point, type Frame } from '../city/space'
import { canopyPoint } from '../city/viaduct'
import { clamp } from '../../shared/geo'
import { inSpan, type Rail } from '../map/railNetwork'
import type { Board } from './signs'
export type { Board } from './signs'

// Approximate distance in metres between the centres of the two active
// tracks, measured across the paired OSM platforms in each direction.
export const halls = {
  Waterloo: { gap: 5.76, half: 24, height: 5.68, tracks: 2 },
  Palais: { bypass: 3.26, gap: 13.04, half: 38, height: 9.6, tracks: 4 },
}
type Design = {
  island: boolean
  canopy: 'street' | 'shelter' | 'truss' | 'arch' | 'slab'
  hall?: (typeof halls)[keyof typeof halls]
  accent: string
  wall: string
  floor: string
  motif: Tile
}
const base: Design = {
  island: true,
  canopy: 'slab',
  accent: '#18838b',
  wall: '#c0bdb4',
  floor: '#dcc9ae',
  motif: 'porcelain',
}
const arcade: Design = {
  ...base,
  canopy: 'truss',
  accent: '#cd893a',
  floor: '#a46e55',
  wall: '#dad2bc',
  motif: 'cement',
}
const avenue: Design = {
  ...base,
  canopy: 'street',
  island: false,
  accent: '#386178',
  floor: '#d7ccc1',
  wall: '#899aab',
  motif: 'glass',
}
const designs: Record<string, Design> = {
  'Gare Centrale': { ...avenue, canopy: 'shelter', accent: '#387783' },
  Sambre: avenue,
  Tirou: avenue,
  Parc: { ...base, accent: '#199467', wall: '#e4dad0', floor: '#e7d0ac' },
  Janson: { ...base, accent: '#dc443c', wall: '#b9ac9d', floor: '#d3c7b1', motif: 'comic' },
  Waterloo: { ...base, hall: halls.Waterloo, accent: '#36313a', wall: '#c4b8a5', floor: '#c68651' },
  Palais: { ...base, hall: halls.Palais, accent: '#314997', wall: '#f5edd9', floor: '#708094' },
  Ouest: { ...base, accent: '#156691', wall: '#b6c8d0' },
  Piges: {
    ...base,
    canopy: 'arch',
    accent: '#3d9b8e',
    wall: '#b1d5bc',
    floor: '#cbcbc2',
    motif: 'grille',
  },
  Dampremy: { ...base, accent: '#f2ab26', wall: '#8eabb0', floor: '#daaf83', motif: 'bands' },
  Providence: { ...arcade, canopy: 'shelter', accent: '#a1442c', floor: '#bd805e' },
  'De Cartier': { ...base, accent: '#b84245', wall: '#e5d7cb', floor: '#d1c1ac', motif: 'brick' },
  Moulin: { ...base, canopy: 'shelter', accent: '#1e76a3', floor: '#c5a685' },
  Morgnies: arcade,
  Leernes: arcade,
  Paradis: { ...arcade, accent: '#bc6839' },
  Fontaine: { ...base, accent: '#c94737', wall: '#b44942', floor: '#f2d4b8', motif: 'porcelain' },
  Pétria: { ...arcade, canopy: 'shelter', accent: '#b55732' },
  Samaritaine: { ...base, accent: '#ca4450', wall: '#883946', floor: '#f3d9bc' },
  Gazomètre: { ...base, accent: '#199591', wall: '#c3cabd', motif: 'bands' },
  Gilly: { ...base, accent: '#2164a2', wall: '#9f443e', floor: '#e3ded3' },
  Marabout: { ...base, canopy: 'shelter', accent: '#518093' },
  'Sart Culpart': { ...base, island: false, accent: '#dcaa42', wall: '#a0cdbb', motif: 'grille' },
  Soleilmont: { ...avenue, canopy: 'arch', accent: '#d04232' },
  Madeleine: { ...avenue, canopy: 'shelter' },
  'Faubourg de Bruxelles': { ...avenue, canopy: 'shelter', accent: '#bc4727' },
}
export function design(name: string, line: string): Design {
  return designs[name] ?? (line === 'M3' || line === 'M2' ? avenue : base)
}
export type Stop = Design & {
  s: number
  name: string
  index: number
  half: number
  single: boolean
  left: boolean
  piges?: { west: number; extension: number }
}
const plans = new WeakMap<Rail, Stop[]>()
export function stationPlans(rail: Rail): Stop[] {
  const known = plans.get(rail)
  if (known) return known
  const stops = rail.offsets.map((s, index) => {
    const name = rail.names?.[index] ?? ''
    const d = design(name, rail.line)
    const half = rail.cab?.halfLengths[index] ?? d.hall?.half ?? (d.canopy === 'street' ? 21 : 31)
    const single = inSpan(rail.cab?.single, s)
    const left = rail.cab?.left
    // The westbound M2 and its return track stay wide across the fork
    // and up to the two separate openings under the terril.
    const piges =
      name === 'Piges' && rail.cab
        ? { west: rail.names?.[index - 1] === 'Palais' ? 1 : -1, extension: rail.line === 'M2' ? 66 : 0 }
        : undefined
    return { ...d, name, s, index, half, single, piges, left: !!left && s >= left[0] && s <= left[1] }
  })
  plans.set(rail, stops)
  return stops
}
export const islandSpacing = 8.6
export const regularSpacing = 3.4
// The companion track fans out on the approach, leaving room for a
// central platform. The occupied track and the ride's distances never move.
function approach(stops: Stop[], s: number, island: boolean) {
  let t = 0
  for (const stop of stops)
    if (stop.island === island) {
      const hold = stop.piges && stop.piges.west * (s - stop.s) > 0 ? stop.piges.extension : 0
      const distance = Math.abs(s - stop.s) - stop.half - hold
      const span = island ? (stop.hall?.gap ?? islandSpacing) - regularSpacing : 1
      const u = clamp(1 - (island ? (distance - 3) / Math.max(63, 9.5 * span) : distance / 20), 0, 1)
      t = Math.max(t, span * u * u * (3 - 2 * u))
    }
  return t
}
export function spacing(stops: Stop[], s: number) {
  return regularSpacing + approach(stops, s, true)
}
// Positive when the neighbouring track is left of the driver's track.
// Outside a passing loop, let the two sets of rails converge at the switch.
export function trackGap(rail: Rail, stops: Stop[], s: number) {
  const normal = spacing(stops, s)
  for (const [a, b] of rail.cab?.single ?? []) {
    const remaining = Math.max(0, a - s, s - b)
    if (remaining < 27) {
      const t = remaining / 27
      return normal * t * t * (3 - 2 * t)
    }
  }
  const left = rail.cab?.left
  if (!left) return normal
  const [a, b] = left
  const toSwitch = a === 0 ? s - b : a - s
  return normal * clamp(toSwitch / 25, -1, 1)
}
export function laneEdge(stops: Stop[], s: number) {
  return 1.73 + 2.33 * approach(stops, s, false)
}
export function platformCenters(stop: Stop) {
  if (stop.island) return [-(stop.hall?.gap ?? islandSpacing) / 2]
  const x = stop.canopy === 'street' ? 2.74 : 3.18
  return [-(stop.single ? 0 : regularSpacing) - x, x]
}
const sides = [-1, 1] as const
const steel = '#374454',
  ivory = '#fff4d1',
  graphite = '#333744'
function platformY(stop: Stop) {
  return stop.canopy === 'street' ? 0.34 : 0.78
}
function width(stop: Stop) {
  return stop.island ? 2.82 : stop.canopy === 'street' ? 1.26 : 1.7
}
export function wall(
  g: Batch,
  a: Frame,
  b: Frame,
  x: number,
  low: number,
  high: number,
  shade: string,
  tile: Tile,
  light: number,
  top: number,
) {
  g.quad(
    point(a, x, low),
    point(b, x, low),
    point(b, x, high),
    point(a, x, high),
    shade,
    light,
    top,
    tile,
  )
}

export function stationWalls(
  g: Batch,
  a: Frame,
  b: Frame,
  c: Stop,
  side: number,
  s: number,
  inside: boolean,
  l: number,
  r: number,
) {
  const x = side * (c.island ? 2.74 : 4.83)
  const isCut = c.canopy === 'truss',
    arch = c.canopy === 'arch'
  const top = 5.52
  if (!inside && !isCut && !arch) return
  const base = (l + r) * 0.5
  wall(g, a, b, x, -0.2, 1.05, c.wall, 'cement', base * 0.44, base * 0.79)
  if (arch || isCut) {
    // Open bays, rust-coloured trusses and concrete piers on the western branch.
    if (arch) {
      wall(g, a, b, x, 1.05, 2.4, c.wall, 'grille', 0.54, 0.9)
      g.strip(a, b, x, 3.8, x, 4.22, '#acccca', 0.8, 0.9, 'grille')
    } else {
      g.strip(a, b, x, 4.22, x, 5.6, c.wall, 0.68, 0.84, 'cement')
    }
    g.beam(a, b, x, 1.03, 0.22, 0.14, steel)
    return
  }
  const shade = c.motif === 'comic' || c.motif === 'bands' ? '#ffffff' : c.wall
  wall(g, a, b, x, 1.05, 3.85, shade, c.motif, base * 0.64, base * 1.15)
  wall(g, a, b, x, 3.85, top, c.wall, 'cement', base * 0.71, base * 0.32)
  const lip = x - side * 0.08
  g.strip(a, b, lip, 3.85, lip, 4.07, c.accent, l, r)
  g.beam(a, b, lip, 4.07, 0.2, 0.11, ivory, 1.5)
  if (Math.abs(s - c.s) < c.half - 6 && c.motif === 'brick')
    g.strip(a, b, lip, 1.34, lip, 1.7, '#e5e2d8')
}

export function platform(
  g: Batch,
  a: Frame,
  b: Frame,
  c: Stop,
  s: number,
  inside: boolean,
  l: number,
  r: number,
) {
  const y = platformY(c),
    w = width(c),
    street = c.canopy === 'street'
  for (const x of platformCenters(c)) {
    const short = street && Math.abs(s - c.s) > 9
    const light = inside ? 0.92 : short ? 1.12 : 0.9
    for (const side of sides) {
      const edge = x + w * side
      const boarding = c.island || Math.sign(x) !== side
      // Tile the cross section once. Even a small offset between two
      // full-width surfaces shimmers along a distant platform or a ramp.
      if (boarding) {
        const seam = edge - side * 0.15
        const stripe = edge - side * 0.35
        const paving = edge - side * 0.5
        g.strip(a, b, edge, -0.22, edge, y - 0.16, '#504c50', l * 0.71, r * 0.71, 'cement')
        g.strip(a, b, edge, y - 0.16, edge, y - 0.034, '#d7cfbb', l, r)
        g.strip(a, b, edge, y - 0.034, edge - side * 0.027, y, '#e9ddc9', l, r)
        g.strip(a, b, edge - side * 0.027, y, seam, y, '#fff5d9', l, r)
        g.strip(a, b, seam, y, stripe, y, c.floor, l * light, r * light)
        g.strip(a, b, stripe, y, paving, y, '#ffca3b', l, r, 'porcelain')
        g.strip(a, b, paving, y, x, y, c.floor, l * light, r * light, 'pavers')
      } else {
        g.strip(a, b, edge, -0.22, edge, y, '#504c50', l * 0.71, r * 0.71, 'cement')
        g.strip(a, b, x, y, edge, y, c.floor, l * light, r * light, 'pavers')
      }
      if (short) continue
      const roof = street ? 3.3 : 4.57
      g.strip(
        a,
        b,
        x,
        roof,
        edge,
        roof,
        inside ? '#aab0b9' : '#8c9295',
        0.8,
        0.86,
        c.name === 'Fontaine' ? 'timber' : 'dark',
      )
      g.beam(a, b, edge, roof - 0.13, 0.15, 0.28, c.accent, l, r)
      g.beam(a, b, edge - side * 0.58, roof - 0.17, 0.18, 0.1, ivory, 1.5)
      if (!inside && !c.island && !boarding) g.beam(a, b, edge, y + 0.85, 0.08, 0.08, '#8c959b')
    }
  }
}

function seat(g: Batch, f: Frame, x: number, y: number, d: number) {
  g.quad(
    point(f, x - 0.64, y + 0.01, d - 1.42),
    point(f, x + 0.55, y + 0.01, d - 1.42),
    point(f, x + 0.55, y + 0.01, d + 1.32),
    point(f, x - 0.64, y + 0.01, d + 1.32),
    '#716767',
    0.68,
    0.96,
  )
  for (const k of [-0.84, 0.84]) g.box(f, x, y, d + k, 0.47, 0.42, 0.12, graphite)
  for (let i = 0; i < 3; i++) {
    g.box(f, x, y + 0.4, d + i * 0.71 - 0.71, 0.61, 0.09, 0.65, '#bf714a')
    g.box(f, x - 0.265, y + 0.48, d + i * 0.71 - 0.71, 0.1, 0.49, 0.65, '#dc9560')
  }
}

export function furniture(g: Batch, f: Frame, c: Stop, idx: number, d: number) {
  const y = platformY(c)
  const street = c.canopy === 'street'
  for (const x of platformCenters(c)) {
    const shift = c.island ? 0 : Math.sign(x) * 0.77
    const pole = x + shift
    if (street && Math.abs(d) > 9) continue
    const round = ['Parc', 'Gilly', 'Janson', 'Samaritaine'].includes(c.name)
    const w = c.canopy === 'truss' ? 0.22 : street ? 0.12 : 0.35
    const top = street ? 3.27 : 4.54
    const paint = round || c.canopy === 'truss' || street ? c.accent : '#bfb7aa'
    if (round)
      g.lathe(
        offset(f, pole),
        [
          [y, 0.34, 0.54],
          [y + 0.2, 0.32, 0.78],
          [top, 0.32, 1.23],
        ],
        paint,
        12,
      )
    else g.box(f, pole, y, 0, w, top - y, w, paint)
    g.box(f, pole, y, 0, w + 0.18, 0.22, w + 0.18, steel)
    g.box(f, pole, top - 0.12, 0, width(c) * 2, 0.1, 0.14, c.accent)
    if (!street) {
      g.box(f, pole, y + 0.98, 0, w + 0.03, 0.13, w + 0.03, c.accent)
      g.box(f, pole, y + 1.12, 0, w + 0.032, 0.045, w + 0.032, ivory)
    }
    if (idx % 2 === 0 && d < c.half - (c.island ? 10 : 7))
      seat(g, f, pole - (x > 0 ? 0.59 : -0.59), y, 2.64)
    if (idx % 3 === 0 && !street) {
      g.box(f, pole - 0.48, y, 0, 0.44, 1.61, 0.39, '#204474')
      g.box(f, pole - 0.48, y + 1.38, 0, 0.49, 0.3, 0.44, '#ffd12e')
      g.box(f, pole - 0.48, y + 0.84, -0.205, 0.34, 0.4, 0.04, '#111f37')
      g.box(f, pole - 0.48, y + 0.97, -0.23, 0.25, 0.19, 0.02, '#99dafb')
    }
    if (street) {
      const back = x + Math.sign(x) * 1.13
      g.quad(
        point(f, back, y, -2.8),
        point(f, back, y, 2.8),
        point(f, back, 3.27, 2.8),
        point(f, back, 3.27, -2.8),
        '#afd7e4',
        0.51,
        0.91,
        'glass',
      )
      g.box(f, back, 1.31, 0, 0.08, 0.06, 5.9, '#fdf1dd')
    }
  }
}

export function archPoint(f: Frame, c: Stop, i: number) {
  const gap = c.island ? islandSpacing : regularSpacing
  const radius = c.island ? 7.04 : 6.52
  return canopyPoint(offset(f, -gap * 0.5), radius, i)
}
export function spanRoof(g: Batch, f: Frame, c: Stop) {
  if (c.canopy !== 'truss' && c.canopy !== 'arch') return
  const r = c.island ? islandSpacing / 2 + 2.75 : regularSpacing / 2 + 4.8
  const center = offset(f, -(c.island ? islandSpacing : regularSpacing) / 2)
  const h = c.canopy === 'arch' ? 4.21 : 5.55
  for (const i of sides) {
    g.box(center, i * (r - 0.11), -0.1, 0, 0.35, h + 0.1, 0.78, c.canopy === 'arch' ? steel : '#c6bda8')
    g.box(center, i * (r - 0.26), 1.27, 0, 0.16, 0.29, 0.88, c.accent)
  }
  if (c.canopy === 'arch') {
    for (let i = 0; i < 12; i++) g.rod(archPoint(f, c, i), archPoint(f, c, i + 1), 0.101, steel, 5)
    return
  }
  g.box(center, 0, h - 0.23, 0, 2 * r, 0.18, 0.24, c.accent)
  if (c.canopy !== 'truss') return
  g.box(center, 0, h - 0.58, 0, 2 * r, 0.085, 0.12, '#ba813e')
  for (let i = 0; i < 22; i++) {
    const x = (i / 11 - 1) * r,
      z = ((i + 1) / 11 - 1) * r
    const y = h - (i % 2 ? 0.54 : 0.17),
      u = h - (i % 2 ? 0.17 : 0.54)
    g.quad(
      point(center, x, y),
      point(center, x, y - 0.06),
      point(center, z, u - 0.06),
      point(center, z, u),
      '#e2b974',
    )
  }
}
export function platformEnd(g: Batch, f: Frame, c: Stop, exit: boolean) {
  const y = platformY(c)
  for (const x of platformCenters(c)) {
    // Close only the exposed end. A box would share its lid with the paving.
    const half = width(c)
    g.quad(
      point(f, x - half, -0.22),
      point(f, x + half, -0.22),
      point(f, x + half, y - 0.034),
      point(f, x - half, y - 0.034),
      '#5d6164',
      0.5,
      0.92,
    )
    g.quad(
      point(f, x - half, y - 0.034),
      point(f, x + half, y - 0.034),
      point(f, x + half - (c.island || x < 0 ? 0.027 : 0), y),
      point(f, x - half + (c.island || x > 0 ? 0.027 : 0), y),
      '#e9ddc9',
    )
    if (c.piges) {
      if ((exit ? 1 : -1) === -c.piges.west) {
        const east = offset(f, x)
        const b = c.piges.west > 0 ? { ...east, sin: -east.sin, cos: -east.cos } : east
        for (const d of sides) {
          g.box(b, d * 1.63, y, -1.7, 0.164, 0.96, 5.17, steel)
          g.box(b, d * 1.63, y + 0.96, -1.7, 0.19, 0.075, 5.17, '#bfc9c7')
        }
        g.box(b, 0, y, -4.18, 3.31, 0.91, 0.17, '#617c88')
        g.box(b, 0, y + 0.016, -1.91, 3.2, 0.02, 4.32, '#333c4b')
        for (let k = 0; k < 8; k++)
          g.box(b, 0, y + 0.04, -k * 0.282, 3.02, 0.024, 0.23, '#d1d1cb', 0.89 - 0.093 * k)
      }
      continue
    }
    if (!exit || !c.island || c.canopy === 'shelter') continue
    const middle = offset(f, x)
    const w = 1.04
    for (let i = 0; i < 14; i++)
      g.box(middle, 0, y + 0.178 * i, -4.75 + i * 0.32, 2 * w, 0.18, 0.35, '#c7c3ba')
    for (const side of sides) {
      const left = side * (w + 0.07)
      g.quad(
        point(middle, left, y, -4.86),
        point(middle, left, y, 0),
        point(middle, left, 4.24, 0),
        point(middle, left, y + 0.95, -4.86),
        '#697a88',
        0.55,
        1.1,
      )
      g.quad(
        point(middle, left, y + 0.95, -4.86),
        point(middle, left, 4.24, 0),
        point(middle, left, 4.35, 0),
        point(middle, left, y + 1.06, -4.86),
        '#ebede3',
      )
    }
    g.quad(
      point(middle, -0.7, 3.47, -5),
      point(middle, 0.7, 3.47, -5),
      point(middle, 0.7, 4.21, -5),
      point(middle, -0.7, 4.21, -5),
      '#ffffff',
      1,
      1,
      'wayfinding',
    )
  }
}

export function nameboards(g: Batch, f: Frame, c: Stop, boards: Board[]) {
  const street = c.canopy === 'street'
  const w = street ? 2.16 : 2.81
  const y = c.canopy === 'street' ? 2.68 : 3.58
  const anchor = c.island ? -2.8 : street ? 2.64 : 2.49
  const b = c.left ? -(c.island ? islandSpacing : regularSpacing) - anchor : anchor
  g.box(f, b, y - w * 0.1, 0, w + 0.11, w * 0.2 + 0.04, 0.12, steel)
  for (const x of [-0.32, 0.32]) {
    const height = 4.51
    if (street) g.box(f, b + w * x, 0.34, 0, 0.065, y - 0.5, 0.065, steel)
    else g.box(f, b + w * x, y + w * 0.1, 0, 0.043, height - y - w * 0.1, 0.058, steel)
  }
  boards.push({ index: c.index, at: f, x: b, y, turn: 0, width: w })
  if (street) return
  for (const side of sides) {
    const x =
      side < 0
        ? -(c.island ? islandSpacing : regularSpacing) - (c.island ? 2.33 : 4.35)
        : c.island
          ? 2.33
          : 4.35
    const d = 3.53
    const h = 2.42
    g.box(f, x, h - d * 0.11, 0, 0.13, d * 0.22, d + 0.08, steel)
    if (c.canopy !== 'slab')
      for (const z of [-d * 0.4, d * 0.4]) g.box(f, x, -0.16, z, 0.071, h, 0.085, steel)
    boards.push({
      index: c.index,
      at: f,
      x: x - side * 0.088,
      y: h,
      turn: (-side * Math.PI) / 2,
      width: d,
    })
  }
}
