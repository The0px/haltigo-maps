import { tr } from '../../shared/i18n'
import type { Batch } from './batch'
import { blocksPath, offset, place, point, type Clearance, type Frame, type Vec } from './space'
import { providence, piges } from './viaduct'
import { palaisEntrance, waterlooEntrances } from './entrances'
import { palaisAccess, waterlooAccess, shoppingCentre } from './access'
import { replacedTowers } from './industry'
import { riveGauche } from './riveGauche'

const stone = '#ebd6bc',
  slate = '#51607c',
  brass = '#ffc56b',
  glass = '#73bacc'

function pitched(
  g: Batch,
  f: Frame,
  width: number,
  depth: number,
  base: number,
  rise: number,
  shade = slate,
  hip = 0,
) {
  const x = width / 2,
    z = depth / 2
  const p = (u: number, v: number, h = 0) => point(f, u, base + h, v)
  const l = p(hip - x, 0, rise),
    r = p(x - hip, 0, rise)
  g.quad(p(-x, -z), p(x, -z), r, l, shade, 0.72, 1.14)
  g.quad(p(x, z), p(-x, z), l, r, shade, 0.53, 0.82)
  for (const s of [-1, 1])
    g.triangle(p(x * s, -z), p(x * s, z), s < 0 ? l : r, hip ? shade : stone, 0.77, 1.05)
}

function windows(
  g: Batch,
  f: Frame,
  width: number,
  depth: number,
  levels: number,
  floor: number,
  cols: number,
  shade: string,
  trim: string,
) {
  for (const s of [-1, 1]) {
    for (let i = 0; i < cols; i++) {
      const x = width * ((i + 0.5) / cols - 0.5),
        w = (0.31 * width) / cols
      for (let j = 0; j < levels; j++) {
        const y = j * floor + 0.16 * floor
        const pane = (u: number, v: number) => point(f, x + u, y + v, s * (depth * 0.5 + 0.09))
        g.quad(pane(-w, 0), pane(w, 0), pane(w, floor * 0.62), pane(-w, floor * 0.62), shade, 0.68, 1.18)
      }
    }
    g.box(f, 0, levels * floor - 0.7, s * depth * 0.5, width + 0.4, 0.56, 0.45, trim)
  }
}

