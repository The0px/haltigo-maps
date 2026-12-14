import { Group, type Mesh, type MeshBasicMaterial } from 'three'
import {
  bounds,
  checkProjection,
  cityPlan,
  seedAt,
  type Scenery,
  type Feature,
  type Kind,
  type Planting,
  type Crossing,
  type Parked,
} from '../city/plan'
import { surface, tree, crossing } from '../city/blocks'
import { building } from './facades'
import { partyWalls } from '../city/architecture'
import { lights, parkedCar, structure } from '../city/streets'
import { landmarks, replacedBuilding, type Landmark } from '../city/landmarks'
import { industry } from '../city/industry'
export type { Scenery } from '../city/plan'
import type { Rail } from '../map/railNetwork'
import { Batch } from '../city/batch'
import { frame } from './path'
import { trackLimit } from './alignment'
import { trackGap, stationPlans } from './stations'
import { place, type Clearance, type Vec } from '../city/space'

const size = 120
const key = (x: number, z: number) => Math.floor(x / size) * 10000 + Math.floor(z / size)
const tiles = new Map<number, Feature[]>()
type Furniture = {
  trees: Planting[]
  crossings: Crossing[]
  signals: Crossing[]
  cars: Parked[]
  landmarks: Pick<Landmark, 'draw' | 'at' | 'mapOnly'>[]
}
const streetDetails = new Map<number, Furniture>()
const large = new Map<number, number[]>()
const kerbs = new Map<number[], [number, number][]>()
const paved = new Set<Planting>()
let pending: Promise<void> | undefined

export function indexScene(data: Scenery) {
  checkProjection(data)
  tiles.clear()
  large.clear()
  streetDetails.clear()
  kerbs.clear()
  paved.clear()
  for (const [index, segment, left, right] of data.kerbs ?? []) {
    const path = data.features[index][2]
    let rows = kerbs.get(path)
    if (!rows) kerbs.set(path, (rows = []))
    rows[segment] = [left / 10, right / 10]
  }
  function at(x: number, z: number) {
    const id = key(x, z)
    if (!streetDetails.has(id))
      streetDetails.set(id, { trees: [], crossings: [], signals: [], cars: [], landmarks: [] })
    return streetDetails.get(id)!
  }
  for (const t of data.trees) at(t[0], t[1]).trees.push(t)
  for (const c of data.crossings) at(c[0], c[1]).crossings.push(c)
  for (const c of data.lights) at(c[0], c[1]).signals.push(c)
  for (const c of data.parking) at(c[0], c[1]).cars.push(c)
  for (const l of [...landmarks, ...industry]) at(l.at.x, l.at.z).landmarks.push(l)
  for (const feature of data.features) {
    const { left, top, right, bottom } = bounds(feature[2])
    if (feature[0] === 'street' || feature[0] === 'avenue')
      indexPlantings(feature[2], feature[0] === 'avenue')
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
  pending ??= cityPlan()
    .then(indexScene)
    .catch((error) => {
      pending = undefined
      throw error
    })
  return pending
}

// Flat map guidance and the WebGL views use the same neighbourhood index.
export function streetPlan(x: number, z: number) {
  const ids = new Set<number>()
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      const id = key(x + i * size, z + j * size)
      ids.add(id)
      for (const part of large.get(id) ?? []) ids.add(part)
    }
  const paths = { buildings: '', green: '', water: '', plaza: '' }
  for (const id of ids)
    for (const [kind, , coords] of tiles.get(id) ?? []) {
      const layer = kind === 'building' || kind === 'factory' ? 'buildings' : kind
      if (layer === 'buildings' || layer === 'green' || layer === 'water' || layer === 'plaza')
        paths[layer] += 'M' + coords.join(' ') + 'Z'
    }
  return paths
}

// Ignore buildings which cover a platform, tunnel mouth or an offset track.
// The simplified ground plane cannot show streets passing over a tunnel.
function clearance(rail: Rail) {
  const grid = new Set<number>()
  const stops = stationPlans(rail)
  const cell = (x: number, z: number) => Math.floor(x / 4) * 10000 + Math.floor(z / 4)
  const end = Math.min(trackLimit(rail), rail.path.total + 360)
  for (let m = -32; m < end; m += 3) {
    const { x, z, sin, cos } = frame(rail, m)
    const gap = trackGap(rail, stops, m)
    for (const shift of Math.abs(gap) > 4 ? [0, gap] : [gap / 2]) {
      const id = cell(x - shift * cos, z - shift * sin)
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) grid.add(id + i * 10000 + j)
    }
  }
  return (x: number, z: number) => grid.has(cell(x, z))
}

function streetExtent(path: number[], segment: number, half: number) {
  const pair = kerbs.get(path)?.[segment]
  return { left: pair?.[0] || half, right: pair?.[1] || half, widths: pair }
}

