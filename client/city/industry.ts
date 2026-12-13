import type { Batch } from './batch'
import { offset, place, point, type Frame } from './space'

const concrete = '#b6b5ab',
  rim = '#666f7a',
  brick = '#ac6240'
function coolingTower(g: Batch, f: Frame) {
  g.lathe(
    f,
    [
      [3, 22, 0.58],
      [9, 20],
      [19, 17.4],
      [32, 15.2],
      [46, 14.4],
      [55, 14.7],
      [56, 14.9],
    ],
    concrete,
    32,
  )
  g.lathe(
    f,
    [
      [54, 14.75],
      [55, 15],
      [56, 14.92],
      [56, 13.8],
      [34, 13, 0.4],
    ],
    rim,
    32,
  )
  for (let i = 0; i < 28; i++) {
    const p = (j: number, y: number, r: number) =>
      point(f, r * Math.sin((j * Math.PI) / 14), y, r * Math.cos((j * Math.PI) / 14))
    for (const n of [-1, 1]) g.rod(p(i, 0, 22.5), p(i + n * 0.6, 3.8, 21.64), 0.33, rim, 4)
  }
  g.lathe(
    f,
    [
      [0, 21],
      [4, 21],
      [4, 0],
    ],
    '#565567',
    24,
  )
}
function reservoir(g: Batch, f: Frame) {
  g.lathe(
    f,
    [
      [0, 1.52],
      [18, 1.42],
      [22, 4.92],
      [27.2, 5.1],
      [28, 0],
    ],
    '#dfd6bf',
    18,
  )
  g.lathe(
    f,
    [
      [21.8, 5],
      [22.6, 5.15],
    ],
    brick,
    18,
  )
  g.lathe(
    f,
    [
      [26.4, 5.17],
      [27.4, 5.22],
      [27.5, 4.8],
    ],
    rim,
    18,
  )
  for (const s of [-1, 1]) g.box(f, s * 0.375, 0, -1.47, 0.112, 18, 0.112, rim)
  for (let i = 0; i < 33; i++) g.box(f, 0, i * 0.53, -1.47, 0.794, 0.072, 0.076, rim)
}
function stack(h: number, r: number) {
  return (g: Batch, f: Frame) => {
    g.lathe(
      f,
      [
        [0, r],
        [h * 0.234, r * 0.91],
        [h, r * 0.59],
        [h, 0],
      ],
      h > 50 ? concrete : brick,
      14,
    )
    for (const n of [0.26, 0.5, 0.75, 0.91, 0.98]) {
      const radius = r * (1.04 - 0.4 * n)
      g.lathe(
        f,
        [
          [h * n, radius],
          [h * n + 0.67, radius],
        ],
        rim,
        14,
      )
    }
    if (h > 50)
      for (const n of [0.69, 0.81, 0.93]) {
        const rad = r * (1.042 - 0.416 * n)
        g.lathe(
          f,
          [
            [h * n, rad],
            [h * (n + 0.057), rad * 0.98],
          ],
          brick,
          14,
        )
      }
    g.box(offset(f, 0, 0, r * 0.91), 0, 0, 0, 0.37, h * 0.71, 0.26, rim)
  }
}

// OSM anchors along the Sambre. Tower profiles, pipe supports and heights
// without a surveyed value are illustrative.
const powerStation = { at: place(-2339, -17), draw: coolingTower, replaces: 21 }
export const reservoirs = [
  [-2737, -128],
  [-2205, 182],
  [-2149, 96],
].map(([x, z]) => ({ at: place(x, z), draw: reservoir, replaces: 3 }))
export const replacedTowers = [powerStation, ...reservoirs]
export const industry = [
  ...replacedTowers,
  ...[
    [-1436, -4, 85, 3.9],
    [-2254, -235, 120, 3.6],
    [-2482, -121, 42, 2.1],
    [-2490, -248, 48, 2.4],
    [-2785, -190, 51, 2.2],
    [-2783, -140, 23, 0.72],
    [-2783, -143, 23, 0.72],
    [-1765, 181, 54, 2.4],
    [-3023, 291, 46, 2.4],
  ].map(([x, z, h, r]) => ({ at: place(x, z), draw: stack(h, r) })),
]