function belfry(g: Batch, f: Frame) {
  const block = (s: Frame, w: number, d: number, h: number) => {
    g.box(s, 0, 0, 0, w, h, d, stone)
    windows(g, s, w, d, 3, h / 3, Math.floor(w / 4), '#586275', '#fff4da')
    pitched(g, s, w + 1, d + 1, h, 7, '#525e77', Math.min(d / 3, w / 4))
    for (const n of [-1, 1]) {
      for (const u of [-0.35, -0.18, 0, 0.18, 0.35]) {
        const x = u * w
        g.box(s, x, 16.3, n * d * 0.43, 1.4, 1.42, 2.1, '#c9dded')
        g.box(s, x, 17.7, n * d * 0.43, 1.58, 0.36, 2.4, '#7c95a6')
      }
      g.box(s, 0, 4.87, n * (d * 0.5 + 0.14), w, 0.49, 0.5, '#fff2db')
      g.box(s, 0, 15.77, n * (d * 0.5 + 0.1), w, 0.54, 0.87, '#fff4e3')
      for (const k of [-0.32, -0.11, 0.11, 0.32]) {
        g.box(s, n * (w * 0.5 + 0.04), 4, d * k, 0.22, 10.4, 1.66, '#626b79')
      }
    }
  }
  block(place(-95, -24, 63), 62, 14, 16)
  block(place(-111, -15, -69), 64, 16, 16)
  block(place(-104, 16, 6), 49, 18, 16)
  const t = f
  g.box(t, 0, 0, 0, 8.5, 50, 8.5, '#cbac91')
  g.box(t, 0, 0, -6.8, 11.8, 19.5, 6.6, stone)
  g.box(t, 0, 0, 0, 9.3, 4.5, 9.3, '#f8ebd3')
  for (const s of [-1, 1]) {
    for (const j of [-1, 1]) g.box(t, 3.98 * s, 4, 3.98 * j, 0.82, 48, 0.82, '#ffe1ac')
    g.box(t, 0, 6, 4.27 * s, 2.1, 35, 0.15, '#725952')
    g.box(t, 4.27 * s, 6, 0, 0.15, 35, 2.1, '#725952')
    g.box(t, 0, 6, 4.4 * s, 0.36, 35, 0.31, '#ebd3b6')
    g.box(t, 4.4 * s, 6, 0, 0.31, 35, 0.36, '#ebd3b6')
    g.box(t, 0, 1.2, 4.7 * s, 4.7, 2.49, 0.18, '#43475c')
    g.box(t, 4.7 * s, 1.2, 0, 0.18, 2.49, 4.7, '#43475c')
    for (const axis of [0, 1]) {
      const clock = (x: number, y: number, d = 4.36) =>
        point(t, axis ? s * d : x, 46 + y, axis ? x : s * d)
      g.quad(clock(-2.31, -2.31), clock(2.31, -2.31), clock(2.31, 2.31), clock(-2.31, 2.31), '#fffce7')
      for (let i = 0; i < 12; i++) {
        const rim = (a: number, r: number) => clock(r * Math.sin(a), r * Math.cos(a), 4.42)
        const a = (i * Math.PI) / 6
        g.quad(
          rim(a - 0.042, 1.7),
          rim(a + 0.042, 1.7),
          rim(a + 0.042, 2.15),
          rim(a - 0.042, 2.15),
          slate,
        )
      }
      g.quad(
        clock(-0.15, -0.12, 4.45),
        clock(0.15, -0.12, 4.45),
        clock(0.15, 1.68, 4.45),
        clock(-0.15, 1.68, 4.45),
        slate,
      )
      g.quad(
        clock(0, -0.17, 4.45),
        clock(1.3, -0.74, 4.45),
        clock(1.3, -0.4, 4.45),
        clock(0, 0.17, 4.45),
        slate,
      )
    }
  }
  for (const [h, w] of [
    [4.5, 10],
    [42, 9.5],
    [49.6, 10.6],
    [50.8, 9.5],
    [56.5, 8],
  ])
    g.box(t, 0, h, 0, w, 0.85, w, '#fff0cc')
  g.box(t, 0, 51, 0, 6.8, 5.6, 6.8, '#685362')
  for (const s of [-1, 1])
    for (const x of [-3, 0, 3]) {
      g.box(t, x, 51, 3.4 * s, 0.72, 5.5, 0.75, stone)
      g.box(t, 3.4 * s, 51, x, 0.75, 5.5, 0.72, stone)
    }
  g.lathe(
    t,
    [
      [57, 5.8],
      [58, 4.1],
      [64, 1.1],
      [66, 0],
    ],
    slate,
    8,
  )
  g.lathe(
    t,
    [
      [64, 1],
      [66, 1.1],
      [70, 0],
    ],
    brass,
    8,
  )
}
function vauban(g: Batch, path?: Clearance) {
  const f = place(-34, 18, 8)
  const corner = (k: number, r: number, angle: number, h = 0.106) =>
    point(f, r * Math.sin((k * Math.PI) / 4 + angle), h, r * Math.cos((k * Math.PI) / 4 + angle))
  for (let i = 0; i < 8; i++) {
    g.triangle(
      corner(i, 29, 0, 0.092),
      corner(i + 1, 29, 0, 0.092),
      point(f, 0, 0.092),
      '#dfd2c4',
      0.96,
      1.08,
    )
    for (let j = 0; j < 10; j++) {
      const a = (j * Math.PI) / 32,
        r = 26 - 2.37 * j
      g.quad(
        corner(i, r, a),
        corner(i + 1, r, a),
        corner(i + 1, r - 0.37, a),
        corner(i, r - 0.37, a),
        '#fff8e9',
      )
    }
  }
  for (let i = 0; i < 28; i++) {
    if (i % 7 === 0) continue
    const b = (2 * Math.PI * i) / 28
    const bollard = offset(f, 29.3 * Math.sin(b), 0, 29.3 * Math.cos(b))
    if (path?.(bollard.x, bollard.z)) continue
    g.lathe(
      bollard,
      [
        [0, 0.26],
        [0.53, 0.39],
        [0.8, 0],
      ],
      '#aba5a2',
      7,
    )
  }
}
function portal(g: Batch, f: Frame, x: number, base: number, r: number, h: number) {
  const p = (u: number, y: number, d = 0): Vec => point(f, x + u, base + y, d)
  const rim = (i: number, rad: number) =>
    p(rad * Math.cos((i * Math.PI) / 10), h + rad * Math.sin((i * Math.PI) / 10))
  g.quad(p(-r, 0), p(r, 0), p(r, h), p(-r, h), '#3c475f', 0.48, 0.9)
  for (let i = 0; i < 10; i++) {
    g.triangle(p(0, h), rim(i, r), rim(i + 1, r), '#39465c')
    g.quad(rim(i, r), rim(i + 1, r), rim(i + 1, r + 0.33), rim(i, r + 0.33), '#f9efce')
  }
  for (const s of [-1, 1]) g.box(f, x + s * (r + 0.18), base, 0, 0.36, h, 0.32, '#fff2d6')
}
function church(g: Batch, f: Frame, path?: Clearance) {
  vauban(g, path)
  g.box(f, 0, 0, 0, 32, 14, 33, '#c27d5c')
  g.box(f, 0, 13, 0, 34, 1.5, 34, stone)
  const entrance = place(f.x, f.z, -118)
  const face = offset(entrance, 0, 0, 23)
  g.box(entrance, 0, 0, 19, 21, 12, 7, '#efd39c')
  g.box(entrance, 0, 11.8, 19, 22, 1.24, 8, '#f3eddb')
  g.box(entrance, 0, 13, 19, 10, 7, 7, '#ffe8b0')
  pitched(g, offset(entrance, 0, 0, 19), 11, 9, 20, 3.6)
  portal(g, face, 0, 0.6, 1.79, 4.85)
  portal(g, face, 0, 13.4, 1.58, 4.51)
  // The mapped footway runs along the front of the church. Keep the top
  // landing against the doorway when walking across the square.
  const landing = blocksPath(path, face, 0, 1.25) ? 22.5 : 23.54
  for (let n = 0; n < 3; n++)
    g.box(entrance, 0, 0.22 * n, landing - n * 0.27, 8.29, 0.226, 2.2, '#d7cdbf')
  for (const x of [-7, 7]) portal(g, face, x, 3.51, 0.91, 2.97)
  for (const x of [-9.9, -4.5, -3.3, 3.3, 4.5, 9.9]) {
    const wide = Math.abs(x) > 8
    g.lathe(
      offset(face, x),
      [
        [0, 0.7],
        [1.2, 0.7],
        [1.5, 0.51],
        [11, 0.47],
        [11.5, 0.68],
        [12, 0.68],
      ],
      '#f7ecdb',
      8,
    )
    if (!wide) g.box(face, x, 12, 0, 0.59, 7.99, 0.63, stone)
    else
      g.lathe(
        offset(face, x),
        [
          [13, 0.49],
          [14.5, 0.22],
          [15, 0],
        ],
        slate,
        6,
      )
  }
  g.box(face, 0, 10.8, 0, 20.77, 0.43, 1.08, stone)
  g.box(face, 0, 20, 0, 11.1, 0.54, 1.19, stone)
  g.triangle(point(face, -5, 20.53), point(face, 5, 20.53), point(face, 0, 23.33), '#eac492')
  for (const s of [-1, 1]) {
    const tower = offset(f, -16, 0, 10 * s)
    g.box(tower, 0, 0, 0, 5, 21, 5, '#c99267')
    g.box(tower, 0, 20, 0, 6.4, 1.5, 6.4, stone)
    g.lathe(
      tower,
      [
        [21.5, 3.7],
        [26, 1.2],
        [27, 0],
      ],
      slate,
      8,
    )
  }
  g.lathe(
    f,
    [
      [14, 16],
      [16, 16],
      [16.4, 14],
      [24, 14],
    ],
    '#507985',
    32,
  )
  for (let i = 0; i < 24; i++) {
    const a = (2 * Math.PI * i) / 24
    g.lathe(
      offset(f, 14 * Math.cos(a), 0, 14 * Math.sin(a)),
      [
        [16, 1.04],
        [24, 1.04],
      ],
      stone,
      6,
    )
  }
  g.lathe(
    f,
    [
      [23, 15.2],
      [24.6, 15.1],
      [28, 14.4],
      [32, 12.9],
      [36, 9.8],
      [39, 5.3],
      [40, 1.6],
    ],
    '#91a993',
    32,
  )
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12
    const rib = (d: number, t: number) =>
      point(
        f,
        15.32 * Math.cos(t) * Math.cos(d),
        24 + 16.45 * Math.sin(t),
        15.32 * Math.cos(t) * Math.sin(d),
      )
    for (let j = 0; j < 5; j++)
      g.quad(
        rib(a, j * 0.295),
        rib(a + 0.026, j * 0.295),
        rib(a + 0.026, (j + 1) * 0.295),
        rib(a, (j + 1) * 0.295),
        '#efdc9e',
      )
  }
  g.lathe(
    f,
    [
      [40, 1.8],
      [42, 1.8],
      [43, 2.1],
      [44, 0.1],
    ],
    slate,
    8,
  )
  g.box(f, 0, 43.53, 0, 0.25, 3.8, 0.26, brass)
  g.box(f, 0, 45.7, 0, 2.1, 0.23, 0.25, brass)
}
function blueTower(g: Batch, f: Frame) {
  const n = 32
  const v = (a: number, h: number, r: number) => point(f, Math.sin(a) * r, h, Math.cos(a) * r)
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n,
      step = (2 * Math.PI) / n
    const side = (u: number, y: number, extra = 0) => v(a + u * step, y, 12.5 - y * 0.052 + extra)
    const light = 0.9 + 0.26 * Math.cos(a + 1.5)
    g.quad(side(0, 0), side(1, 0), side(1, 75), side(0, 75), '#2562a4', 0.51 * light, light)
    for (let h = 2; h < 73; h += 3.8) {
      if ((i + Math.floor(h / 7.6)) % 5 === 0) continue
      g.quad(
        side(0.15, h, 0.09),
        side(0.85, h, 0.09),
        side(0.85, h + 2.55, 0.09),
        side(0.15, h + 2.55, 0.09),
        '#89c5e1',
        light * 0.7,
        light * 1.1,
      )
    }
  }
  g.lathe(
    f,
    [
      [74.5, 8.9],
      [75.4, 8.9],
      [75.4, 0],
    ],
    '#518fb6',
    32,
  )
  g.lathe(
    f,
    [
      [75.4, 3.6],
      [76, 3.6],
      [76, 0],
    ],
    '#93cddd',
    8,
  )
}
function central(g: Batch, f: Frame) {
  const grey = '#cfcbc4'
  g.box(f, 0, 0, 0, 147, 10, 20, grey)
  windows(g, f, 147, 20, 2, 5, 43, '#5e8294', '#fff4dc')
  pitched(g, f, 149, 22, 10, 5, slate, 5)
  for (const s of [-1, 1]) {
    const p = offset(f, 62 * s)
    g.box(p, 0, 0, 0, 16, 13, 25, grey)
    windows(g, p, 16, 25, 2, 6.5, 4, '#537893', '#fffced')
    pitched(g, p, 17, 26, 13, 6, slate, 5)
  }
  g.box(f, 0, 0, 0, 23, 18, 35, grey)
  pitched(g, place(f.x, f.z, 100), 36, 24, 18, 6, slate)
  const arch = (a: number, r: number, depth = 17.7) =>
    point(f, r * Math.cos(a), 7 + r * Math.sin(a), depth)
  const base = (x: number, y: number) => point(f, x, y, 17.74)
  g.quad(base(-9, 0), base(9, 0), base(9, 7), base(-9, 7), glass, 0.5, 0.87)
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI) / 18,
      b = ((i + 1) * Math.PI) / 18
    g.triangle(arch(a, 9), arch(b, 9), arch(0, 0), glass, 1.1, 0.69)
    g.quad(arch(a, 9), arch(b, 9), arch(b, 10), arch(a, 10), '#fffae8')
    g.triangle(arch(a, 9, 17.8), arch(a + 0.024, 9, 17.8), arch(0, 0, 17.8), slate)
  }
  for (const s of [-1, 1]) {
    for (const x of [9.5, 11]) g.box(f, x * s, 0, 17.64, 0.77, 16, 0.91, '#fbedd5')
    g.quad(base(0, 24), base(s * 12, 18), base(s * 12, 17.68), base(0, 23.24), '#fffbe8')
  }
  for (let i = -4; i <= 4; i++) g.box(f, i * 2, 0, 17.84, 0.2, 7, 0.21, slate)
  g.box(f, 0, 5.8, 18.3, 18.4, 0.51, 3.15, '#445868')
  for (let j = 0; j < 24; j++)
    g.triangle(
      arch((j * Math.PI) / 12, 1.55, 18),
      arch(((j + 1) * Math.PI) / 12, 1.55, 18),
      arch(0, 0, 18),
      '#fef5cb',
    )
  g.box(f, 0, 6.99, 18.05, 0.145, 1.27, 0.09, slate)
  g.box(f, -0.39, 7, 18.05, 0.82, 0.16, 0.09, slate)
  // Long train sheds on the far side of the main hall.
  for (let n = 0; n < 5; n++) {
    const z = -24 - n * 14,
      span = 189 - n * 10
    g.box(f, 0, 0.01, z, span, 0.68, 8.48, '#cccbd0')
    g.box(f, 0, 5.84, z, span, 0.48, 8.9, '#94a3b2')
    for (const s of [-1, 1]) {
      g.box(f, 0, 0.685, z + s * 3.93, span, 0.06, 0.36, '#ffecb3')
      g.box(f, 0, 6.36, z + s * 4.29, span, 0.162, 0.26, '#eef4fc')
      g.box(f, 0, 6.31, z + s * 2.39, span, 0.09, 2.53, '#d7e4f2')
      for (const u of [-0.42, -0.28, -0.14, 0, 0.14, 0.28, 0.42])
        g.box(f, u * span, 0, z + s * 1.41, 0.4, 5.91, 0.54, slate)
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = s * (23 + i * 12)
      g.box(f, x, 0.036, 17.4, 8.46, 0.17, 4.1, '#91d193')
      const sapling = offset(f, x, 0, 17.4)
      g.box(sapling, 0, 0.19, 0, 0.35, 2.8, 0.35, '#82634c')
      g.lathe(
        sapling,
        [
          [1.58, 0.65, 0.41],
          [3.3, 1.86],
          [5.3, 1.39],
          [5.88, 0, 1.2],
        ],
        i % 2 ? '#7fc77d' : '#65bd96',
        8,
      )
    }
    for (const u of [16, 54]) {
      const post = offset(f, s * u, 0, 13)
      g.box(post, 0, 0.17, 0, 0.17, 7.26, 0.17, slate)
      g.box(post, 0, 7.43, 0, 0.22, 0.07, 2.34, '#617487')
    }
  }
}
function stadium(g: Batch, f: Frame) {
  const stripe = '#27b676'
  g.box(f, 0, 0, 0, 84, 0.45, 129, stripe)
  for (let j = 0; j < 10; j++)
    g.box(f, 0, 0.45, -47.25 + j * 10.5, 68, 0.08, 10.5, j % 2 ? '#48bf72' : '#62cf83')
  for (const side of [-1, 1]) {
    g.box(f, 34 * side, 0.54, 0, 0.6, 0.04, 105, '#fff')
    g.box(f, 0, 0.54, 52.5 * side, 68, 0.04, 0.6, '#fff')
    for (const [w, d] of [
      [40.32, 16.5],
      [18.3, 5.5],
      [7.32, -1.7],
    ]) {
      for (const n of [-1, 1])
        g.box(
          f,
          n * w * 0.5,
          0.54,
          side * (52.5 - d * 0.5),
          0.44,
          d > 0 ? 0.05 : 2.41,
          Math.abs(d),
          '#fafffa',
        )
      g.box(f, 0, 0.54, side * (52.5 - d), w, 0.05, 0.4, '#fafffa')
    }
    g.box(f, 0, 2.95, side * 52.5, 7.54, 0.18, 0.28, '#fff')
    for (const i of [-1, 1]) {
      const pole = offset(f, 41 * side, 0, 59 * i)
      for (const a of [-1, 1])
        for (const b of [-1, 1]) g.box(pole, 1.7 * a, 0.01, 1.7 * b, 0.36, 30, 0.36, '#83909c')
      for (let j = 0; j < 5; j++) {
        for (const a of [-1, 1]) {
          const x = a * 1.7,
            y = j * 5.33
          g.rod(point(pole, x, y, -1.7), point(pole, x, y + 5.33, 1.7), 0.135, slate, 4)
          g.rod(point(pole, -1.7, y, x), point(pole, 1.7, y + 5.33, x), 0.135, slate, 4)
        }
      }
      g.box(pole, 0, 27, 0, 6.01, 3.76, 3.88, '#7890a0')
      for (let j = 0; j < 4; j++) g.box(pole, j * 1.47 - 2.2, 27.18, -i * 2, 1.12, 3.37, 0.28, '#f4fcff')
      g.box(pole, 0, 30.77, 0, 6.23, 0.33, 4.09, '#edf5ff')
    }
    for (const i of [0, 1]) {
      const w = i ? 85 : 123,
        d = i ? 60 : 42
      const p = (x: number, y: number, z: number) =>
        point(f, i ? x : (d + z) * side, y, i ? (d + z) * side : x)
      for (let j = 0; j < 5; j++) {
        const h = j * 2.7 + 0.3
        g.quad(
          p(-w / 2, h, j * 3),
          p(w / 2, h, j * 3),
          p(w / 2, h + 2.7, j * 3 + 3),
          p(-w / 2, h + 2.7, j * 3 + 3),
          j % 2 ? '#546e90' : '#aec0d2',
        )
      }
      g.quad(
        p(-w / 2, 0, 15),
        p(w / 2, 0, 15),
        p(w / 2, 18, 15),
        p(-w / 2, 18, 15),
        '#6b8193',
        0.57,
        1.2,
      )
      g.quad(
        p(-w / 2, 18, 15),
        p(w / 2, 18, 15),
        p(w / 2, 21, 0),
        p(-w / 2, 21, 0),
        '#eaf0fb',
        0.78,
        1.16,
      )
      for (let u = -w / 2; u < w / 2; u += 10)
        g.quad(p(u, 18.2, 15), p(u + 0.7, 18.2, 15), p(u + 0.7, 21.2, 0), p(u, 21.2, 0), '#8ca5c5')
      for (const s of [-1, 1]) {
        const q = s * w * 0.5
        g.quad(p(q, 0, 0), p(q, 0, 15), p(q, 18, 15), p(q, 13, 0), '#5f7388')
        g.quad(p(q, 13, 0), p(q, 18, 15), p(q, 21, 0), null, '#b5c3cc')
      }
    }
  }
  g.box(f, 0, 0.54, 0, 68, 0.04, 0.6, '#fff')
  for (let i = 0; i < 24; i++) {
    const ring = (j: number, r: number) =>
      point(f, r * Math.cos((j * Math.PI) / 12), 0.59, r * Math.sin((j * Math.PI) / 12))
    g.quad(ring(i, 9), ring(i, 9.6), ring(i + 1, 9.6), ring(i + 1, 9), '#fff')
  }
}

