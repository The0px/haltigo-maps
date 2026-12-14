import type { MeshBasicMaterial } from 'three'
import { clamp } from '../../shared/geo'
import { underground, type Rail } from '../map/railNetwork'
import { Batch } from '../city/batch'
import { atProvidence, parapet } from '../city/viaduct'
import { atPigesMouth, openJunction, pigesJunction } from '../city/piges'
import { offset, point, type Frame } from '../city/space'
import { bridge, frame } from './path'
import { trackLimit } from './alignment'
import { buildHall } from './hall'
import { palais } from './palais'
import { waterloo } from './waterloo'
import {
  archPoint,
  halls,
  furniture,
  laneEdge,
  nameboards,
  platform,
  platformEnd,
  trackGap,
  spanRoof,
  stationPlans,
  stationWalls,
  wall,
  type Board,
  type Stop,
} from './stations'

export type { Board } from './stations'
export const sectionLength = 72
const steel = '#475565',
  gunmetal = '#292f3a'
type Pair = [Frame, Frame]
// Keep the right-hand rail first for all roadside equipment and meshes.
// The driver's eye stays on f, even on the left-running branch.
const pair = (f: Frame, gap: number): Pair =>
  gap < 0 ? [offset(f, -gap), f] : [f, gap ? offset(f, -gap) : f]
function lighting(m: number) {
  const wave = 0.5 + 0.5 * Math.cos((m * Math.PI) / 6)
  return 0.24 + 1.01 * wave ** 2
}
function tunnelSide(g: Batch, a: Frame, b: Frame, side: number, l: number, r: number) {
  const x = (u: number) => side * u
  wall(g, a, b, x(2.86), -0.25, 4.55, '#716f6d', 'cement', 0.12, (l + r) * 0.57)
  g.strip(a, b, x(2.86), 4.55, x(1.81), 5.64, '#565761', l, r, 'cement')
  g.strip(a, b, x(1.84), -0.12, x(1.84), 0.4, '#43434a', l, r)
  g.strip(a, b, x(1.84), 0.4, x(2.87), 0.4, '#8b8377', l, r, 'pavers')
  g.strip(a, b, x(1.85), 0.41, x(1.92), 0.41, '#edc16c', l, r)
  for (const y of [0.66, 0.89, 1.14, 3.27, 3.53]) {
    g.strip(a, b, x(2.67), y, x(2.67), y + 0.096, '#202027', l, r)
    g.strip(a, b, x(2.67), y + 0.096, x(2.87), y + 0.096, '#47444a', l, r)
  }
  g.strip(a, b, x(2.84), 1.6, x(2.84), 1.83, '#b67b50', l, r)
  g.strip(a, b, x(2.84), 1.83, x(2.84), 1.92, '#ffdea4', l, r)
  g.beam(a, b, x(2.78), 3.88, 0.18, 0.27, gunmetal, l, r)
}

function rails(g: Batch, a: Frame, b: Frame, tunnel: boolean, street: boolean, l: number, r: number) {
  const dark = tunnel ? '#857e7c' : '#b0a698'
  if (street) g.strip(a, b, -1.7, -0.053, 1.7, -0.053, '#d7a185', l, r, 'pavers')
  else g.strip(a, b, -1.65, -0.153, 1.65, -0.153, dark, l, r, 'ballast')
  for (const x of [-0.5, 0.5]) {
    g.strip(a, b, x - 0.16, -0.142, x + 0.16, -0.142, '#473c33', l, r)
    g.strip(a, b, x - 0.084, -0.014, x + 0.085, -0.014, '#6a5046', l, r)
    g.beam(a, b, x, -0.06, 0.073, 0.1, '#86675b', l, r)
    g.strip(a, b, x - 0.05, 0.093, x + 0.05, 0.093, '#f3f6fa', l * 1.14, r * 1.14)
    for (const edge of [x - 0.05, x + 0.05]) g.strip(a, b, edge, 0.027, edge, 0.093, '#b7b3af', l, r)
  }
  g.beam(a, b, 0, 4.92, 0.025, 0.026, '#473f3d', l, r)
  if (!tunnel) g.strip(a, b, -0.011, 5.75, 0.011, 5.785, steel)
}

