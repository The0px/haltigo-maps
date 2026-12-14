import { api } from '../data'
import { offlineFiles } from '../offlineFiles'
import { origin, scale } from './space'

export type Kind =
  | 'building'
  | 'factory'
  | 'street'
  | 'avenue'
  | 'river'
  | 'green'
  | 'water'
  | 'yard'
  | 'plaza'
  | 'parking'
  | 'hedge'
  | 'wall'
  | 'fence'
  | 'overpass'
  | 'rail'
  | 'path'
// Decimetres keep the wire format short. The heading follows the slope
// across the ridge, measured clockwise from local east.
export type Profile =
  [flat: number] | [eave: number, rise: number, angle: number, bays?: number, hipPercent?: number]
export type Frontage = [edge: number, use: 'plain' | 'house' | 'hall' | 'shop' | 'office' | 'apartments']
export type Feature = [
  kind: Kind,
  height: number,
  coords: number[],
  profile?: Profile | null,
  frontage?: Frontage,
]
export type Crossing = [x: number, z: number, bearing: number, width: number]
export type Planting = [x: number, z: number]
export type Parked = [x: number, z: number, bearing: number]
export type Scenery = {
  origin: number[]
  scale: number[]
  features: Feature[]
  kerbs?: [feature: number, segment: number, leftDm: number, rightDm: number][]
  trees: Planting[]
  crossings: Crossing[]
  lights: Crossing[]
  parking: Parked[]
}

let pending: Promise<Scenery> | undefined
export function checkProjection(data: Scenery) {
  if (!origin.every((v, i) => data.origin[i] === v && data.scale[i] === scale[i]))
    throw Error('Projection incompatible')
}

// One immutable plan, including when switching between the two WebGL views.
export function cityPlan() {
  pending ??= api<Scenery>(offlineFiles.streets)
    .then((data) => {
      checkProjection(data)
      return data
    })
    .catch((error) => {
      pending = undefined
      throw error
    })
  return pending
}
export function bounds(path: number[]) {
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
export function seedAt(x: number, z: number) {
  return Math.round(Math.abs(x * 137 + z * 31))
}
export function inCentre(path: number[]) {
  return path[0] > -630 && path[0] < 655 && path[1] > -605 && path[1] < 727
}
export function dimensions([kind, height, path, profile]: Feature, seed: number, detail = true) {
  const factory = kind === 'factory'
  const top =
    height ||
    (profile
      ? (profile[0] + (profile[1] ?? 0)) / 10
      : factory
        ? 7 + (seed % 6)
        : inCentre(path)
          ? 10 + (seed % 8)
          : 6 + (seed % 5))
  let rise = 0,
    angle = 0
  if (detail && profile?.[1]) {
    rise = Math.min(profile[1] / 10, top - 2)
    angle = profile[2]!
  } else if (detail && !profile && !factory && path.length === 8 && top > 5 && top < 18 && seed % 5) {
    rise = Math.min(top * 0.23, 2.2)
    const side = (i: number) => Math.hypot(path[i + 2] - path[i], path[i + 3] - path[i + 1])
    const i = side(0) < side(2) ? 0 : 2
    angle = (Math.atan2(path[i + 3] - path[i + 1], path[i + 2] - path[i]) * 180) / Math.PI
  }
  return { top, rise, h: top - rise, angle, bays: profile?.[3] ?? 1, hip: (profile?.[4] ?? 0) / 100 }
}