function albert(g: Batch, f: Frame) {
  for (let i = 0; i < 3; i++) {
    const block = offset(f, 11 * i - 11, 0, 3 - 3 * i)
    const h = 78 - i * 3
    g.box(block, 0, 0, 0, 11.5, h, 17, '#7197ae')
    windows(g, block, 11.5, 17, h / 3, 3, 3, '#b3d6e0', '#f5faf2')
    for (const s of [-1, 1]) g.box(block, s * 5.45, 0, 0, 0.9, h + 0.6, 18, '#ece8d9')
    g.box(block, 0, h, 0, 11.5, 1.3, 17, '#c4cbd0')
  }
}

const blueStone = '#b3ada9',
  coping = '#e4d7c7'
function lancet(g: Batch, f: Frame, x: number, base: number, w: number, h: number, glass = '#475465') {
  const p = (u: number, y: number, d = 0) => point(f, x + u * w, base + y * h, d)
  const shoulder = 0.71
  g.quad(p(-1, 0), p(1, 0), p(1, shoulder), p(-1, shoulder), glass, 0.59, 1.08)
  g.triangle(p(-1, shoulder), p(1, shoulder), p(0, 1), glass)
  for (const s of [-1, 1]) {
    g.quad(p(s, 0), p(s * 1.14, 0), p(s * 1.14, shoulder), p(s, shoulder), coping)
    g.quad(p(s, shoulder), p(s * 1.14, shoulder), p(0, 1.05), p(0, 1), coping)
  }
  g.box(f, x, base - 0.12, 0, w * 2.39, 0.14, 0.27, coping)
  g.box(f, x, base, 0.03, 0.095, h * 0.86, 0.062, blueStone)
}

