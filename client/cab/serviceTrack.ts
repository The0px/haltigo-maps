import { CanvasTexture, Group, Mesh, MeshBasicMaterial, SRGBColorSpace } from 'three'
import { served, type TripResult } from '../../shared/transit'
import { Batch } from '../city/batch'
import { parkedCar } from '../city/streets'
import { building } from './facades'
import { tree } from '../city/blocks'
import { place, point, type Frame } from '../city/space'
import { lineColor } from '../transit/common'
import { nameBoard, signGeometry } from './signs'
import { stationYard } from './stationYard'
import { rails, steel } from './rails'
import { tunnelProfile, tunnelStep as step } from '../../shared/tunnelProfile'
import { cabDistance, type ServiceCourse } from '../../shared/serviceCourse'

export const span = 72
// Seal the widening where the running tunnel joins the platform hall.
function endWall(g: Batch, f: Frame, tone: string) {
  for (const sign of [-1, 1]) {
    const p = (x: number, y: number) => point(f, x * sign, y)
    g.quad(p(3.85, -0.26), p(5.7, -0.26), p(5.7, 4.35), p(3.85, 4.35), '#75808c', 0.48, 0.93, 'cement')
    g.triangle(p(3.85, 4.35), p(5.7, 4.35), p(2.1, 5.97), '#4e5761', 0.91, 0.54)
    g.box(f, 4.013 * sign, -0.26, 0, 0.225, 4.64, 0.18, '#434956', 0.83, true)
    g.box(f, 4.014 * sign, 1.37, 0, 0.236, 0.29, 0.198, tone, 1, true)
    g.box(f, 4.74 * sign, 3.8, 0, 0.914, 0.104, 0.082, '#ffe9b8', 1.72, true)
  }
}
function passage(
  g: Batch,
  a: Frame,
  b: Frame,
  station: boolean,
  tone: string,
  light: number,
  lamp: boolean,
) {
  const half = station ? 5.7 : 3.85
  for (const s of [-1, 1]) {
    const x = half * s
    g.strip(
      a,
      b,
      x,
      -0.36,
      x,
      4.35,
      station ? '#d1dce4' : '#585965',
      light,
      light,
      station ? 'porcelain' : 'cement',
    )
    g.strip(a, b, x, 4.35, 2.1 * s, 5.97, '#494c56', light, 0.3, 'cement')
    g.strip(a, b, x - s * 0.011, 1.37, x - s * 0.011, 1.66, tone, light)
    g.beam(a, b, x - s * 0.126, 0.74, 0.18, 0.146, steel, 0.8)
    g.beam(a, b, x - s * 0.228, 3.98, 0.37, 0.22, '#202938', light)
    if (lamp) {
      g.box(a, x - s * 0.303, 3.96, 1.5, 0.18, 0.17, 1.94, '#fff1c8', 1.8, true)
      g.box(a, x - s * 0.061, -0.19, 0, 0.112, 4.41, 0.2, steel, light, true)
    }
  }
  g.strip(a, b, -2.1, 5.97, 2.1, 5.97, '#30313d', 0.5)
  g.strip(a, b, -half, -0.26, half, -0.26, '#2d3237', 0.5)
}

function platform(
  g: Batch,
  a: Frame,
  b: Frame,
  height: number,
  edge: number,
  light: number,
  post: boolean,
  accent: string,
) {
  g.strip(a, b, edge, -0.25, edge, height, '#80868a', light * 0.62, light, 'cement')
  g.strip(a, b, edge, height, edge + 3.45, height, '#d7cdbf', light, light, 'pavers')
  g.strip(a, b, edge, height + 0.008, edge + 0.16, height + 0.008, '#fff4d8', light)
  g.strip(
    a,
    b,
    edge + 0.32,
    height + 0.01,
    edge + 0.57,
    height + 0.01,
    '#f4cb69',
    light,
    light,
    'tactile',
  )
  if (post) {
    g.box(a, edge + 2.42, height, 0, 0.161, 3.23, 0.154, steel, light, true)
    g.box(a, edge + 1.97, height + 2.98, 0, 2.2, 0.15, 0.143, '#596370', light, true)
  }
  g.beam(a, b, edge + 1.95, height + 3.14, 3.29, 0.135, '#a9b4be', light)
  g.beam(a, b, edge + 0.292, height + 3.112, 0.093, 0.178, accent, light)
  g.beam(a, b, edge + 0.59, height + 3.056, 0.098, 0.066, '#fffae5', 1.6)
}

