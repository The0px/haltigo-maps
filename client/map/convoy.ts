import { bearing, clamp, distance, move, turnAngle, type Track } from '../../shared/geo'
import { displayedCoord, traceOf, tracedOffset, type MovingService } from '../../shared/transit'
import type { Coord } from '../../shared/types'
import { stock, type Fleet } from './fleet'
import type { Articulation } from './motion'

const radians = Math.PI / 180
export type PartPose = { x: number; y: number; heading: number }
export type UnitPose = { cars: PartPose[]; joints: (PartPose & { bend: number })[] }
export type Placement = { coord: Coord; path?: Track; offset: number; heading: number }

export function locateService(v: MovingService, time: number): Placement | undefined {
  const point = displayedCoord(v, time)
  if (!point) return
  const path = traceOf(v)
  if (!path?.total) {
    const later = v.samples?.find((c) => distance(point, c) > 1)
    if (!later) return
    return { coord: point, offset: 0, heading: bearing(point, later) }
  }
  const offset = tracedOffset(v, time)
  const onTrack = path.at(offset)
  const heading = path.bearingAt(offset, 5)
  // Keep unsnappable GPS observations where they were measured. The shape
  // only supplies a bearing, never a new location for passenger tracking.
  if (distance(point, onTrack) > (v.line.mode === 'bus' ? 17 : 32))
    return { coord: point, offset, heading }
  return { coord: onTrack, path, offset, heading }
}
function along(path: Track, p: number): Coord {
  if (p < 0) return move(path.at(0), path.bearingAt(0, 6), p)
  if (p > path.total) return move(path.at(path.total), path.bearingAt(path.total, 6), p - path.total)
  return path.at(p)
}
// Sample the wheelbase on the real track. Keep all adjacent pairs coupled
// even when map scale exaggerates a vehicle in a very tight bend.
export function solveConsist(name: Fleet, pose: Placement, scale: number): UnitPose {
  const { unit, count, kind } = stock[name]
  const path = pose.path
  const cars: PartPose[] = [],
    joints: UnitPose['joints'] = []
  const middle = (count - 1) / 2
  const arm = 0.5 * unit
  const limit = name === 'bn' ? 59 : kind === 'tram' ? 38 : kind === 'metro' ? 14 : 10
  for (let i = 0; i < count; i++) {
    const center = pose.offset + (i - middle) * unit * scale
    const span = unit * scale * (name === 'bn' ? 0.39 : 0.35)
    let heading = pose.heading
    if (path) {
      const a = along(path, center - span),
        b = along(path, center + span)
      if (distance(a, b) > 0.08) heading = bearing(a, b)
    }
    cars.push({ x: 0, y: 0, heading })
  }
  const mid = Math.floor(middle)
  function couple(index: number, sign: number) {
    const c = cars[index],
      next = cars[index + sign]
    const bend = clamp(turnAngle(c.heading, next.heading), -limit, limit)
    next.heading = c.heading + bend
    const x = c.x + Math.sin(c.heading * radians) * sign * arm,
      y = c.y + Math.cos(c.heading * radians) * sign * arm
    next.x = x + Math.sin(next.heading * radians) * sign * arm
    next.y = y + Math.cos(next.heading * radians) * sign * arm
    joints[Math.min(index, index + sign)] = { x, y, heading: c.heading + bend * 0.5, bend: bend * sign }
  }
  if (count % 2 === 0) {
    const left = cars[mid],
      right = cars[mid + 1]
    const bend = turnAngle(left.heading, right.heading)
    const shift = (bend - clamp(bend, -limit, limit)) / 2
    left.heading += shift
    right.heading -= shift
    left.x = -arm * Math.sin(left.heading * radians)
    left.y = -arm * Math.cos(left.heading * radians)
  }
  for (let i = mid; i < count - 1; i++) couple(i, 1)
  for (let i = mid; i > 0; i--) couple(i, -1)
  return { cars, joints }
}
export function bnPose(coord: Coord, parts: UnitPose): Articulation {
  const [rear, front] = parts.cars
  const { heading, bend } = parts.joints[0]
  return {
    coord,
    heading,
    bend,
    front: front.heading,
    rear: rear.heading,
    frontAxle: front.heading,
    rearAxle: rear.heading,
    centerAxle: heading,
  }
}
