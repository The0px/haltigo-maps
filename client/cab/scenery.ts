import { ShapeUtils, Vector2 } from 'three'
import { api } from '../data'
import type { Rail } from '../map/railNetwork'
import { Batch } from './batch'
import { frame, origin, scale, type Vec } from './path'

type Kind = 'building' | 'factory' | 'street' | 'avenue' | 'river' | 'green' | 'water'
type Feature = [kind: Kind, height: number, coords: number[]]
export type Scenery = { origin: number[]; scale: number[]; features: Feature[] }
const size = 120
const key = (x: number, z: number) => Math.floor(x / size) * 10000 + Math.floor(z / size)
const tiles = new Map<number, Feature[]>()
const large = new Map<number, number[]>()
let pending: Promise<void> | undefined

function bounds(path: number[]) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (let i = 0; i < path.length; i += 2) {
    left = Math.min(left, path[i])
    right = Math.max(right, path[i])
    top = Math.min(top, path[i + 1])
    bottom = Math.max(bottom, path[i + 1])
  }
  return { left, top, right, bottom }
}

export function indexScene(data: Scenery) {
  if (!origin.every((v, i) => data.origin[i] === v && data.scale[i] === scale[i]))
    throw Error('Projection incompatible')
  tiles.clear()
  large.clear()
  for (const feature of data.features) {
    const { left, top, right, bottom } = bounds(feature[2])
    if (right - left < 2 * size && bottom - top < 2 * size) {
      const id = key((left + right) * 0.5, (top + bottom) * 0.5)
      if (!tiles.has(id)) tiles.set(id, [])
      tiles.get(id)!.push(feature)
    } else {
      const part = 1_000_000_000 + tiles.size
      tiles.set(part, [feature])
      for (let i = Math.floor(left / size); i <= Math.floor(right / size); i++)
        for (let j = Math.floor(top / size); j <= Math.floor(bottom / size); j++) {
          const id = i * 10000 + j
          if (!large.has(id)) large.set(id, [])
          large.get(id)!.push(part)
        }
    }
  }
}

export function loadScenery() {
  pending ??= api<Scenery>('scenery')
    .then(indexScene)
    .catch((error) => {
      pending = undefined
      throw error
    })
  return pending
}

// Ignore buildings which cover a platform, tunnel mouth or an offset track.
// The simplified ground plane cannot show streets passing over a tunnel.
function clearance(rail: Rail) {
  const grid = new Set<number>()
  const cell = (x: number, z: number) => Math.floor(x / 4) * 10000 + Math.floor(z / 4)
  for (let m = -32; m < rail.path.total + 33; m += 3) {
    const { x, z, sin, cos } = frame(rail, m)
    const id = cell(x - 1.7 * cos, z - 1.7 * sin)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) grid.add(id + i * 10000 + j)
  }
  return (x: number, z: number) => grid.has(cell(x, z))
}

function surface(g: Batch, path: number[], h: number, color: string) {
  const shape: Vector2[] = []
  for (let i = 0; i < path.length; i += 2) shape.push(new Vector2(path[i], path[i + 1]))
  const v = (i: number): Vec => [shape[i].x, h, shape[i].y]
  for (const [a, b, c] of ShapeUtils.triangulateShape(shape, [])) g.quad(v(a), v(b), v(c), v(c), color)
}

function avenue(g: Batch, path: number[], kind: Kind) {
  const major = kind === 'avenue',
    water = kind === 'river',
    half = major ? 5 : water ? 13 : 2.9
  const y = water ? -0.32 : major ? -0.235 : -0.27
  let before: number[] = []
  for (let i = 2; i < path.length; i += 2) {
    const x = path[i - 2],
      z = path[i - 1]
    const dx = path[i] - x,
      dz = path[i + 1] - z,
      d = Math.hypot(dx, dz)
    if (!d) continue
    const a = dz / d,
      b = -dx / d
    const p = (u: number, v: number, h = y): Vec => [x + a * u + dx * v, h, z + b * u + dz * v]
    const shade = water ? '#619ba7' : major ? '#888b91' : '#999c9d'
    g.quad(p(-half, 0), p(half, 0), p(half, 1), p(-half, 1), shade)
    if (before.length)
      g.quad([before[0], y, before[1]], [before[2], y, before[3]], p(half, 0), p(-half, 0), shade)
    before = [path[i] - a * half, path[i + 1] - b * half, path[i] + a * half, path[i + 1] + b * half]
    if (major)
      for (const edge of [half - 0.24, -half + 0.24])
        g.quad(
          p(edge, 0, y + 0.016),
          p(edge + 0.12, 0, y + 0.016),
          p(edge + 0.12, 1, y + 0.016),
          p(edge, 1, y + 0.016),
          '#eee8d7',
        )
  }
}
const wallPalette = [
  '#a66d59',
  '#cdae90',
  '#b07860',
  '#d7c6ba',
  '#ba846d',
  '#d5d4cb',
  '#d4c2b9',
  '#995342',
]
const roofPalette = ['#776358', '#964f3f', '#565d68', '#6b717b']
const leaves = ['#72984d', '#4d8053', '#638a54', '#8aa455']

