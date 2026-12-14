import { tr } from '../../shared/i18n'
import { bearing, clamp, turnAngle, type Track } from '../../shared/geo'
import { stepText } from '../../shared/journey'
import { meters } from '../../shared/time'
import type { Coord, Line, Step, Walk } from '../../shared/types'
import { walkCourse, walkReading, type WalkCourse } from '../../shared/walking'
import { location } from '../city/space'
import { entryAt, shoppingDoor } from '../city/access'

export type Leg = 'toStation' | 'fromStation'
export type OpenWalk = (leg: Leg, live: boolean) => void
export type Connection = { line: Line; departure: number }
export type WalkPlan = {
  leg: Leg | 'direct'
  walk: Walk
  live: boolean
  target: Coord
  stationId?: string
  to: string
  start: number
  connection?: Connection
  arriveBy?: number
}

export function streetCourse(walk: Walk, plan: WalkPlan) {
  const course = walkCourse(walk)
  const end = walk.path.at(-1)!
  const door = plan.stationId ? entryAt(plan.stationId, end) : shoppingDoor(plan.target, end)
  return { ...course, door }
}
export type StreetCourse = ReturnType<typeof streetCourse>

export function walkView(course: StreetCourse, offset: number) {
  const { path, door } = course
  const heading = walkHeading(path, offset)
  const point = path.at(offset)
  const t = door ? clamp(1 - (path.total - offset) / 8, 0, 1) : 0
  const look = t * t * (3 - 2 * t)
  const angle = door ? heading + turnAngle(heading, bearing(point, door)) * look : heading
  return { point, angle, look }
}

// Average the bearings of the next few metres on an unwrapped circle.
// By the time the walker reaches a corner the outgoing street should be
// in front of them, including on narrow portrait screens and at hairpins.
export function walkHeading(path: Track, offset: number) {
  const start = Math.max(0, offset - 0.3)
  const end = Math.min(path.total, offset + 4.1)
  let lo = 0,
    hi = path.lengths.length - 1
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1
    if (path.lengths[mid] <= start) lo = mid
    else hi = mid
  }
  let sum = 0,
    heading: number | undefined
  for (let i = lo; i + 1 < path.coords.length && path.lengths[i] < end; i++) {
    const length = Math.min(end, path.lengths[i + 1]) - Math.max(start, path.lengths[i])
    if (length <= 0) continue
    const direction = bearing(path.coords[i], path.coords[i + 1])
    heading = heading == null ? direction : heading + turnAngle(heading, direction)
    sum += heading * length
  }
  return end > start ? sum / (end - start) : 0
}

export type Motion = { from: number; to: number; start: number; ms: number }
export const stopped = (at = 0): Motion => ({ from: at, to: at, start: 0, ms: 0 })
export function sampleMotion(motion: Motion, time: number) {
  if (!motion.ms || time >= motion.start + motion.ms) return motion.to
  return motion.from + (motion.to - motion.from) * Math.max(0, (time - motion.start) / motion.ms)
}
export function playWalk(course: WalkCourse, offset: number, rate: number, now: number): Motion {
  const to = course.path.total
  const from = offset >= to ? 0 : offset
  const ms = (((to - from) / Math.max(1, to)) * course.walk.duration * 1000) / rate
  return { from, to, start: now, ms }
}

// A noisy fix just behind the last corner must not re-announce that turn.
// A sustained retreat beyond the error margin still moves the camera back.
export function stableOffset(
  previous: number | undefined,
  measured: number | undefined,
  accuracy: number,
) {
  if (previous == null || measured == null) return measured
  const delta = measured - previous
  if (delta < 0 && -delta < clamp(accuracy, 3, 10)) return previous
  return delta > 0 && delta < 0.65 ? previous : measured
}

// Only interpolate between two measured positions. Never extrapolate when
// the GPS goes silent, and never fly across the city after a recalculation.
export function followFix(previous: Motion, offset: number | undefined, now: number, reduced: boolean) {
  const from = sampleMotion(previous, now)
  if (offset == null) return stopped(from)
  const delta = Math.abs(offset - from)
  if (reduced || delta >= 15 || delta < 0.15) return stopped(offset)
  return { from, to: offset, start: now, ms: Math.min(850, 300 + delta * 170) }
}

export function walkCue(course: WalkCourse, offset: number, destination: string) {
  const reading = walkReading(course, offset)
  const step = reading.next
  const done = reading.remaining < 0.1
  const end = !step || step.type === 'arrive'
  const disconnected = (course.walk.endGap ?? 0) > 30
  const manoeuvre = end
    ? disconnected
      ? tr('Fin du chemin')
      : tr('Arrivée')
    : stepText({ ...step, name: '' })
  const street = end ? destination : step.name
  const direction = end
    ? disconnected
      ? tr('Fin du chemin cartographié')
      : tr('Arrivée à proximité de') + ' ' + destination
    : stepText(step)
  const spoken = done
    ? disconnected
      ? tr('Fin du chemin cartographié. Vérifie l’accès sur place.')
      : tr('Tu es à proximité de') + ' ' + destination + '.'
    : reading.untilTurn < 8
      ? direction
      : tr(
          'Dans {0}, {1}',
          reading.untilTurn < 1000
            ? Math.round(reading.untilTurn) + (' ' + tr('mètres'))
            : meters(reading.untilTurn).replace(' km', ' ' + tr('kilomètres')),
          direction,
        )
  return {
    ...reading,
    end,
    done,
    manoeuvre,
    street,
    direction,
    spoken,
    current: course.walk.steps[reading.index]?.name,
  }
}

export type WalkCue = ReturnType<typeof walkCue>

// Mapped road and footpath segments are shared by the inset and the street
// view, including areas beyond the detailed building coverage.
export function streets(walk: Walk) {
  const pairs = (values: number[] = []) => {
    const lines: [number, number, number, number][] = []
    for (let i = 0; i + 3 < values.length; i += 4) {
      const [x, z] = location([values[i] / 1e6, values[i + 1] / 1e6])
      const [u, v] = location([values[i + 2] / 1e6, values[i + 3] / 1e6])
      if (x !== u || z !== v) lines.push([x, z, u, v])
    }
    return lines
  }
  return { roads: pairs(walk.streets?.roads), paths: pairs(walk.streets?.paths) }
}

export function stepHeading(step?: Step) {
  if (!step || step.type === 'arrive') return 'end'
  if (step.type.includes('roundabout')) return 'roundabout'
  if (step.modifier === 'uturn') return 'uturn'
  if (step.type === 'new name') return 'straight'
  return step.modifier ?? 'straight'
}

export function nextStep(course: WalkCourse, offset: number, backward = false) {
  const target = backward
    ? (course.offsets.findLast((s) => s < offset - 1.5) ?? 0)
    : (course.offsets.find((s) => s > offset + 0.15) ?? course.path.total)
  return clamp(target, 0, course.path.total)
}
