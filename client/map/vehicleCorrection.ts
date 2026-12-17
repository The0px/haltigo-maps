import { clamp, distance } from '../../shared/geo'
import { correctionSeconds } from '../../shared/vehicleMotion'
import { legAt } from '../../shared/trackLeg'
import { displayedCoord, hasRun, tracedOffset, type MovingService } from '../../shared/transit'
import { locateService, type Placement } from './convoy'

export type Correction = {
  start: number
  from: number
  target: number
  duration: number
  speed: number
  catchUp: boolean
}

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
    next.time - old.time >= (next.source === 'network' ? 90 : 46)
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
  if (from < 0 || from > path.total || distance(path.at(from), pose.coord) > 3 || Math.abs(metres) < 0.2)
    return
  const rate = next.line.mode === 'train' ? 52 : next.line.mode === 'bus' ? 19 : 25
  let duration = correctionSeconds(metres, rate)
  // If the previous prediction was slightly ahead we can slow down
  // until the new report catches up, without reversing at a stop.
  const forward = metres < 0 && next.trace ? tracedOffset(next, now + 1) - target.offset : 0
  const wait = forward > 0 ? Math.min(14, Math.max(duration, (-1.7 * metres) / forward)) : duration
  const catchUp = forward > 0 && tracedOffset(next, now + wait) >= from
  if (catchUp) duration = wait
  return {
    start: now,
    from,
    target: target.offset,
    duration,
    speed: clamp(speed, 0, rate * 1.5),
    catchUp,
  }
}

// Ease the position error only. The new report continues to travel during
// the correction. At equal velocities the moving part stays exactly linear.
export function correctedOffset(shift: Correction, target: number, now: number) {
  const t = clamp((now - shift.start) / shift.duration, 0, 1)
  if (t === 1) return target
  const blend = t * t * (3 - 2 * t)
  const travel = (target - shift.target) * t * (2 - t)
  const inertia = shift.speed * shift.duration * t * (1 - t) ** 2
  const shown = shift.from + (shift.target - shift.from) * blend + travel + inertia
  if (shift.catchUp) return Math.max(shift.from, shown)
  return clamp(shown, Math.min(shift.from, target), Math.max(shift.from, target))
}

const key = (v: MovingService) => v.line.operator + '/' + v.day + '/' + v.ref

// One timeline for markers, follow camera and meshes, including while
// changing zoom or waiting for the optional 3D layer to load.
export class FleetMotion {
  private runs = new Map<string, MovingService>()
  private shifts = new Map<MovingService, Correction>()
  until = 0

  update(runs: MovingService[], now: number, animate: boolean) {
    const next = new Map<MovingService, Correction>()
    let until = 0
    if (animate)
      for (const run of runs) {
        const old = this.runs.get(key(run))
        if (!old || old.source !== run.source) continue
        let shift: Correction | undefined
        if (
          run.time === old.time &&
          run.coord[0] === old.coord[0] &&
          run.coord[1] === old.coord[1] &&
          run.trace?.origin === old.trace?.origin
        ) {
          shift = this.shifts.get(old)
        } else if (run.time > old.time) {
          const earlier = this.pose(old, now - 0.1)
          const from = this.pose(old, now)
          const speed = earlier && from ? (from.offset - earlier.offset) * 10 : 0
          shift = beginCorrection(old, run, from, locateService(run, now), speed, now)
        }
        if (shift && now < shift.start + shift.duration) {
          next.set(run, shift)
          until = Math.max(until, shift.start + shift.duration)
        }
      }
    this.shifts = next
    this.runs = new Map(runs.map((run) => [key(run), run]))
    this.until = until
  }

  correcting(run: MovingService, now: number) {
    const shift = this.shifts.get(run)
    return !!shift && now < shift.start + shift.duration
  }

  pose(run: MovingService, now: number) {
    const pose = locateService(run, now)
    const shift = this.shifts.get(run)
    if (shift && pose?.path && now < shift.start + shift.duration) {
      pose.offset = correctedOffset(shift, pose.offset, now)
      pose.coord = pose.path.at(pose.offset)
      pose.heading = legAt(pose.path, pose.offset).heading(pose.offset)
    }
    return pose
  }

  position(run: MovingService, now: number) {
    return this.pose(run, now)?.coord ?? displayedCoord(run, now)
  }
}