function tree(g: Batch, x: number, z: number, seed: number) {
  const h = 4 + (seed % 7) * 0.61,
    r = h * 0.4
  const f = { x, z, y: 0, sin: 0, cos: 1 }
  g.box(f, 0, -0.4, 0, 0.33, h * 0.55, 0.36, '#6a5145')
  const shade = leaves[seed % leaves.length]
  const shadow: Vec = [x - 0.45 * r, -0.35, z - 0.4 * r]
  for (let i = 0; i < 7; i++) {
    const p = (j: number, w: number, y: number): Vec => [
      x + r * w * Math.sin((j * Math.PI * 2) / 7),
      h * y,
      z + r * w * Math.cos((j * Math.PI * 2) / 7),
    ]
    const tip = (j: number): Vec => [
      shadow[0] + r * 1.35 * Math.sin((j * Math.PI * 2) / 7),
      -0.35,
      shadow[2] + r * Math.cos((j * Math.PI * 2) / 7),
    ]
    g.quad(shadow, shadow, tip(i), tip(i + 1), '#82a467', 0.36, 0.87)
    const l = 0.68 + 0.34 * Math.cos(i)
    g.quad(p(i, 0.58, 0.34), p(i + 1, 0.58, 0.34), p(i + 1, 1, 0.61), p(i, 1, 0.61), shade, l * 0.45, l)
    g.quad(p(i, 1, 0.61), p(i + 1, 1, 0.61), p(i + 1, 0.52, 0.97), p(i, 0.52, 0.97), shade, l, l * 1.35)
    g.quad(p(i, 0.52, 0.97), p(i + 1, 0.52, 0.97), p(0, 0, 1.08), p(0, 0, 1.08), shade, 1.25)
  }
}

function roofTop(g: Batch, path: number[], h: number, rise: number, roof: string, wall: string) {
  if (!rise) return surface(g, path, h, roof)
  const corners: Vec[] = []
  for (let i = 0; i < 8; i += 2) corners.push([path[i], h, path[i + 1]])
  const length = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[2] - b[2])
  if (length(corners[0], corners[1]) > length(corners[1], corners[2])) corners.push(corners.shift()!)
  const [a, b, c, d] = corners
  const ridge = (p: Vec, q: Vec): Vec => [(p[0] + q[0]) / 2, h + rise, (p[2] + q[2]) / 2]
  const u = ridge(a, b),
    v = ridge(c, d)
  g.quad(a, b, u, u, wall, 0.69, 0.8)
  g.quad(c, d, v, v, wall, 0.78, 0.9)
  g.quad(b, c, v, u, roof, 0.66, 0.82)
  g.quad(d, a, u, v, roof, 1, 1.15)
}

