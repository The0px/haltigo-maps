import type { Batch, Tile } from '../city/batch'
import { architecture, awning, walls, type Facade } from '../city/architecture'
import { roofTop } from '../city/blocks'
import { dimensions, type Feature } from '../city/plan'
import type { Vec } from '../city/space'

function face(g: Batch, { at, light }: Facade) {
  return (
    left: number,
    right: number,
    bottom: number,
    top: number,
    offset: number,
    color: string,
    tile?: Tile,
    brightness = 1,
  ) => {
    const l = light * brightness
    g.quad(
      at(left, bottom, offset),
      at(right, bottom, offset),
      at(right, top, offset),
      at(left, top, offset),
      color,
      l * 0.83,
      l * 1.12,
      tile,
    )
  }
}

function yard(g: Batch, side: Facade, h: number) {
  const { at: p } = side
  const shade = Math.min(3.2, h * 0.33)
  const shadow = (u: number): Vec => {
    const [x, y, z] = p(u, -0.344)
    return [x - shade, y, z - shade * 0.85]
  }
  g.quad(p(0, -0.344), p(1, -0.344), shadow(1), shadow(0), '#839279', 0.43, 0.95)
  if (side.front) {
    const depth = Math.min(3.62, side.length * 0.42)
    g.quad(
      p(0, -0.285),
      p(1, -0.285),
      p(1, -0.285, depth),
      p(0, -0.285, depth),
      '#d8d1c6',
      0.59,
      1.18,
      'pavers',
    )
  }
}

// Long industrial halls on the Sambre have a masonry plinth, ribbed metal
// bays, a continuous band of high windows and exposed steel supports.
function hall(g: Batch, side: Facade, height: number, seed: number) {
  const { at: p, length } = side,
    paint = face(g, side)
  const count = Math.max(1, Math.round(length / 9.3))
  const base = Math.min(height * 0.41, 4.7)
  const lintel = height * 0.69,
    trim = seed % 2 ? '#864b39' : '#505c63'
  for (let n = 0; n < count; n++) {
    const a = n / count,
      b = (n + 1) / count
    paint(a, b, -0.416, base, 0.026, seed % 3 ? '#ae7764' : '#c3bdb0', 'brick')
    paint(a, b, base, height, 0.021, seed % 3 ? '#baa79a' : '#b0babc', 'metal')
    const inset = Math.min(0.09, (0.32 * count) / length) / count
    paint(
      a + inset,
      b - inset,
      lintel,
      lintel + Math.min(3.23, height * 0.168),
      0.054,
      '#dfe5e6',
      'clerestory',
    )
    paint(a, a + inset, -0.34, height, 0.117, trim)
    paint(a, a + inset * 0.32, -0.34, height, 0.132, '#d3b49b')
    if (n % 4 === 0 && height > 5 && length > 7) {
      paint(a + inset * 3, b - inset * 3, -0.4, base + 0.5, 0.057, '#65686c', 'metal')
      paint(a + inset * 3, b - inset * 3, base + 0.5, base + 0.73, 0.079, trim)
    }
  }
  for (const y of [base, lintel - 0.14, height - 0.31]) paint(0, 1, y, y + 0.18, 0.155, trim)
  if (length > 17 && height > 6) {
    for (const [y, r] of [
      [base + 0.94, 0.182],
      [base + 1.47, 0.112],
    ]) {
      const pipe = (u: number, t: number): Vec => p(u, y + Math.sin(t) * r, 0.56 + Math.cos(t) * r)
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3,
          b = ((j + 1) * Math.PI) / 3
        g.quad(
          pipe(0, a),
          pipe(1, a),
          pipe(1, b),
          pipe(0, b),
          '#9d9688',
          0.8 + 0.51 * Math.sin(a),
          0.8 + 0.51 * Math.sin(b),
        )
      }
    }
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count
      g.quad(
        p(u, base, 0.2),
        p(u, base + 0.6, 0.86),
        p(u, base + 0.78, 0.86),
        p(u, base + 0.78, 0.2),
        trim,
      )
      paint(u - 0.082 / length, u + 0.082 / length, base + 0.62, base + 1.64, 0.77, trim)
    }
  }
}

function storefront(g: Batch, side: Facade, height: number, accent: string) {
  const paint = face(g, side),
    y = Math.min(3.4, height)
  paint(0.027, 0.973, -0.291, y - 0.13, 0.034, accent)
  paint(0.046, 0.22, -0.254, y - 0.54, 0.056, '#f8f6df', 'door')
  const count = Math.ceil(side.length / 9)
  for (let j = 0; j < count; j++) {
    const u = 0.239 + (j * 0.712) / count
    paint(u, u + 0.704 / count, 0.09, y - 0.68, 0.067, '#ffefe0', 'store', 1.3)
  }
  paint(0.045, 0.955, 0.04, 0.12, 0.082, '#eadcbd')
  awning(g, side, y - 0.38, accent)
}

