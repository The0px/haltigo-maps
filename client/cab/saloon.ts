import type { Batch } from '../city/batch'
import { offset, place, point, type Frame } from '../city/space'
import { alloy, disc, enamel, graphite, sides, trim, tube } from './fittings'

import type { Stock } from '../../shared/fleet'
const rear = place(0, 0, 180)
const red = '#ee3929'
const floor = -1.406
export const partition = 0.69
export const saloonSign = { y: 0.439, distance: 2.85, w: 0.824, h: 0.244 }
const box = (
  g: Batch,
  f: Frame,
  x: number,
  y: number,
  d: number,
  w: number,
  h: number,
  l: number,
  c: string,
  lit = 1,
) => g.box(f, x, y, d, w, h, l, c, lit, true)

function bench(g: Batch, f: Frame, w: number, inner: number, cloth: string, handrail: string) {
  // One upholstered bench with a rolled lip, curved seat back and a
  // separate metal shell. The nearest rows alternate singles and doubles.
  const profile = [
    [-0.245, -0.999, 0.07, 0.44],
    [-0.27, -0.943, 0.034, 0.91],
    [-0.256, -0.881, 0.022, 1.3],
    [-0.193, -0.852, 0, 1.11],
    [0.124, -0.895, 0, 0.64],
    [0.135, -0.802, 0, 0.72],
    [0.194, -0.431, 0.013, 1.05],
    [0.216, -0.368, 0.033, 1.24],
    [0.26, -0.357, 0.043, 1.06],
    [0.282, -0.386, 0.021, 0.94],
    [0.23, -0.962, 0.01, 0.56],
    [0.163, -1.005, 0.014, 0.5],
    [-0.245, -0.999, 0.07, 0.44],
  ]
  const p = (s: number, [d, y, n]: number[]) => point(f, s * (w / 2 - n), y, d)
  const joint = (s: number) => point(f, s * (w / 2 - 0.012), -0.935, 0.17)
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1],
      b = profile[i]
    const fabric = i === 4 || i === 6
    g.quad(
      p(-1, a),
      p(1, a),
      p(1, b),
      p(-1, b),
      fabric ? '#f8f6fa' : i > 8 ? '#898990' : cloth,
      a[3],
      b[3],
      fabric ? 'seating' : undefined,
    )
    for (const s of sides) g.triangle(p(s, a), p(s, b), joint(s), i > 8 ? '#8f9097' : cloth, 0.7, 0.47)
  }
  box(g, f, 0, floor, 0.026, w - 0.046, 0.415, 0.426, '#a5a6ad')
  box(g, f, 0, -1.028, 0.002, w - 0.014, 0.045, 0.477, '#bfc1c3')
  box(g, f, 0, -1.348, -0.195, w - 0.104, 0.258, 0.019, '#75777f')
  const rail = (x: number, y: number) => point(f, x, y, 0.245)
  const x = w / 2 - 0.054
  tube(
    g,
    [
      rail(-x - 0.026, -0.661),
      rail(-x - 0.026, -0.345),
      rail(-x, -0.297),
      rail(-x + 0.054, -0.281),
      rail(x - 0.054, -0.281),
      rail(x, -0.297),
      rail(x + 0.026, -0.345),
      rail(x + 0.026, -0.661),
    ],
    0.017,
    alloy,
  )
  g.rod(rail(-x + 0.043, -0.281), rail(x - 0.043, -0.281), 0.032, graphite, 8)
  const handle = (a: number, y: number) => rail((x + a) * inner, y)
  tube(
    g,
    [handle(-0.043, -0.28), handle(0.006, -0.226), handle(0.032, -0.147), handle(0.032, 0.768)],
    0.018,
    handrail,
  )
  box(g, f, (x + 0.032) * inner, 0.711, 0.245, 0.086, 0.063, 0.075, alloy)
}