// The survey often includes parking bays and planted strips within the
// kerbs. Keep the mapped trees and give them a small bed where the simplified
// ground would otherwise show a trunk growing directly through the asphalt.
function indexPlantings(path: number[], major: boolean) {
  const half = major ? 5 : 2.9
  for (let j = 2; j < path.length; j += 2) {
    const x = path[j - 2],
      z = path[j - 1],
      dx = path[j] - x,
      dz = path[j + 1] - z
    const l = Math.hypot(dx, dz)
    if (!l) continue
    const { left, right } = streetExtent(path, j / 2 - 1, half)
    const pad = Math.max(left, right)
    const cell = (p: number) => Math.floor(p / size)
    const rightmost = cell(Math.max(x, path[j]) + pad),
      bottom = cell(Math.max(z, path[j + 1]) + pad)
    for (let i = cell(Math.min(x, path[j]) - pad); i <= rightmost; i++) {
      for (let k = cell(Math.min(z, path[j + 1]) - pad); k <= bottom; k++) {
        const items = streetDetails.get(i * 10000 + k)
        if (!items) continue
        for (const t of items.trees) {
          const u = t[0] - x,
            v = t[1] - z
          const along = u * dx + v * dz,
            offset = u * dz - v * dx
          if (along >= 0 && along <= l * l && offset >= -right * l && offset <= left * l) paved.add(t)
        }
      }
    }
  }
}

function avenue(g: Batch, path: number[], kind: Kind) {
  const major = kind === 'avenue',
    water = kind === 'river',
    half = major ? 5 : water ? 13 : 2.9
  const y = water ? -0.32 : major ? -0.235 : -0.27
  // Neighbouring road outlines overlap at junctions. Give every face on a
  // common plane the same finish so a new viewing angle cannot reveal a
  // different texture or gradient. Keep the kerb below intersecting lanes.
  const shade = water ? '#56b6d2' : major ? '#797f8b' : '#868b94'
  let before: [Vec, Vec] | undefined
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
    // Positive lateral coordinates are left of this digitised street.
    // Match each side separately. Road centre lines are often asymmetric.
    const { left, right, widths } = streetExtent(path, i / 2 - 1, half)
    const l = p(left, 0),
      r = p(-right, 0)
    if (before) {
      g.triangle(before[0], [x, y, z], r, shade)
      g.triangle(before[1], [x, y, z], l, shade)
    }
    before = [p(-right, 1), p(left, 1)]
    g.quad(r, l, before[1], before[0], shade)
    if (major || widths)
      for (const side of [-1, 1]) {
        const edge = side > 0 ? left : right
        const band = (inside: number, outside: number, h: number, tone: string) => {
          const from = side * (edge + inside),
            to = side * (edge + outside)
          g.quad(p(from, 0, h), p(to, 0, h), p(to, 1, h), p(from, 1, h), tone)
        }
        if (widths?.[side > 0 ? 0 : 1]) band(-0.08, 2.1, -0.289, '#e1dbd1')
        if (major || widths?.[side > 0 ? 0 : 1]) band(-0.08, 0.14, -0.28, '#faf6e9')
      }
  }
}

