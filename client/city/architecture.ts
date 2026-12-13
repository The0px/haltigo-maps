import type { Batch } from './batch'
import { inCentre, type Feature } from './plan'
import type { Vec } from './space'

const brick = ['#b46c52', '#cfb194', '#a46c5b', '#d9c7bc', '#b37e66', '#dad6d1', '#bf8c76', '#995543']
const stone = ['#f3dbcf', '#f7e4d7', '#f9d4c2', '#fdf1dd', '#f8e9df', '#ffedd3', '#f4e3de', '#fbe4d9']
const slate = ['#5f5561', '#66545a', '#904d3d', '#566074', '#616573', '#8f5546', '#535e70', '#5a5960']
const zinc = ['#b7b9cd', '#c6bdc2', '#ebb499', '#bbc9dc', '#bec4cf', '#e7b49c', '#b5c1d6', '#ccbfbd']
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
      ? '#cdd7de'
      : seed % 2
        ? '#aea79e'
        : '#acb8b9'
    : office
      ? map
        ? '#e1e2eb'
        : '#d7cdbf'
      : (map ? stone : brick)[seed % 8]
  const roof = factory
    ? map
      ? '#bbc8d8'
      : '#737477'
    : office
      ? map
        ? '#cad5de'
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

// The signed area fixes the outward normal even when the OSM way is
// wound backwards. All trim, glazing and porches use this same surface.
export function walls(path: number[], front: number, draw: (side: Facade) => void) {
  let area = 0
  for (let i = 0; i < path.length; i += 2) {
    const j = (i + 2) % path.length
    area += path[i] * path[j + 1] - path[j] * path[i + 1]
  }
  const sign = Math.sign(area) || 1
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
    draw({ at, length, light: 0.83 - 0.18 * a - 0.19 * b, front: i === 2 * front, end })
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