function shelter(g: Batch, f: Frame, edge: number, accent: string) {
  const x = edge + 1.55
  for (const side of [-1, 1]) {
    g.box(f, x + 0.74, 0.16, side * 1.95, 0.091, 2.473, 0.094, steel, 1, true)
    g.box(f, x, 0.16, side * 1.95, 1.46, 2.09, 0.046, '#a3bcc7', 0.91, true)
    g.box(f, x, 1.36, side * 1.95, 1.53, 0.1, 0.057, accent, 1, true)
    g.box(f, x + 0.232, 0.16, side * 0.88, 0.379, 0.4, 0.136, steel, 1, true)
  }
  g.box(f, x, 2.602, 0, 2.21, 0.124, 4.42, steel, 1, true)
  g.box(f, x - 1.11, 2.593, 0, 0.048, 0.155, 4.43, accent, 1, true)
  g.box(f, x + 0.254, 0.55, 0, 0.493, 0.091, 2.365, '#8e6043', 1, true)
}

function pavement(g: Batch, a: Frame, b: Frame, edge: number, width: number, level = 0.135) {
  const outer = edge + Math.sign(edge) * width
  g.strip(a, b, edge, -0.295, edge, level, '#8e8d8a')
  g.strip(a, b, edge, level, outer, level, '#c8bfb4', 1, 1, 'pavers')
  g.strip(a, b, edge, level + 0.009, edge + 0.15 * Math.sign(edge), level + 0.009, '#efe8da')
  g.strip(a, b, outer, level, outer, -0.4, '#aaa7a2')
}

function lamppost(g: Batch, f: Frame, x: number) {
  const side = Math.sign(x)
  g.box(f, x, -0.24, 0, 0.138, 6.32, 0.133, steel, 1, true)
  g.box(f, x, -0.18, 0, 0.24, 0.69, 0.25, '#68717b', 1, true)
  g.rod(point(f, x, 5.9), point(f, x - 1.42 * side, 6.33), 0.053, steel)
  g.box(f, x - 1.61 * side, 6.23, 0, 0.91, 0.14, 0.315, '#58616a', 1, true)
  g.box(f, x - 1.61 * side, 6.19, 0, 0.766, 0.052, 0.274, '#fff2dc', 1.45)
}

// Schematic routes have no street alignment. Keep the illustrative scene
// independent of any place data and out of the vehicle's turning circle.
function backdropRow(g: Batch, f: Frame, s: number, train: boolean) {
  const sign = s % 24 === 0 ? -1 : 1
  const side = sign * (train ? 17 : 11)
  const [x, , z] = point(f, side, 0)
  tree(g, Math.round(x), Math.round(z), true)
  if (train || s % 36 === 0) return
  const path: number[] = []
  for (const [across, along] of [
    [0, 5],
    [0, -5],
    [8, -5],
    [8, 5],
  ]) {
    const [u, , v] = point(f, side + sign * (across + 5), 0, along)
    path.push(u, v)
  }
  const seed = Math.abs(s / 12)
  building(g, ['building', 7 + (seed % 5), path, null, [0, 'house']], seed, true)
}