// Spatial buckets keep the complete local street plan off the GPU. Build
// small nearby tiles as the cab moves. A large outline is only drawn once.
type Corridor = Rail | Clearance
export function neighborhood(route: Corridor, material?: MeshBasicMaterial) {
  const walking = typeof route === 'function'
  const blocked = walking ? route : clearance(route)
  function overTrack(path: number[]) {
    for (let i = 0; i < path.length; i += 2) {
      const j = (i + 2) % path.length,
        x = path[i],
        z = path[i + 1]
      const dx = path[j] - x,
        dz = path[j + 1] - z
      const samples = Math.ceil(Math.hypot(dx, dz) / (walking ? 1 : 5))
      for (let n = 0; n < samples; n++)
        if (blocked(x + (dx * n) / samples, z + (dz * n) / samples)) return true
    }
    return false
  }
  function build(id: number, detail: boolean) {
    const g = new Batch()
    const homes: Feature[] = []
    for (const f of tiles.get(id) ?? []) {
      const [kind, , path] = f
      const { left, top, right, bottom } = bounds(path)
      const x = (left + right) * 0.5,
        z = (top + bottom) * 0.5
      if (kind === 'factory' || kind === 'building') {
        if (replacedBuilding(x, z) || blocked(x, z) || overTrack(path)) continue
        homes.push(f)
      } else if (kind === 'yard' || kind === 'plaza' || kind === 'parking') {
        surface(
          g,
          path,
          kind === 'yard' ? -0.415 : -0.317,
          kind === 'yard' ? '#9b9b93' : kind === 'parking' ? '#a6a4a0' : '#c3bdb5',
        )
      } else if (kind === 'green' || kind === 'water') {
        surface(g, path, kind === 'green' ? -0.37 : -0.33, kind === 'green' ? '#7cb55e' : '#4fa9ce')
      } else if (kind === 'street' || kind === 'avenue' || kind === 'river') avenue(g, path, kind)
      else if (detail || kind === 'overpass' || kind === 'rail') structure(g, f, blocked)
    }
    const adjacent = partyWalls(homes, detail)
    for (const f of homes) building(g, f, seedAt(f[2][0], f[2][1]), detail, adjacent.get(f))
    const items = streetDetails.get(id)
    if (items) {
      for (const t of items.trees) {
        const [x, z] = t
        if (blocked(x, z)) continue
        tree(g, x, z, detail)
        if (detail && paved.has(t)) {
          const f = place(x, z)
          g.lathe(
            f,
            [
              [-0.36, 0.88, 0.55],
              [-0.186, 0.82],
              [-0.186, 0.72, 1.08],
            ],
            '#d9d4c7',
            8,
          )
          g.lathe(
            f,
            [
              [-0.188, 0.72],
              [-0.188, 0, 0.61],
            ],
            '#7c9460',
            8,
          )
        }
      }
      for (const c of items.crossings) crossing(g, c, -0.205)
      if (detail) {
        for (const c of items.signals) lights(g, c, blocked)
        for (const car of items.cars) if (!blocked(car[0], car[1])) parkedCar(g, car)
      }
      // Map landmarks start at zero, while the pavements in this scene are
      // below the rail datum. Keep the walking line over the forecourts.
      if (items.landmarks.length)
        g.atHeight(walking ? -0.296 : 0, () => {
          for (const l of items.landmarks)
            if (walking || !l.mapOnly) l.draw(g, l.at, walking ? blocked : undefined)
        })
    }
    return g.finish(material)
  }
  function nearby(x: number, z: number) {
    const ids = new Map<number, boolean>()
    for (let i = -3; i <= 3; i++)
      for (let j = -3; j <= 3; j++) {
        const id = key(x + i * size, z + j * size)
        if (Math.hypot(i, j) > (walking ? 2.85 : 3.8)) continue
        if (tiles.has(id) || streetDetails.has(id)) ids.set(id, Math.max(Math.abs(i), Math.abs(j)) < 2)
        for (const part of large.get(id) ?? []) ids.set(part, false)
      }
    return ids
  }
  return { build, nearby, key }
}

// The two street-level cameras share one spatial index. Keep only the meshes near
// this camera on the GPU, with the old detail level in place until its replacement is ready.
export function streamTown(
  route: Corridor,
  material: MeshBasicMaterial,
  refresh: () => void,
  noCity: () => void,
) {
  const buildings = new Group()
  const blocks = new Map<number, { detail: boolean; mesh: Mesh }>()
  let town: ReturnType<typeof neighborhood> | undefined
  let queue: [number, boolean][] = []
  let previousTile: number | undefined
  let closed = false,
    requested = false,
    unavailable = false
  function remove(mesh: Mesh) {
    mesh.removeFromParent()
    mesh.geometry.dispose()
  }
  function update(x: number, z: number, deadline: number) {
    if (!requested) {
      requested = true
      void loadScenery()
        .then(() => {
          if (closed) return
          town = neighborhood(route, material)
          refresh()
        })
        .catch(() => {
          if (!closed) {
            unavailable = true
            noCity()
            refresh()
          }
        })
    }
    if (!town) return false
    const tile = town.key(x, z)
    if (tile !== previousTile) {
      const ids = town.nearby(x, z)
      for (const [id, block] of blocks) {
        if (ids.has(id)) continue
        remove(block.mesh)
        blocks.delete(id)
      }
      queue = [...ids]
        .filter(([id, detail]) => blocks.get(id)?.detail !== detail)
        .sort((a, b) => Number(a[1]) - Number(b[1]) || Number(a[0] === tile) - Number(b[0] === tile))
      previousTile = tile
    }
    while (queue.length && performance.now() < deadline) {
      const [id, detail] = queue.pop()!
      const old = blocks.get(id)
      const mesh = town.build(id, detail)
      if (old) remove(old.mesh)
      blocks.set(id, { mesh, detail })
      buildings.add(mesh)
      mesh.updateMatrixWorld(true)
    }
    return queue.length > 0
  }
  return {
    buildings,
    get ready() {
      // The queue is consumed from its detailed, nearest end first.
      return unavailable || (!!town && !queue.at(-1)?.[1])
    },
    update,
    dispose() {
      closed = true
      for (const { mesh } of blocks.values()) remove(mesh)
      blocks.clear()
    },
  }
}