function portal(g: Batch, tracks: Pair, stop: Stop | undefined, interior: boolean, gap: number) {
  const center = offset(tracks[0], -gap * 0.5)
  const half = stop && !stop.island ? 4.9 : 2.86
  for (const [i, t] of tracks.entries()) {
    const side = i === 0 ? 1 : -1
    const width = interior ? Math.max(0.14, half - 2.86) : 0.95
    const x = side * half
    g.box(t, x + side * (interior ? -0.5 : 0.5) * width, -0.23, 0, width, 5.97, 0.29, '#776f67')
    g.quad(
      point(t, x, 4.52),
      point(t, x, 5.74),
      point(t, x - side * 1.1, 5.74),
      point(t, x - side * 1.1, 5.59),
      '#706e68',
    )
    if (!interior) {
      const p = (u: number, h: number, z: number) => point(t, x + u * side, h, z)
      for (const d of [-1, 1]) {
        g.quad(
          p(0.45, -0.35, 0),
          p(4, -0.35, d * 9),
          p(4, 1.73, d * 9),
          p(0.45, 6.65, 0),
          '#a69b91',
          0.52,
          1,
          'cement',
        )
        g.quad(p(0.5, 6.6, 0), p(4, 1.71, d * 9), p(4, 1.95, d * 9), p(0.5, 6.87, 0), '#d0cfc4')
      }
    }
  }
  if (!interior) {
    const w = 2 * half + gap + 1.92
    g.box(center, 0, 5.62, 0, w, 1.16, 0.54, '#8e8881')
    g.box(center, 0, 6.75, 0, w + 0.2, 0.19, 0.68, '#ccccc0')
    g.box(center, 0, 5.75, -0.29, 1.35, 0.22, 0.11, '#ffcf36')
  }
}

function infrastructure(
  g: Batch,
  tracks: Pair,
  gap: number,
  idx: number,
  tunnel: boolean,
  deck: boolean,
  stop: Stop | undefined,
  s: number,
  street: boolean,
) {
  const f = tracks[0]
  if (stop) {
    furniture(g, f, stop, idx, s - stop.s)
    spanRoof(g, f, stop)
  } else if (tunnel) {
    for (const [i, t] of tracks.entries()) {
      const side = i === 0 ? 1 : -1
      g.box(t, side * 2.75, 0, 0, 0.2, 4.56, 0.16, '#484550')
      g.quad(
        point(t, side * 2.87, 4.53),
        point(t, side * 2.67, 4.5),
        point(t, side * 1.73, 5.44),
        point(t, side * 1.81, 5.64),
        '#444047',
      )
      for (const h of [0.57, 3.16]) g.box(t, 2.66 * side, h, 0, 0.39, 0.066, 0.12, '#8f8985')
      if (idx % 2 === 0) {
        g.box(t, side * 2.56, 3.88, 0, 0.22, 0.155, 2.46, '#ffedb9', 1.72)
        g.box(t, side * 2.63, 1.81, 0, 0.14, 0.21, 0.33, '#f3dfb2', 1.34)
        g.box(t, side * 2.7, 0.58, 1.25, 0.25, 0.96, 0.53, '#544947')
        g.box(t, side * 2.55, 1.09, 1.25, 0.08, 0.28, 0.21, '#d89931')
      }
    }
    g.box(f, -gap * 0.5, 5.45, 0, gap + 3.62, 0.19, 0.22, '#363742')
  } else if (deck) {
    for (const [i, t] of tracks.entries())
      if (!openJunction(t, i ? -2.52 : 2.52))
        g.box(t, i ? -2.52 : 2.52, 0.23, 0, 0.12, 1.08, 0.12, steel)
  }
  if (idx % 4) return
  if (
    !tunnel &&
    deck &&
    (openJunction(tracks[0], 2.47) || openJunction(tracks[1], -2.47) || atPigesMouth(f))
  )
    return
  if (!tunnel && (!stop || stop.canopy === 'street' || stop.canopy === 'shelter')) {
    if (stop) {
      for (const [i, t] of tracks.entries()) {
        const x = (i ? -1 : 1) * (stop.island ? 2.36 : 4.39)
        g.box(t, x, -0.16, 0, 0.136, 6.34, 0.138, steel)
      }
      g.box(f, -gap * 0.5, 5.91, 0, gap + (stop.island ? 4.8 : 8.9), 0.088, 0.123, steel)
    } else {
      const width = street ? 2.1 : 2.47
      const pole = street ? '#3f4a58' : deck ? '#964b34' : '#526273'
      for (const [i, t] of tracks.entries()) {
        const side = i ? -1 : 1,
          x = side * width
        g.box(t, x, -0.18, 0, 0.152, 6.56, 0.167, pole)
        g.box(t, x, -0.11, 0, 0.44, 0.49, 0.5, '#aaa9a1')
        g.box(t, x, 1.24, 0, 0.18, 0.22, 0.21, '#f2cc71')
        g.box(t, x, 2.04, 0, 0.185, 0.4, 0.19, '#e3e1d8')
        if (street) {
          g.box(t, x + side * 0.72, 6.24, 0, 1.58, 0.08, 0.11, pole)
          g.box(t, x + side * 1.42, 6.18, 0, 0.7, 0.14, 0.31, '#ebe5cf')
        } else {
          g.quad(
            point(t, x, 4.88),
            point(t, x, 5.08),
            point(t, x - 1.08 * side, 5.94),
            point(t, x - 1.28 * side, 5.94),
            pole,
          )
        }
      }
      g.box(f, -gap * 0.5, 5.92, 0, gap + width * 2 + 0.15, street ? 0.047 : 0.146, 0.13, pole)
    }
  }
  for (const t of tracks[0] === tracks[1] ? [tracks[0]] : tracks) {
    g.box(t, 0, 4.94, 0, 0.06, tunnel ? 0.55 : 1.04, 0.074, steel)
    g.box(t, 0, 4.94, 0, 1.12, 0.071, 0.103, steel)
    if (!tunnel) g.box(t, 0, 5.71, 0, 0.19, 0.12, 0.17, '#806348')
  }
}