function gate(g: Batch, s: number, z: number, accessible: boolean, handrail: string) {
  const edge = offset(rear, s * 0.516, 0, z)
  const p = (x: number, y: number) => point(edge, s * x, y)
  tube(g, [p(0, floor), p(0, 0.768)], 0.019, handrail, 8)
  box(g, edge, 0, 0.721, 0, 0.086, 0.051, 0.094, alloy)
  tube(
    g,
    [
      p(0, -0.331),
      p(0.03, -0.285),
      p(0.086, -0.27),
      p(0.496, -0.27),
      p(0.563, -0.302),
      p(0.594, -0.358),
      p(0.594, floor),
    ],
    0.019,
    handrail,
  )
  for (const x of [0, 0.594]) {
    g.lathe(
      offset(edge, s * x),
      [
        [floor, 0.047],
        [floor + 0.032, 0.045],
        [floor + 0.052, 0.021],
      ],
      alloy,
      8,
    )
  }
  for (const y of [-0.21, 0.57]) box(g, edge, 0, y, 0, 0.048, 0.042, 0.054, alloy)
  if (accessible) {
    trim(
      g,
      edge,
      s * 0.285,
      -0.762,
      0.412,
      0.903,
      0.048,
      [
        [0, 0.003, graphite],
        [0.014, -0.026, graphite],
        [0.043, -0.059, '#595765'],
      ],
      '#565468',
    )
  } else {
    box(g, edge, s * 0.304, -1.199, 0, 0.53, 0.74, 0.042, '#9b9c9b')
    box(g, edge, s * 0.304, -1.193, -0.028, 0.498, 0.704, 0.02, '#797b81')
    g.rod(p(0.137, -0.27), p(0.515, -0.27), 0.03, graphite, 8)
  }
  box(g, edge, 0, -0.086, 0, 0.099, 0.156, 0.085, '#969699')
  box(g, edge, 0, -0.076, -0.049, 0.081, 0.132, 0.022, '#e1e1dc')
  disc(g, edge, 0, -0.007, -0.063, 0.026, red, 10)
}

function door(g: Batch, side: number, z: number, span: number, accessible: boolean, handrail: string) {
  const frame = place(-side * 1.204, z, -side * 90)
  const h = span / 2
  // The door glass is open to the same moving scenery as the windscreen.
  for (const sign of sides) {
    const c = sign * h * 0.5
    box(g, frame, c, floor, 0.004, h - 0.009, 0.545, 0.052, enamel)
    box(g, frame, c, 0.234, 0.004, h - 0.009, 0.336, 0.052, enamel)
    for (const i of sides)
      box(g, frame, c + i * (h * 0.5 - 0.036), -0.885, 0.003, 0.071, 1.134, 0.064, enamel)
    trim(g, frame, c, -0.313, h - 0.076, 1.154, 0.056, [
      [0, -0.03, graphite],
      [0.014, -0.045, alloy],
      [0.033, -0.048, graphite],
      [0.042, 0.016, graphite],
    ])
    box(g, frame, c, -0.783, -0.044, h - 0.147, 0.068, 0.025, '#ecba34')
    const a = sign * (h - 0.109)
    tube(
      g,
      [
        point(frame, a, -0.944, -0.014),
        point(frame, a, -0.904, -0.075),
        point(frame, a, -0.843, -0.091),
        point(frame, a, 0.104, -0.091),
        point(frame, a, 0.159, -0.075),
        point(frame, a, 0.185, -0.015),
      ],
      0.015,
      handrail,
    )
  }
  box(g, frame, 0, floor, -0.042, 0.029, 1.76, 0.054, '#25272a')
  box(g, frame, 0, -0.561, -0.074, 0.095, 0.15, 0.058, '#e8c145')
  disc(g, frame, 0, -0.49, -0.106, 0.037, graphite)
  disc(g, frame, 0, -0.49, -0.109, 0.025, '#70c681')
  const f = offset(rear, 0, 0, z)
  const stripe = (a: number, b: number, y: number, len: number, c: string) =>
    g.quad(
      point(f, side * a, y, -len),
      point(f, side * b, y, -len),
      point(f, side * b, y, len),
      point(f, side * a, y, len),
      c,
    )
  stripe(0.427, 1.172, floor + 0.008, h - 0.014, '#747984')
  stripe(0.463, 1.101, floor + 0.012, h - 0.042, '#b5b4b1')
  stripe(1.11, 1.177, floor + 0.014, h - 0.044, '#ffcb36')
  if (accessible) stripe(0.465, 1.093, floor + 0.017, h - 0.046, '#f9c337')
  for (const sign of sides) gate(g, side, z + sign * (h + 0.034), accessible && sign < 0, handrail)
  const p = (x: number, y: number) => point(frame, x, y, -0.084)
  g.quad(
    p(-h * 0.82, 0.301),
    p(h * 0.82, 0.301),
    p(h * 0.82, 0.521),
    p(-h * 0.82, 0.521),
    '#fffdf9',
    0.87,
    1.1,
    'route',
  )
}

function windows(g: Batch, side: number, start: number, end: number, count: number) {
  const span = (end - start) / count
  for (let i = 0; i < count; i++) {
    const f = place(-1.204 * side, start + span * (i + 0.5), -side * 90)
    box(g, f, 0, floor, 0.016, span, 0.814, 0.083, '#ede7dc')
    box(g, f, 0, -0.644, -0.026, span, 0.058, 0.117, '#b7b3ae')
    box(g, f, 0, 0.415, 0, span, 0.168, 0.082, enamel)
    for (const s of sides) box(g, f, s * (span * 0.5 - 0.051), -0.599, 0, 0.102, 1.028, 0.097, '#dedbd6')
    trim(g, f, 0, -0.088, span - 0.156, 1.067, 0.073, [
      [0, -0.05, alloy],
      [0.016, -0.062, '#afb4b4'],
      [0.047, -0.047, '#ebe6dc'],
      [0.061, -0.036, graphite],
      [0.073, 0.02, graphite],
    ])
    box(g, f, 0, 0.289, -0.053, span - 0.248, 0.023, 0.042, '#5d6368')
    box(g, f, 0, -1.375, -0.044, span, 0.093, 0.057, '#777984')
  }
}