function flats(g: Batch, side: Facade, seed: number, h: number) {
  const p = side.at,
    paint = face(g, side)
  const levels = Math.min(18, Math.max(1, Math.round(h / 3.18)))
  const w = Math.min(1.184, side.length * 0.23)
  for (let level = 0; level < levels; level++) {
    const base = (level * h) / levels
    paint(0.025, 0.975, base + 0.52, base + h / levels - 0.44, 0.071, '#e1e4df', 'clerestory', 1.21)
    paint(0, 1, base + 0.029, base + 0.35, 0.105, '#ecdfce')
    if (!level || !side.front || side.length > 42 || seed % 3 === 0) continue
    for (const y of [base, base + 0.14, base + 0.916]) {
      g.quad(p(0.074, y), p(0.93, y), p(0.93, y, w), p(0.074, y, w), '#c4beb3', 0.65, 1.22)
    }
    paint(0.074, 0.93, base - 0.054, base + 0.14, w, '#e7d0bc')
    paint(0.074, 0.93, base + 0.19, base + 0.815, w - 0.04, '#829aa6')
    paint(0.074, 0.93, base + 0.811, base + 0.93, w, '#515964')
  }
  if (side.front)
    paint(0.08, 0.08 + Math.min(0.48, 2.4 / side.length), -0.33, 2.45, 0.17, '#e3e3da', 'door')
}

export function building(
  g: Batch,
  feature: Feature,
  seed: number,
  detail: boolean,
  adjacent?: number[],
) {
  const shape = dimensions(feature, seed, detail),
    { h } = shape
  const path = feature[2]
  const { front, shop, office, factory, wall, roof, accent, finish } = architecture(feature, seed, false)
  const floors = Math.max(1, Math.min(10, Math.round(h / 3.24)))
  walls(path, front, (side, edge) => {
    const { at: p, light, length } = side
    const adjoining = adjacent?.[edge]
    if (!detail || length < 2.16 || adjoining != null) {
      const base = adjoining ?? -0.45
      if (base < h) g.quad(p(0, base), p(1, base), p(1, h), p(0, h), wall, light * 0.55, light * 1.11)
      return
    }
    const paint = face(g, side)
    yard(g, side, h)
    if (factory) {
      hall(g, side, h, seed)
      return
    }
    const panels = Math.max(1, Math.round(length / 8))
    for (let j = 0; j < panels; j++) {
      const a = j / panels,
        b = (j + 1) / panels
      g.quad(
        p(a, -0.435),
        p(b, -0.435),
        p(b, h),
        p(a, h),
        wall,
        light * 0.67,
        light * 1.28,
        finish === 'brick' ? 'brick' : 'cement',
      )
    }
    paint(0, 1, -0.39, 0.31, 0.031, '#aeaaa5', 'slab')
    paint(0, 1, h - 0.27, h - 0.052, 0.061, '#57504d')
    paint(0, 1, h - 0.117, h + 0.02, 0.134, seed % 2 ? roof : '#f5e9d8')
    if (office && h >= 6 && length >= 5.1) {
      flats(g, side, seed, h)
      return
    }
    if (side.end && !shop && length < 18) return
    if (shop && side.front) storefront(g, side, h, accent)
    const count = Math.max(1, Math.round(length / (seed % 2 ? 2.54 : 3.13)))
    const width = length / count
    for (let i = shop && side.front ? 1 : 0; i < floors; i++) {
      const base = (i * h) / floors
      const top = base + Math.min(2.68, h / floors - 0.36)
      const lintel = seed % 4 === 2 || (side.front && seed % 5 === 1)
      if (lintel && i) paint(0, 1, base - 0.075, base + 0.07, 0.056, '#e5d6c6')
      for (let c = 0; c < count; c++) {
        const door = side.front && i === 0 && c === (seed % 3 ? 0 : count - 1)
        const center = (c + 0.5) / count
        const half = Math.min(width * 0.372, door ? 0.58 : !i && seed % 2 ? 0.94 : 0.689) / length
        const left = center - half,
          right = center + half
        const bottom = door ? -0.266 : base + Math.min((h / floors) * 0.22, 0.719)
        const tile = door ? 'door' : (c + i * 5 + seed) % 7 === 0 ? 'shutter' : 'casement'
        const glass = door && seed % 2 ? '#ffcdab' : (c + i + seed) % 11 === 0 ? '#ffe8af' : '#fffcf6'
        paint(left, right, bottom, top, 0.061, glass, tile, 1.28)
        if (door) {
          for (let k = 0; k < 2; k++) {
            const wide = (0.12 + k * 0.09) / length
            g.quad(
              p(left - wide, -0.098 - k * 0.093, 0.049),
              p(right + wide, -0.098 - k * 0.093, 0.049),
              p(right + wide, -0.098 - k * 0.093, 0.41 + k * 0.22),
              p(left - wide, -0.098 - k * 0.093, 0.41 + k * 0.22),
              '#aaa9a1',
            )
          }
        }
        if (lintel || door)
          paint(left - 0.115 / length, right + 0.115 / length, top, top + 0.139, 0.096, '#f1e4cf')
      }
    }
    if (side.front) {
      paint(0.011, 0.011 + 0.088 / length, -0.2, h - 0.042, 0.128, '#716c62')
      paint(0.011, 0.011 + 0.037 / length, -0.2, h - 0.042, 0.141, '#c7c5bc')
    }
  })
  roofTop(g, path, shape, roof, wall)
}