function building(g: Batch, feature: Feature, seed: number, detailed: boolean) {
  const [kind, height, path] = feature
  const factory = kind === 'factory'
  const top = height || (factory ? 7 + (seed % 6) : 7 + (seed % 5))
  const rise =
    !factory && path.length === 8 && top > 5 && top < 15 && seed % 5 ? Math.min(top * 0.23, 2.1) : 0
  const h = top - rise
  const wall = factory ? '#b4b8bc' : wallPalette[seed % wallPalette.length],
    roof = roofPalette[(seed >> 2) % 4]
  const floors = Math.max(1, Math.round(h / 3.15))
  let area = 0
  for (let i = 0; i < path.length; i += 2) {
    const j = (i + 2) % path.length
    area += path[i] * path[j + 1] - path[j] * path[i + 1]
  }
  for (let i = 0; i < path.length; i += 2) {
    const next = (i + 2) % path.length
    const x = path[i],
      z = path[i + 1],
      dx = path[next] - x,
      dz = path[next + 1] - z
    const length = Math.hypot(dx, dz)
    if (!length) continue
    const a = (dz / length) * Math.sign(area),
      b = (-dx / length) * Math.sign(area)
    const p = (u: number, y: number, offset = 0): Vec => [
      x + dx * u + a * offset,
      y,
      z + dz * u + b * offset,
    ]
    const lit = 0.8 + 0.24 * a + 0.22 * b
    g.quad(p(0, -0.45), p(1, -0.45), p(1, h), p(0, h), wall, lit * 0.72, lit)
    if (!detailed || length < 2.5) continue
    const shade = Math.min(3.2, h * 0.33)
    const shaded = (u: number): Vec => {
      const [x, y, z] = p(u, -0.344)
      return [x - shade, y, z - shade * 0.85]
    }
    g.quad(p(0, -0.344), p(1, -0.344), shaded(1), shaded(0), '#9ba086', 0.52, 0.76)
    g.quad(p(0, -0.25, 0.04), p(1, -0.25, 0.04), p(1, 0.27, 0.04), p(0, 0.27, 0.04), '#766e66', lit)
    g.quad(
      p(0, h - 0.19, 0.06),
      p(1, h - 0.19, 0.06),
      p(1, h + 0.08, 0.06),
      p(0, h + 0.08, 0.06),
      roof,
      lit,
    )
    const count = Math.max(1, Math.round(length / (factory ? 7 : 3.25)))
    const levels = factory ? 1 : Math.min(floors, 10)
    for (let level = 0; level < levels; level++)
      for (let c = 0; c < count; c++) {
        const left = (c + 0.24) / count,
          right = (c + 0.76) / count
        const y = ((level + 0.15) * h) / levels
        const door = level === 0 && c === 0 && length > 5
        const bottom = door ? -0.26 : y,
          top = y + Math.min(1.76, (h * 0.56) / levels)
        const glass = door ? '#414c59' : (c + level + seed) % 7 === 0 ? '#b2c3c6' : '#506777'
        g.quad(
          p(left, bottom, 0.04),
          p(right, bottom, 0.04),
          p(right, top, 0.04),
          p(left, top, 0.04),
          glass,
          lit * 1.15,
          lit * 0.69,
        )
        if (!door)
          g.quad(
            p(left, y, 0.085),
            p(right, y, 0.085),
            p(right, y + 0.11, 0.085),
            p(left, y + 0.11, 0.085),
            '#dfdcd1',
            lit,
          )
      }
  }
  roofTop(g, path, h, rise, roof, wall)
}

// Spatial buckets keep the complete local street plan off the GPU. Build
// small nearby tiles as the cab moves. A large outline is only drawn once.
export function neighborhood(rail: Rail) {
  const blocked = clearance(rail)
  function overTrack(path: number[]) {
    for (let i = 0; i < path.length; i += 2) {
      const j = (i + 2) % path.length,
        x = path[i],
        z = path[i + 1]
      const dx = path[j] - x,
        dz = path[j + 1] - z
      const samples = Math.ceil(Math.hypot(dx, dz) / 5)
      for (let n = 0; n < samples; n++)
        if (blocked(x + (dx * n) / samples, z + (dz * n) / samples)) return true
    }
    return false
  }
  function build(id: number, detail: boolean) {
    const g = new Batch()
    for (const f of tiles.get(id) ?? []) {
      const [kind, , path] = f
      const { left, top, right, bottom } = bounds(path)
      const x = (left + right) * 0.5,
        z = (top + bottom) * 0.5
      const seed = Math.abs(path[0] * 137 + path[1] * 31)
      if (kind === 'factory' || kind === 'building') {
        if (blocked(x, z) || overTrack(path)) continue
        building(g, f, seed, detail)
      } else if (kind === 'green' || kind === 'water') {
        surface(g, path, kind === 'green' ? -0.37 : -0.33, kind === 'green' ? '#86ac71' : '#669daf')
        if (kind === 'green')
          for (let i = 0; i < path.length; i += 6) {
            const x = path[i],
              z = path[i + 1]
            if (!blocked(x, z)) tree(g, x, z, seed + i)
          }
      } else avenue(g, path, kind)
    }
    return g.finish()
  }
  function nearby(x: number, z: number) {
    const ids = new Map<number, boolean>()
    for (let i = -3; i <= 3; i++)
      for (let j = -3; j <= 3; j++) {
        const id = key(x + i * size, z + j * size)
        if (Math.hypot(i, j) > 3.8) continue
        if (tiles.has(id)) ids.set(id, Math.max(Math.abs(i), Math.abs(j)) < 2)
        for (const part of large.get(id) ?? []) ids.set(part, false)
      }
    return ids
  }
  return { build, nearby, key }
}