function bellows(g: Batch) {
  // The ribbed articulation leaves a continuous aisle to the second car.
  for (let i = 0; i < 8; i++) {
    const d = 9.76 + i * 0.117
    const a = offset(rear, 0, 0, d),
      b = offset(rear, 0, 0, d + 0.117)
    const x = i % 2 ? 0.861 : 0.919
    const colour = i % 2 ? '#555963' : '#858486'
    for (const s of sides) {
      const next = i % 2 ? 0.919 : 0.861
      const fold = (low: number, high: number, shade: number, light: number) =>
        g.quad(
          point(a, s * x, low),
          point(b, s * next, low),
          point(b, s * next, high),
          point(a, s * x, high),
          colour,
          shade,
          light,
        )
      fold(floor, 0.481, 0.38, 0.84)
      g.quad(
        point(a, s * x, 0.481),
        point(b, s * next, 0.481),
        point(b, s * 0.768, 0.598),
        point(a, s * 0.768, 0.598),
        colour,
        0.85,
        0.98,
      )
      box(g, rear, s * x, floor, d, 0.044, 1.935, 0.047, graphite)
    }
    g.strip(a, b, -0.768, 0.598, 0.768, 0.598, colour, 0.68, 0.94)
    box(g, rear, 0, floor + 0.003, d, 1.738, 0.018, 0.075, i % 2 ? alloy : '#777d89')
  }
  for (const z of [9.754, 10.713]) {
    for (const s of sides) box(g, rear, s * 1.038, floor, z, 0.438, 2.1, 0.091, '#d7d3ca')
    box(g, rear, 0, 0.543, z, 2.24, 0.249, 0.103, '#656974')
  }
}

function partitionDoor(g: Batch) {
  const z = partition
  for (const s of sides) {
    const x = s * 0.884
    box(g, rear, x, floor, z, 0.718, 2.236, 0.107, '#b3b0a9')
    trim(
      g,
      rear,
      x,
      -0.16,
      0.5,
      1.094,
      0.068,
      [
        [0, z - 0.06, graphite],
        [0.015, z - 0.074, alloy],
        [0.038, z - 0.069, graphite],
      ],
      '#7a929f',
    )
    box(g, rear, s * 0.519, floor, z, 0.065, 2.17, 0.142, graphite)
    box(g, rear, s * 0.554, floor, z - 0.073, 0.023, 2.106, 0.013, alloy)
    box(g, rear, s * 0.5, -0.511, z - 0.088, 0.033, 0.365, 0.061, graphite)
    g.rod(
      point(rear, s * 0.5, -0.477, z - 0.14),
      point(rear, s * 0.5, -0.192, z - 0.14),
      0.014,
      alloy,
      8,
    )
    for (const y of [-0.47, -0.201])
      g.rod(point(rear, s * 0.5, y, z - 0.137), point(rear, s * 0.5, y, z - 0.07), 0.016, graphite, 8)
  }
  box(g, rear, 0, 0.493, z, 1.056, 0.312, 0.127, '#b6b0a9')
  box(g, rear, 0, 0.466, z, 1.058, 0.039, 0.159, graphite)
  box(g, rear, 0, floor, z, 1.025, 0.408, 0.126, '#969699')
  box(g, rear, 0, -1.022, z, 1.048, 0.038, 0.157, graphite)
  box(g, rear, 0, -1.125, z - 0.086, 0.71, 0.023, 0.054, alloy)
  for (const y of [0.56, 0.586, 0.612]) box(g, rear, 0, y, z - 0.07, 0.42, 0.012, 0.02, '#5e6069')
}