function dampremy(g: Batch, f: Frame) {
  g.box(f, 0, 0, 0, 10.38, 5.7, 7.88, blueStone)
  g.box(f, 0, 0, 0, 10.68, 1.15, 8.06, '#998575')
  pitched(g, f, 10.76, 8.3, 5.68, 3.98, '#54566a')
  const door = place(-1319.55, -192, -101)
  g.triangle(
    point(door, -4.18, 5.68, 0.22),
    point(door, 4.18, 5.68, 0.22),
    point(door, 0, 9.95, 0.22),
    blueStone,
  )
  for (const n of [-1, 1]) {
    const flank = offset(f, 0, 0, n * 4.02)
    for (const x of [-4.94, 0, 4.94]) {
      g.box(flank, x, 0, 0, 0.68, 5.45, 0.76, blueStone)
      g.box(flank, x, 4.97, 0, 0.79, 0.19, 0.91, coping)
    }
    for (const x of [-2.46, 2.46]) lancet(g, offset(flank, 0, 0, n * 0.13), x, 1.56, 0.81, 3.2)
    g.box(door, n * 2.77, 0, 3.43, 0.57, 1.94, 0.57, blueStone)
    g.box(door, n * 2.77, 1.94, 3.43, 0.69, 0.16, 0.69, coping)
  }
  const face = offset(door, 0, 0, 0.32)
  portal(g, face, 0, 0, 0.84, 2.42)
  lancet(g, face, 0, 4.21, 0.48, 1.61)
  g.box(face, 0, 7.51, 0.1, 0.24, 0.31, 0.05, slate)
  for (let i = -9; i <= 9; i++) g.box(door, i * 0.273, 0, 3.43, 0.043, 1.42, 0.042, '#393944')
  for (const y of [0.22, 1.19]) g.box(door, 0, y, 3.43, 5.46, 0.06, 0.05, '#393944')
  g.box(door, 0, 0.065, 1.51, 2.52, 0.092, 4.46, '#c2b9ae')
  for (const s of [-1, 1]) {
    g.box(door, s * 4.86, 0, 3.43, 3.91, 0.73, 0.38, '#9b938d')
    g.box(door, s * 4.86, 0.73, 3.43, 4, 0.13, 0.43, '#dacdbb')
    g.box(door, s * 6.79, 0, -3.02, 0.33, 0.79, 13.22, '#aa9f96')
    for (let i = 0; i < 5; i++) {
      const bush = offset(door, s * 5.96, 0, 2.46 - i * 2.15)
      g.lathe(
        bush,
        [
          [0, 0.46],
          [0.52, 0.91],
          [1.22 + (i % 2) * 0.29, 0.73],
          [1.55 + (i % 2) * 0.28, 0],
        ],
        '#71ac78',
        7,
      )
    }
  }
}