function stopSign(g: Batch, f: Frame, trip: TripResult, index: number, edge: number, height: number) {
  const line = trip.line,
    width = line.mode === 'bus' ? 2.29 : 3.03
  const x = edge + 0.08 + width / 2,
    y = height + (line.mode === 'bus' ? 2.18 : 2.39)
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 192
  nameBoard(
    canvas.getContext('2d', { alpha: false })!,
    line.name,
    trip.calls[index].stop.name,
    false,
    lineColor(line),
  )
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 2
  g.box(f, x, height, 0, 0.082, y - height, 0.083, steel, 1, true)
  g.box(
    f,
    x,
    y - width * 0.09375 - 0.047,
    0,
    width + 0.087,
    width * 0.1875 + 0.094,
    0.139,
    steel,
    1,
    true,
  )
  const geometry = signGeometry([{ at: f, index, x, y, turn: 0, width }])
  return new Mesh(geometry, new MeshBasicMaterial({ map: texture }))
}

// Stream only the few hundred metres around the vehicle. Geometry stays in
// local metres even for a train travelling from the coast to the Ardennes.
export function serviceTrack(
  course: ServiceCourse,
  trip: TripResult,
  tunnels: boolean,
  simple: boolean,
  streetScene = simple,
) {
  const { stops, centerline: position, heading, vehicle } = course
  const { mode, operator, color } = trip.line
  const bus = mode === 'bus',
    train = mode === 'train',
    tram = mode === 'tram'
  const metro = mode === 'metro' && operator === 'stib'
  const gauge = operator === 'delijn' || course.family === 'bn' ? 1 : 1.435
  const edge = bus ? 1.758 : vehicle.width * 0.5 + 0.296
  const height = train ? 0.76 : metro ? 0.926 : bus ? 0.165 : 0.33
  const back = bus ? 10 : train ? 93 : 28
  const forward = bus ? 11 : train ? 42 : 25
  const dark = tunnels ? tunnelProfile(trip, course).inside : () => false
  const calls = stops.map((s, index) => ({ s, index })).filter(({ index }) => served(trip.calls[index]))
  const wire = !bus && !metro
  const signDistance = bus ? 10 : 17
  function section(id: number, material: MeshBasicMaterial, part = course.direction(id * span)) {
    const from = id * span
    const to = from + span
    const nearby = calls.filter(
      (v) =>
        v.s >= part.from && v.s <= part.to && v.s + forward >= from - step && v.s - back <= to + step,
    )
    const inStation = (s: number) => nearby.some((v) => s >= v.s - back && s < v.s + forward)
    const anchor = position(from, part)
    const group = new Group()
    const g = new Batch()
    function frame(s: number) {
      const { east, south } = cabDistance(anchor, position(s, part))
      return place(east, south, heading(s, part))
    }
    let a = frame(from)
    for (let s = from; s < to; s += step) {
      const mid = s + step / 2
      const b = frame(s + step)
      const station = inStation(mid)
      const tunnel = dark(mid)
      const lamp = s % 9 === 0
      const light = tunnel ? (station ? 0.91 : lamp ? 0.68 : 0.39) : 1
      if (tunnel) {
        passage(g, a, b, station, color, light, lamp)
        if (station) {
          if (!inStation(mid - step) && dark(mid - step)) endWall(g, a, color)
          if (!inStation(mid + step) && dark(mid + step)) endWall(g, b, color)
        }
      }
      if (bus) {
        g.strip(a, b, tunnel ? -3.76 : -4.82, 0, edge, 0, '#616778', light, light, 'asphalt')
        if (s % 6 === 0) g.strip(a, b, -1.708, 0.012, -1.604, 0.012, '#f6f0dc', light)
        g.strip(a, b, 1.585, 0.012, 1.683, 0.012, station ? '#ffd965' : '#f6f0dc', light)
        if (!tunnel) {
          pavement(g, a, b, edge, station ? 3.25 : 2.45, 0.16)
          pavement(g, a, b, -4.82, 2.38)
          if (s % 33 === 0 && !station) lamppost(g, a, 2.37)
          if (!station && s % 24 === 0) {
            g.strip(a, b, 1.08, 0.012, 1.42, 0.012, '#434856')
            for (let i = 0; i < 5; i++)
              g.box(a, 1.25, 0.015, 0.75 + i * 0.32, 0.35, 0.018, 0.048, '#898b8f')
          }
        }
      } else {
        const street = tram && !tunnel
        rails(g, a, b, tunnel, street, light, light, gauge, wire)
        if (street) {
          if (!station) pavement(g, a, b, 1.71, 2.14)
          pavement(g, a, b, -1.71, 2.1)
          if (!station && s % 36 === 0) lamppost(g, a, 2.39)
        } else if (!tunnel) {
          for (const side of [-1, 1]) {
            if (side > 0 && station) continue
            g.strip(a, b, 1.65 * side, -0.153, 2.98 * side, -0.29, '#948c7e', 1, 0.82, 'ballast')
            g.beam(a, b, 2.92 * side, -0.27, 0.34, 0.186, '#a5a29a')
            if (streetScene && (!train || simple))
              g.strip(a, b, 3.11 * side, -0.311, 5.02 * side, -0.396, '#869458', 0.74, 1.15, 'verdure')
            if (s % 18 === 0) g.box(a, 2.92 * side, -0.164, 0, 0.137, 0.64, 0.212, '#ebede3', 1, true)
          }
          if (!station && s % 78 === 0) {
            g.box(a, 3.5, -0.367, 0, 0.61, 1.72, 1.36, '#98a3a6', 1, true)
            g.box(a, 3.5, 1.351, 0, 0.73, 0.071, 1.47, steel)
          }
        }
        if (!street) {
          for (let index = 0; index < 4; index++) {
            const along = (index + 0.5) / 4
            const f = place(
              a.x + (b.x - a.x) * along,
              a.z + (b.z - a.z) * along,
              (Math.atan2(a.sin + b.sin, a.cos + b.cos) * 180) / Math.PI,
            )
            g.box(f, 0, -0.139, 0, 2.32, 0.081, 0.188, '#92877c', light, true)
          }
        }
        if (station) {
          // A support between the driver and the station name can obscure
          // several letters while the vehicle is stopped at the platform.
          const visiblePost =
            lamp && !nearby.some(({ s: stop }) => s > stop + 3 && s <= stop + signDistance + 1)
          platform(g, a, b, height, edge, light, visiblePost, color)
        }
        if (wire && !tunnel && s % 36 === 0) {
          g.box(a, -2.5, -0.05, 0, 0.129, 6.14, 0.141, steel, 1, true)
          g.box(a, -1.2, 5.77, 0, 3.21, 0.1, 0.085, steel)
          g.rod(point(a, -2.5, 4.75), point(a, -0.42, 5.8), 0.048, steel)
          g.rod(point(a, 0, 4.95), point(a, 0, 5.8), 0.025, steel)
        }
      }
      if (!tunnel) {
        if ((simple || !course.aligned(mid)) && s % 12 === 0) backdropRow(g, a, s, train)
        if (streetScene && !station) {
          if (bus && Math.abs(s + 12) % 42 === 0) {
            const [x, , z] = point(a, -3.78, 0)
            parkedCar(g, [x, z, heading(s, part) + 180], false, 0.02)
          }
          if (!train && s % 27 === 0) {
            const sign = s % 54 === 0 ? 1 : -1
            const [x, , z] = point(a, (bus && sign < 0 ? 6.18 : 3.37) * sign, 0)
            tree(g, x, z, true, 0.14, undefined, 0.56)
          }
        }
      }
      a = b
    }
    for (const { s, index } of nearby) {
      if (s < from || s >= to) continue
      if (train && !dark(s) && course.aligned(s))
        stationYard(g, frame(s), position(s, part), heading(s, part), height)
      if (bus) shelter(g, frame(s - 3.86), edge, color)
      group.add(stopSign(g, frame(s + signDistance), trip, index, edge, height))
    }
    group.add(g.finish(material))
    return { group, anchor }
  }
  return { section, dark }
}
