import type { Batch, Tile } from '../city/batch'
import { offset, point, type Frame } from '../city/space'
import type { Board } from './signs'
import type { Stop } from './stations'

export const sides = [-1, 1]
export const steel = '#3b404c',
  silver = '#a4a8ad',
  white = '#f4f4eb'
export const level = 0.77
// Positive x is the north side and positive d points towards the west.
// Keep the walls, stairs and signs in place when the vehicle reverses.
export function hallFrame(track: Frame, gap: number) {
  const centre = offset(track, -gap / 2)
  return centre.sin < 0 ? centre : { ...centre, sin: -centre.sin, cos: -centre.cos }
}

export function buildHall(g: Batch, track: Frame, stop: Stop, boards: Board[]) {
  const { gap, height } = stop.hall!
  const f = hallFrame(track, gap)
  const half = stop.half
  const forward = track.sin < 0 ? 1 : -1
  const place = (d: number, x = 0, y = 0) => offset(f, x, y, d)
  const at = (x: number, y: number, d: number) => point(f, x, y, d)
  const box = (x: number, y: number, d: number, w: number, h: number, l: number, c: string, lit = 1) =>
    g.box(f, x, y, d, w, h, l, c, lit, Math.min(w, h, l) <= 0.25)
  const deck = (
    left: number,
    right: number,
    y: number,
    d1: number,
    d2: number,
    c: string,
    tile?: Tile,
    light = 1,
    end = light,
  ) => {
    g.quad(at(left, y, d1), at(left, y, d2), at(right, y, d2), at(right, y, d1), c, light, end, tile)
  }
  const face = (
    x: number,
    bottom: number,
    top: number,
    d1: number,
    d2: number,
    colour: string,
    tile?: Tile,
    light = 1,
    end = light,
  ) => {
    g.quad(
      at(x, bottom, d1),
      at(x, bottom, d2),
      at(x, top, d2),
      at(x, top, d1),
      colour,
      light,
      end,
      tile,
    )
  }
  const poster = (
    type: Board['face'],
    x: number,
    y: number,
    d: number,
    w: number,
    h: number,
    turn: number,
    opposite = false,
  ) => {
    boards.push({
      face: type,
      index: stop.index,
      at: place(d),
      x,
      y,
      turn,
      width: w,
      height: h,
      opposite,
    })
  }
  function sign(
    type: 'name' | 'lines' | 'led' | 'exit',
    x: number,
    y: number,
    d: number,
    w: number,
    h: number,
    side: number,
    wall = false,
    hang = 0,
  ) {
    box(x, y - h / 2 - 0.032, d, wall ? 0.145 : w + 0.09, h + 0.064, wall ? w + 0.09 : 0.145, steel)
    if (wall) poster(type, x, y, d, w, h, (-side * Math.PI) / 2)
    else {
      for (const dir of [0, Math.PI]) poster(type, x, y, d, w, h, dir, side !== forward)
      if (hang > y + h / 2)
        for (const a of [-0.31, 0.31])
          box(x + a * w, y + h / 2, d, 0.045, hang - y - h / 2, 0.056, '#484749')
    }
  }
  function bench(x: number, d: number, len: number, side: number) {
    const dark = '#50535b'
    deck(x - 0.42, x + 0.42, level + 0.023, d - len * 0.52, d + len * 0.52, dark, undefined, 0.65, 0.89)
    for (const i of sides) box(x, level, d + len * 0.4 * i, 0.39, 0.42, 0.12, dark)
    for (let i = 0; i < 4; i++)
      box(x + (i - 1.5) * 0.132, level + 0.43, d, 0.118, 0.081, len, silver, i % 2 ? 0.79 : 1.04)
    box(x - side * 0.225, level + 0.52, d, 0.096, 0.34, len, '#999da1')
    box(x - side * 0.224, level + 0.85, d, 0.103, 0.052, len, '#dbdfe0')
  }
  function mirror(x: number, d: number, dir: number) {
    box(x, level, d, 0.06, 2.1, 0.06, steel)
    const circle = (r: number, i: number, z: number) =>
      at(x + r * Math.sin((i * Math.PI) / 8), 2.85 + r * Math.cos((i * Math.PI) / 8), d - z * dir)
    for (let i = 0; i < 16; i++) {
      g.quad(
        circle(0.44, i, 0),
        circle(0.44, i + 1, 0),
        circle(0.4, i + 1, 0.045),
        circle(0.4, i, 0.045),
        '#555e68',
      )
      g.triangle(
        circle(0.4, i, 0.045),
        circle(0.4, i + 1, 0.045),
        circle(0, 0, 0.07),
        i > 4 && i < 12 ? '#505662' : '#c6cfcc',
        0.85,
        1.35,
      )
    }
  }
  function shell(edge: number) {
    const width = gap / 2 + ('bypass' in stop.hall! ? stop.hall!.bypass : 0) + 2.86
    deck(-edge, edge, height, -half, half, '#242432', 'dark', 0.55)
    for (const s of sides) {
      box(0, 5.6, s * half, 2 * edge, Math.max(height - 5.58, 0.15), 0.17, '#36333a')
      for (const wing of sides) {
        box(
          (wing * (edge + width)) / 2,
          -0.19,
          s * half,
          edge - width,
          5.93,
          0.225,
          '#a8a39c',
          s > 0 ? 1 : 0.7,
        )
      }
    }
  }
  return {
    f,
    g,
    half,
    height,
    gap,
    forward,
    box,
    place,
    at,
    deck,
    face,
    poster,
    sign,
    bench,
    mirror,
    shell,
  }
}
export type Hall = ReturnType<typeof buildHall>