function marchienne(g: Batch, f: Frame) {
  g.box(f, 0, 0, 0, 41, 14.14, 11.86, blueStone)
  pitched(g, f, 41.5, 12.42, 14.13, 7.11, slate, 3.3)
  for (const s of [-1, 1]) {
    const aisle = offset(f, 0, 0, s * 7.42)
    g.box(aisle, 0, 0, 0, 35.22, 8.22, 5.62, '#bbb3ad')
    g.quad(
      point(aisle, -17.84, 8.26, s * 3.1),
      point(aisle, 17.84, 8.26, s * 3.1),
      point(aisle, 17.84, 12.33, -s * 1.64),
      point(aisle, -17.84, 12.33, -s * 1.64),
      slate,
      0.85,
      1.17,
    )
    for (let i = -3; i <= 3; i++) {
      const side = offset(aisle, i * 4.78, 0, s * 2.854)
      lancet(g, side, 0, 2.18, 1.24, 5.16)
      g.box(side, 2.23, 0, 0, 0.52, 8.28, 1.14, blueStone)
      g.box(side, 2.23, 7.74, 0, 0.69, 0.31, 1.36, coping)
    }
  }
  const cross = offset(f, 9)
  g.box(cross, 0, 0, 0, 8.48, 13.43, 26.42, blueStone)
  pitched(g, place(cross.x, cross.z, -23), 27, 9.16, 13.42, 6.6)
  const steeple = offset(f, -18)
  g.box(steeple, 0, 0, 0, 8.57, 31.72, 8.57, blueStone)
  for (const h of [6.8, 14.2, 19.1, 28.7, 31.04]) g.box(steeple, 0, h, 0, 9, 0.36, 9, coping)
  for (const a of [-23, 67, 157, 247]) {
    const side = place(steeple.x, steeple.z, a)
    const facade = offset(side, 0, 0, 4.34)
    for (const s of [-1, 1]) {
      lancet(g, facade, s * 1.43, 20.2, 1.08, 7.35)
      for (let j = 0; j < 7; j++)
        g.box(facade, s * 1.43, 20.52 + j * 0.664, 0.081, 2, 0.076, 0.086, '#8e9296')
    }
    const corner = offset(facade, -3.98)
    g.box(corner, 0, 0, 0, 0.83, 30.77, 0.93, '#c9bfb7')
    g.lathe(
      corner,
      [
        [30.77, 0.69],
        [31.15, 0.88],
        [33.65, 0],
      ],
      slate,
      6,
    )
    if (a === -23) {
      lancet(g, facade, 0, 0.12, 2.06, 5.64, '#774e3b')
      lancet(g, facade, 0, 7.23, 2.04, 6.25)
      for (const s of [-1, 1]) g.box(facade, s * 0.87, 7.24, 0.08, 0.14, 4.83, 0.21, coping)
    }
  }
  g.lathe(
    steeple,
    [
      [31.39, 4.91],
      [34.3, 3.9],
      [43.55, 2.16],
      [44.72, 2.4],
      [55.83, 0.24],
      [57, 0],
    ],
    slate,
    8,
  )
  g.box(steeple, 0, 55.55, 0, 0.155, 2.74, 0.155, '#795745')
  g.box(steeple, 0, 57.27, 0, 1.82, 0.145, 0.16, '#795745')
}

