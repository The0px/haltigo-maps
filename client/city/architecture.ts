import type { Batch } from './batch'
import { dimensions, inCentre, seedAt, type Feature } from './plan'
import type { Vec } from './space'

const brick = ['#b46c52', '#cfb194', '#a46c5b', '#d9c7bc', '#b37e66', '#dad6d1', '#bf8c76', '#995543']
const stone = ['#f6f1e9', '#f9f4ed', '#f5eee4', '#fff9ef', '#f8f6f0', '#fbf7f0', '#eff0ef', '#fff8ee']
const slate = ['#5f5561', '#66545a', '#904d3d', '#566074', '#616573', '#8f5546', '#535e70', '#5a5960']
const zinc = ['#efeff1', '#f4f2ee', '#f5efea', '#eaedf3', '#f6f5f3', '#f2ece4', '#e7ebf1', '#f4f2ed']
const awnings = ['#bd4b35', '#367873', '#355277', '#d19934', '#a34148', '#306d91']

// Use one architectural language at both scales. The aerial colours are
// lighter to keep coloured line and station markers legible over the city.
export function architecture(feature: Feature, seed: number, map: boolean) {
  const [kind, , path, profile, frontage] = feature
  const [front = -1, use = 'plain'] = frontage ?? []
  const factory = kind === 'factory'
  const office =
    use === 'office' || use === 'apartments' || (use === 'plain' && (profile?.[0] ?? 0) > 153)
  const finish = factory
    ? 'metal'
    : office || seed % 5 === 1 || (inCentre(path) && seed % 3 === 0)
      ? 'stone'
      : 'brick'
  const wall = factory
    ? map
      ? '#e0e6ea'
      : seed % 2
        ? '#aea79e'
        : '#acb8b9'
    : office
      ? map
        ? '#e9edf3'
        : '#d7cdbf'
      : (map ? stone : brick)[seed % 8]
  const roof = factory
    ? map
      ? '#d5dee7'
      : '#737477'
    : office
      ? map
        ? '#dce5ed'
        : '#797d82'
      : (map ? zinc : slate)[(seed >> 2) % 8]
  return {
    front,
    shop: use === 'shop',
    factory,
    office,
    finish,
    wall,
    roof,
    accent: awnings[(seed >> 3) % awnings.length],
  }
}

export type Facade = {
  at: (u: number, y: number, offset?: number) => Vec
  length: number
  light: number
  front: boolean
  end: boolean
}

function winding(path: number[]) {
  let area = 0
  for (let i = 0; i < path.length; i += 2) {
    const j = (i + 2) % path.length
    area += path[i] * path[j + 1] - path[j] * path[i + 1]
  }
  return Math.sign(area) || 1
}

// Only join neighbours drawn together. A building removed for a walking
// path, a platform or a different tile must leave a closed exterior wall.
export function partyWalls(homes: Feature[], detail: boolean) {
  const bases = new Map<Feature, number[]>()
  const edges = new Map<string, { home: Feature; edge: number; side: number; h: number }>()
  function join(home: Feature, edge: number, height: number) {
    let levels = bases.get(home)
    if (!levels) bases.set(home, (levels = []))
    levels[edge] = height
  }
  for (const home of homes) {
    const path = home[2],
      sign = winding(path)
    const { h } = dimensions(home, seedAt(path[0], path[1]), detail)
    for (let i = 0; i < path.length; i += 2) {
      const j = (i + 2) % path.length
      const x = path[i],
        z = path[i + 1],
        u = path[j],
        v = path[j + 1]
      if (x === u && z === v) continue
      const forward = x < u || (x === u && z < v)
      const key = forward ? `${x},${z}/${u},${v}` : `${u},${v}/${x},${z}`
      const side = forward ? sign : -sign
      const other = edges.get(key)
      if (!other) edges.set(key, { home, edge: i / 2, side, h })
      else if (other.home !== home && other.side !== side) {
        join(home, i / 2, other.h)
        join(other.home, other.edge, h)
        edges.delete(key)
      }
    }
  }
  return bases
}

// The signed area fixes the outward normal even when the OSM way is
// wound backwards. All trim, glazing and porches use this same surface.
export function walls(path: number[], front: number, draw: (side: Facade, edge: number) => void) {
  const sign = winding(path)
  const ix = Math.max(0, 2 * front)
  const fx = path[(ix + 2) % path.length] - path[ix],
    fz = path[((ix + 2) % path.length) + 1] - path[ix + 1]
  const width = Math.hypot(fx, fz)
  for (let i = 0; i < path.length; i += 2) {
    const j = (i + 2) % path.length
    const x = path[i],
      z = path[i + 1],
      dx = path[j] - x,
      dz = path[j + 1] - z
    const length = Math.hypot(dx, dz)
    if (!length) continue
    const a = (sign * dz) / length,
      b = (-sign * dx) / length
    const at = (u: number, y: number, out = 0): Vec => [x + dx * u + a * out, y, z + dz * u + b * out]
    const end = front !== -1 && Math.abs(fx * dx + fz * dz) < length * width * 0.44
    draw({ at, length, light: 0.83 - 0.18 * a - 0.19 * b, front: i === 2 * front, end }, i / 2)
  }
}

export function awning(g: Batch, side: Facade, y: number, color: string) {
  const p = side.at
  const reach = Math.min(1.13, side.length * 0.14)
  g.quad(
    p(0.04, y + 0.18, 0.08),
    p(0.96, y + 0.18, 0.08),
    p(0.96, y - 0.11, reach),
    p(0.04, y - 0.11, reach),
    color,
    0.84,
    1.31,
  )
  g.quad(
    p(0.04, y - 0.32, reach),
    p(0.96, y - 0.32, reach),
    p(0.96, y - 0.11, reach),
    p(0.04, y - 0.11, reach),
    color,
    0.57,
    1.08,
  )
}
