import { clamp, distance } from '../../shared/geo'
import { hasRun, type MovingService } from '../../shared/transit'
import type { Placement } from './convoy'

export type Correction = { start: number; from: number; duration: number; speed: number }

// Only blend observations of the same run on the same piece of roadway.
// Stations, notifications and times keep the original reports.
export function beginCorrection(
  old: MovingService,
  next: MovingService,
  pose: Placement | undefined,
  target: Placement | undefined,
  speed: number,
  now: number,
): Correction | undefined {
  if (
    !pose ||
    !target?.path ||
    !hasRun(old, next) ||
    old.source !== next.source ||
    next.time <= old.time ||
    next.time - old.time >= 46
  )
    return
  const path = target.path
  const prior = old.trace?.origin,
    origin = next.trace?.origin
  const from =
    prior != null && origin != null && pose.path
      ? prior + pose.offset - origin
      : path.project(pose.coord).offset
  const metres = target.offset - from
  if (
    from < 0 ||
    from > path.total ||
    distance(path.at(from), pose.coord) > 3 ||
    Math.abs(metres) < 0.6 ||
    metres < -45 ||
    metres > 310
  )
    return
  const rate = next.line.mode === 'train' ? 52 : next.line.mode === 'bus' ? 19 : 25
  const duration = clamp(0.35 + Math.abs(metres) / rate, 0.6, 5.2)
  return { start: now, from, duration, speed: clamp(speed, 0, Math.max(0, metres / duration) * 2) }
}

// Cubic with the old velocity at the join and the new vehicle's velocity
// at the end. At a stop, both ends have zero slope.
export function correctedOffset(shift: Correction, target: number, now: number) {
  const t = clamp((now - shift.start) / shift.duration, 0, 1)
  if (t === 1) return target
  return (
    shift.from +
    (target - shift.from) * t * t * (3 - 2 * t) +
    shift.speed * shift.duration * t * (1 - t) * (1 - t)
  )
}