export type Landmark = {
  station?: string
  name: string
  at: Frame
  draw: (g: Batch, at: Frame, path?: Clearance) => void
  zoom: number
  bearing: number
  pitch?: number
  tall?: boolean
  mapOnly?: boolean
  // Exclude the generic footprint under a custom mesh. Distances are
  // a radius or the two half-extents in the model's own coordinate frame.
  replaces?: number | [number, number]
}
// Outlines and ground anchors from OSM. Roofs, ornament and lighting are illustrative.
export const landmarks: Landmark[] = [
  {
    name: 'Beffroi',
    at: place(-97, -55, 4),
    draw: belfry,
    zoom: 17.65,
    bearing: 154,
    tall: true,
    replaces: 16,
  },
  {
    name: 'Saint-Christophe',
    at: place(25, 4, -28),
    draw: church,
    zoom: 17.85,
    bearing: 76,
    replaces: 22,
  },
  {
    name: 'Tour Bleue',
    at: place(601, 8),
    draw: blueTower,
    zoom: 17.54,
    bearing: -84,
    tall: true,
    replaces: 16,
  },
  {
    name: 'Stade du Pays',
    at: place(619, -292, -29),
    draw: stadium,
    zoom: 16.95,
    bearing: 20,
    replaces: [58, 77],
  },
  {
    name: 'Gare de Charleroi',
    station: 'gs:tec:p_MCEN',
    at: place(-444, 805, 10),
    draw: central,
    zoom: 17.3,
    bearing: 168,
    replaces: [77, 13],
  },
  {
    name: 'Rive Gauche',
    at: shoppingCentre,
    draw: riveGauche,
    zoom: 17.76,
    bearing: -65,
    replaces: 2,
  },
  {
    name: 'Centre Albert',
    at: place(-290, 426, 12),
    draw: albert,
    zoom: 17.5,
    bearing: 156,
    tall: true,
    replaces: 16,
  },
  {
    name: 'Station Piges',
    station: 'tec:s-dampremypigesm',
    at: place(-552, -381),
    draw: piges,
    zoom: 18.26,
    bearing: -37,
    mapOnly: true,
  },
  {
    name: 'Chapelle Saint-Ghislain',
    at: place(-1314.5, -193, -11),
    draw: dampremy,
    zoom: 19,
    bearing: 52,
    replaces: 5,
  },
  {
    name: 'Viaduc de Providence',
    at: place(-2640, -92),
    draw: providence,
    zoom: 17.3,
    bearing: 21,
    mapOnly: true,
  },
  {
    name: 'Notre-Dame de Marchienne',
    at: place(-3469, 618, 67),
    draw: marchienne,
    zoom: 17.9,
    bearing: 122,
    tall: true,
    replaces: [27, 10],
  },
  {
    get name() {
      return tr('Entrée de Palais')
    },
    station: 'tec:s-charleroipalaism',
    at: palaisAccess,
    draw: palaisEntrance,
    zoom: 19.95,
    bearing: -58,
    pitch: 62,
    replaces: [7.1, 10.8],
  },
  {
    get name() {
      return tr('Entrées de Waterloo')
    },
    station: 'tec:s-charleroiwaterloom',
    at: place(376.94, -556.08, 37.4),
    draw: waterlooEntrances,
    zoom: 20.61,
    bearing: 37,
    pitch: 56,
    mapOnly: true,
  },
]
const replacements = [
  ...landmarks,
  ...replacedTowers,
  ...waterlooAccess.map(({ at, width, length }) => ({
    at,
    replaces: [width / 2, length / 2] as [number, number],
  })),
]
export function replacedBuilding(x: number, z: number) {
  return replacements.some(({ at, replaces }) => {
    if (!replaces) return false
    const dx = x - at.x,
      dz = z - at.z
    if (typeof replaces === 'number') return dx ** 2 + dz ** 2 < replaces ** 2
    return (
      Math.abs(dx * at.cos + dz * at.sin) < replaces[0] &&
      Math.abs(dz * at.cos - dx * at.sin) < replaces[1]
    )
  })
}