// On street-running sections the rails are embedded in paving. The
// named limits also work when a service runs in the opposite direction.
export function streetRunning(rail: Rail, s: number) {
  const stops = rail.names
  if (!stops) return false
  const near = rail.offsets.findIndex((o) => o > s)
  const index = near === -1 ? stops.length - 1 : near
  const before = stops[Math.max(0, index - 1)]
  const after = stops[index]
  if ([before, after].some((n) => ['Tirou', 'Sambre', 'Gare Centrale'].includes(n))) return true
  if (rail.line === 'M3') return ![before, after].some((n) => ['Palais', 'Piges'].includes(n))
  if (rail.line === 'M2')
    return [before, after].some((n) =>
      [
        'Coron du Berger',
        'Surschiste',
        'Route de Thuin',
        'Jonction',
        'Rue de la Station',
        'Monument',
      ].includes(n),
    )
  return false
}

function road(g: Batch, a: Frame, b: Frame, side: number, edgeA: number, edgeB: number) {
  const start = (x: number, y: number) => point(a, side * (edgeA + x), y)
  const end = (x: number, y: number) => point(b, side * (edgeB + x), y)
  g.quad(
    point(a, side * 1.69, -0.06),
    start(3.36, -0.06),
    end(3.36, -0.06),
    point(b, side * 1.69, -0.06),
    '#888f99',
    0.94,
    0.97,
    'asphalt',
  )
  for (const offset of [0, 3.14])
    g.quad(
      start(offset, -0.044),
      start(offset + 0.1, -0.044),
      end(offset + 0.1, -0.044),
      end(offset, -0.044),
      '#faf6e9',
    )
  g.quad(start(3.36, -0.065), start(3.36, 0.065), end(3.36, 0.065), end(3.36, -0.065), '#918f8e')
  g.quad(
    start(3.36, 0.065),
    start(4.98, 0.065),
    end(4.98, 0.065),
    end(3.36, 0.065),
    '#d6c6b6',
    1,
    1,
    'pavers',
  )
}
// In the cuttings west of Moulin the lower walls, planted slopes and fence
// follow the actual curve. Ground level eases down to the edge of a viaduct.
function cutting(g: Batch, a: Frame, b: Frame, side: number) {
  const p = (f: Frame, n: number) => {
    const height = clamp(1 - f.y / 0.55, 0, 1) * clamp(Math.min(-f.x - 4220, f.x + 9540) / 70, 0, 1)
    const crown = height * (3.46 + Math.sin(f.x * 0.034) * 0.76 + Math.cos(0.067 * f.z + side) * 0.32)
    const at = (x: number, y: number) => point(f, x * side, y)
    switch (n) {
      case 0:
        return at(3.21, -0.43)
      case 1:
        return at(3.21, height * 1.14 - 0.22)
      case 2:
        return at(3.54, height * 1.14 - 0.22)
      case 3:
        return at(8.95, crown)
      default:
        return at(14.86, -0.45)
    }
  }
  for (let i = 0; i < 4; i++) {
    const green = i > 1
    g.quad(
      p(a, i),
      p(b, i),
      p(b, i + 1),
      p(a, i + 1),
      green ? '#daedb3' : '#a09783',
      i === 1 ? 1.12 : 0.59,
      green ? 1.28 : 0.97,
      green ? 'verdure' : 'cement',
    )
  }
}
function viaduct(g: Batch, from: Pair, to: Pair, stop: boolean, s: number, t: number) {
  for (const [i, side] of [1, -1].entries()) {
    const a = from[i],
      b = to[i]
    const x = side * 2.52
    if (atProvidence(from[0]) && a.y > 5.85) {
      parapet(g, a, b, side, s, t)
      continue
    }
    g.strip(a, b, side * 2.87, -0.91, side * 2.87, -0.16, '#aba8a0')
    if (stop || openJunction(a, x)) continue
    g.beam(a, b, x, -0.19, 0.4, 0.55, '#a8a095')
    for (const y of [0.65, 0.95, 1.28]) g.beam(a, b, x, y, 0.095, 0.08, '#586474')
  }
}
function cover(g: Batch, from: Pair, to: Pair, stop: Stop | undefined, l: number, r: number) {
  const h = 5.63
  const x = stop ? (stop.island ? 2.75 : 4.85) : 1.83
  g.quad(
    point(from[0], x, h),
    point(from[1], -x, h),
    point(to[1], -x, h),
    point(to[0], x, h),
    stop ? '#555155' : '#48464c',
    l,
    r,
    'dark',
  )
}
function buffer(g: Batch, f: Frame) {
  for (const side of sidesOfTrack) {
    const x = side * 0.51
    g.box(f, x, 0.08, 0, 0.15, 0.8, 0.15, steel)
    g.quad(point(f, x, 0.12, -1), point(f, x, 0.12, -0.78), point(f, x, 0.82), point(f, x, 1), steel)
  }
  g.box(f, 0, 0.76, 0, 1.96, 0.29, 0.26, '#d3412e')
  for (const x of [-0.68, 0, 0.68]) g.box(f, x, 0.76, -0.15, 0.31, 0.29, 0.044, '#fff5d5')
}
const sidesOfTrack = [-1, 1]