export function passengerCar(g: Batch, vehicle?: Stock) {
  const bus = vehicle?.kind === 'bus'
  const train = vehicle?.kind === 'train'
  const cloth = train ? '#345981' : bus ? '#464d6a' : vehicle?.kind === 'tram' ? '#565354' : '#555465'
  const handrail = vehicle?.trim ?? red
  partitionDoor(g)
  const end = bus ? 10.3 : 19.8
  const a = offset(rear, 0, 0, partition),
    b = offset(rear, 0, 0, end)
  for (const s of sides) {
    // Reflected LED strips on the aisle, the curved coves and the centre ceiling.
    const floorBand = (near: number, far: number, c0: number, c1: number) =>
      g.quad(
        point(a, s * near, floor),
        point(b, s * near, floor),
        point(b, s * far, floor),
        point(a, s * far, floor),
        '#a6a7ae',
        c0,
        c1,
      )
    floorBand(0, 0.35, 1.04, 0.94)
    floorBand(0.35, 0.68, 0.94, 0.64)
    floorBand(0.68, 1.235, 0.64, 0.41)
    g.strip(a, b, s * 0.624, 0.766, s * 0.716, 0.749, '#b5b3b0', 0.98, 0.8)
    g.strip(a, b, s * 0.716, 0.749, s * 0.775, 0.708, '#f4f3e7')
    g.strip(a, b, s * 0.775, 0.708, s * 1.012, 0.648, '#fffae9', 1.8, 1.55)
    g.strip(a, b, s * 1.012, 0.648, s * 1.079, 0.575, '#e3dbcf', 1, 1.22)
    g.strip(a, b, s * 1.079, 0.575, s * 1.229, 0.537, '#d5cdc0', 1.13, 0.77)
    g.beam(a, b, s * 0.743, 0.697, 0.028, 0.052, alloy)
    g.beam(a, b, s * 1.002, 0.627, 0.027, 0.063, alloy)
    for (let d = 1.3; d < end; d += 2.882)
      box(g, rear, s * 0.889, 0.637, d, 0.28, 0.078, 0.024, '#aaa59c')
    door(g, s, 1.54, 1.28, false, handrail)
    box(g, rear, s * 1.194, floor, (partition + 0.9) / 2, 0.089, 2.025, 0.9 - partition, enamel)
    windows(g, s, 2.18, 6.53, 3)
    door(g, s, 7.23, 1.4, s === 1, handrail)
    windows(g, s, 7.93, 9.76, 1)
    // Doubles on the right, single seats and the wider boarding area opposite.
    for (const [z, dir] of [
      [2.796, 1],
      [4.32, -1],
      [4.99, 1],
      [6.028, -1],
      [8.65, 1],
    ]) {
      if (z === 6.028 && s === 1) continue
      const w = s < 0 || train ? 0.784 : 0.447
      const x = -s * (1.105 - w * 0.5)
      const f = place(x, z, dir === 1 ? 180 : 0)
      bench(g, f, w, -s * dir, cloth, handrail)
    }
    if (vehicle) g.beam(a, b, s * 1.117, 0.492, 0.035, 0.064, handrail, 1, 0.71)
    if (bus) continue
    // Reduced detail beyond the flexible joint, behind the first car.
    windows(g, s, 10.7, end, 5)
    for (let j = 0; j < 7; j++) {
      const d = 11.36 + j * 1.241
      box(g, rear, s * 0.785, floor, d, 0.684, 0.493, 0.431, '#938f94')
      box(g, rear, s * 0.785, -0.965, d, 0.687, 0.104, 0.481, '#5c5966')
      box(g, rear, s * 0.785, -0.904, d + 0.203, 0.684, 0.556, 0.071, '#595762')
      g.rod(
        point(rear, s * 0.458, -0.39, d + 0.226),
        point(rear, s * 0.458, 0.768, d + 0.226),
        0.019,
        handrail,
      )
    }
  }
  g.strip(a, b, -0.624, 0.766, 0.624, 0.766, '#d9d7d2', 1.09, 0.87)
  for (let d = 1.65; d < end; d += 1.46) box(g, rear, 0, 0.754, d, 1.25, 0.017, 0.023, '#bbbcb9')
  for (const d of [1.73, 6.32, 12.76]) {
    if (d > end) continue
    g.lathe(
      offset(rear, 0, 0, d),
      [
        [0.661, 0.012],
        [0.684, 0.05],
        [0.725, 0.065],
        [0.729, 0.082],
        [0.766, 0.082],
      ],
      graphite,
      9,
    )
  }
  if (!bus) bellows(g)
  box(g, rear, 0, floor, end, 2.44, 2.185, 0.146, '#8b8b92')
  box(g, rear, 0, -0.741, end - 0.1, 1.044, 1.064, 0.098, '#597987')
  box(g, rear, 0, -0.787, end - 0.17, 0.073, 1.169, 0.05, graphite)
  const { y, distance, w, h } = saloonSign
  for (const s of sides)
    box(g, rear, s * 0.312, y + h * 0.5, distance + 0.044, 0.026, 0.188, 0.034, alloy)
  box(g, rear, 0, y - h * 0.5 - 0.028, distance + 0.055, w + 0.062, h + 0.056, 0.091, graphite)
  box(g, rear, 0, y - h * 0.5 - 0.03, distance + 0.043, w + 0.038, 0.01, 0.093, alloy)
}