// The two outside tracks leave Palais beside the active tracks before
// merging into the junctions. Keep walls, poles and wires outside them.
export function bypassOffset(palais: Stop | undefined, s: number) {
  if (!palais) return 0
  const v = clamp(1 - (Math.abs(s - palais.s) - palais.half - 3) / 38, 0, 1)
  return halls.Palais.bypass * v * v * (3 - 2 * v)
}
function widen(pair: Pair, d: number): Pair {
  return d > 0 ? [offset(pair[0], d), offset(pair[1], -d)] : pair
}

export function makeSection(rail: Rail, index: number, material?: MeshBasicMaterial) {
  const g = new Batch(),
    boards: Board[] = []
  const start = index * sectionLength,
    limit = trackLimit(rail),
    end = Math.min(start + sectionLength, limit)
  if (start >= end) return { mesh: g.finish(material), boards }
  const stops = stationPlans(rail).filter(
    (c) =>
      c.s + c.half + 100 + (c.piges?.extension ?? 0) >= start &&
      c.s - c.half - 100 - (c.piges?.extension ?? 0) <= end,
  )
  const junction = stops.find((c) => c.hall === halls.Palais)
  const extra = (s: number) => bypassOffset(junction, s)
  const at = (s: number) => stops.find((c) => Math.abs(s - c.s) <= c.half)
  const inside = (s: number) => underground(rail, clamp(s, 0, rail.path.total))
  const gap = (s: number) => trackGap(rail, stops, s)
  const tracks = (s: number) => pair(frame(rail, s), gap(s))
  if (end === limit && rail.cab?.buffer) for (const f of new Set(tracks(end))) buffer(g, f)
  const cuts = new Set<number>([end])
  for (let m = start + 2; m < end; m += 2) cuts.add(m)
  const boundaries = [...(rail.tunnels ?? []), ...(rail.bridges ?? [])].flat()
  for (const s of boundaries) if (start < s && s < end) cuts.add(s)
  for (const s of (rail.tunnels ?? []).flat())
    if (
      s >= start &&
      s < end &&
      s > 0 &&
      s < rail.path.total &&
      !(rail.cab && rail.line === 'M2' && atPigesMouth(frame(rail, s)))
    )
      portal(g, widen(tracks(s), extra(s)), at(s), false, Math.abs(gap(s)) + 2 * extra(s))
  for (const stop of stops) {
    const { s, half } = stop
    if (stop.piges && (rail.line === 'M2' || rail.line === 'M3')) {
      const fork = s + stop.piges.west * 82
      if (fork >= start && fork < end) pigesJunction(g, rail.line)
    }
    if (stop.hall && s >= start && s < end) {
      const hall = buildHall(g, frame(rail, s), stop, boards)
      if (stop.name === 'Palais') palais(hall)
      else waterloo(hall)
    }
    for (const t of [s - half, s + half]) {
      if (!stop.hall && t >= start && t < end) {
        const f = tracks(t)
        if (inside(t)) portal(g, f, stop, true, Math.abs(gap(t)))
        platformEnd(g, f[0], stop, t > s)
      }
      if (t > start && t < end) cuts.add(t)
    }
    if (stop.hall) continue
    const signs = [s - Math.min(20, half - 1), s + Math.min(12, half - 1)]
    if (half > 53) signs.push(s - half + 12, s + half - 12)
    for (const t of signs) if (t >= start && t < end) nameboards(g, tracks(t)[0], stop, boards)
  }
  let last = start,
    a = tracks(start)
  for (const m of [...cuts].sort((a, b) => a - b)) {
    const b = tracks(m),
      s = (m + last) / 2
    const tunnel = inside(s),
      stop = at(s),
      deck = !tunnel && (bridge(rail, s) || a[0].y > 0.15 || b[0].y > 0.15)
    const street = !tunnel && !deck && streetRunning(rail, s)
    const intensity = (p: number) =>
      tunnel ? (stop ? 0.87 + 0.19 * lighting(p) : lighting(p)) : stop ? 0.86 : 1.07
    const l = intensity(last),
      r = intensity(m)
    const outerA = widen(a, extra(last)),
      outerB = widen(b, extra(m))
    const width = stop && !stop.island ? 4.94 : 2.86
    const edgeA = street ? laneEdge(stops, last) : 0,
      edgeB = street ? laneEdge(stops, m) : 0
    g.quad(
      point(outerA[0], width, -0.164),
      point(outerA[1], -width, -0.164),
      point(outerB[1], -width, -0.164),
      point(outerB[0], width, -0.164),
      tunnel ? '#5e5955' : '#b6a996',
      l,
      r,
      'ballast',
    )
    for (const i of [0, 1]) {
      const side = i === 0 ? 1 : -1
      if (i === 0 || a[0] !== a[1] || b[0] !== b[1]) rails(g, a[i], b[i], tunnel, street, l, r)
      if (street) road(g, a[i], b[i], side, edgeA, edgeB)
      else if (!tunnel && rail.line === 'M2' && a[i].x < -4220 && a[i].x > -9540 && a[i].y < 0.72)
        cutting(g, a[i], b[i], side)
      if (stop?.hall) continue
      if (outerA !== a || outerB !== b) {
        for (const x of [-0.5, 0.5]) {
          g.strip(outerA[i], outerB[i], x - 0.07, -0.012, x + 0.07, -0.012, '#765546', l, r)
          g.strip(outerA[i], outerB[i], x - 0.05, 0.088, x + 0.05, 0.088, '#ebebef', l, r)
        }
        g.strip(outerA[i], outerB[i], -0.015, 4.92, 0.015, 4.94, steel)
      }
      if (stop) stationWalls(g, a[i], b[i], stop, side, s, tunnel, l, r)
      else if (tunnel) tunnelSide(g, outerA[i], outerB[i], side, l, r)
    }
    if (stop?.hall) {
      a = b
      last = m
      continue
    }
    if (stop?.canopy === 'arch' && !tunnel) {
      for (let i = 0; i < 12; i++)
        g.quad(
          archPoint(a[0], stop, i),
          archPoint(b[0], stop, i),
          archPoint(b[0], stop, i + 1),
          archPoint(a[0], stop, i + 1),
          '#c3d6d7',
          0.54,
          0.87,
          'grille',
        )
    } else if (tunnel || stop?.canopy === 'truss') cover(g, outerA, outerB, stop, l, r)
    if (stop) platform(g, a[0], b[0], stop, s, tunnel, l, r)
    if (deck) viaduct(g, outerA, outerB, !!stop, last, m)
    a = b
    last = m
  }
  for (let j = 0; j < 96; j++) {
    const s = start + 0.75 * j
    if (s >= end) break
    const t = tracks(s),
      f = t[0],
      stop = at(s),
      tunnel = inside(s)
    const deck = !tunnel && (bridge(rail, s) || f.y > 0.15)
    const street = !tunnel && !deck && streetRunning(rail, s)
    const lit = tunnel && !stop ? lighting(s) : 1
    if (!street)
      for (const track of t[0] === t[1] ? [f] : t) {
        // Three exposed faces per tie. Its ends are sunk into the ballast.
        const p = (x: number, h: number, d: number) => point(track, x, h, d)
        const shade = tunnel ? '#8f8171' : '#c7c1af'
        const l = lit * (j % 3 === 0 ? 0.81 : 1)
        g.quad(
          p(-0.99, -0.029, -0.115),
          p(0.99, -0.029, -0.115),
          p(0.99, -0.029, 0.115),
          p(-0.99, -0.029, 0.115),
          shade,
          l,
          0.82 * l,
          'cement',
        )
        g.quad(
          p(-0.99, -0.15, -0.115),
          p(0.99, -0.15, -0.115),
          p(0.99, -0.029, -0.115),
          p(-0.99, -0.029, -0.115),
          shade,
          0.32 * l,
          0.64 * l,
        )
        for (const x of [-0.69, 0.69])
          g.quad(
            p(x - 0.065, -0.015, -0.09),
            p(x + 0.065, -0.015, -0.09),
            p(x + 0.065, -0.015, 0.09),
            p(x - 0.065, -0.015, 0.09),
            '#614639',
            l,
          )
      }
    const spread = stop?.hall ? 0 : extra(s)
    const outer = widen(t, spread)
    if (spread > 0.45)
      for (const side of outer)
        g.quad(
          point(side, -0.99, -0.058, -0.101),
          point(side, 0.99, -0.058, -0.101),
          point(side, 0.99, -0.058, 0.101),
          point(side, -0.99, -0.058, 0.101),
          '#8f827b',
          lit,
        )
    if (j % 8 === 0 && !stop?.hall)
      infrastructure(
        g,
        outer,
        Math.abs(gap(s)) + spread * 2,
        Math.round(s / 6),
        tunnel,
        deck,
        stop,
        s,
        street,
      )
    if (deck && f.y > 1.1 && j % 32 === 0)
      g.box(f, -Math.abs(gap(s)) * 0.5, -f.y - 0.4, 0, 2.28, f.y, 1.7, '#959e9f')
  }
  return { mesh: g.finish(material), boards }
}
