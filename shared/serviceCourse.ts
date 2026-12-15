import { legAt } from './trackLeg'
import { bearing, clamp, distance, turnAngle, mix } from './geo'
import {
  courseOf,
  served,
  trainWindow,
  vehicleAt,
  locateObservation,
  presentationOffset,
  type TripResult,
} from './transit'
import { passageAt } from './passage'
import type { Coord } from './types'
import { tripSection, type SegmentChoice } from './segment'
import { fleetFor, stock } from './fleet'

// Geometry is shared for the lifetime of a trip, even when the network
// replaces the timetable predictions. Keep the raw fix separate from the camera.
export function serviceCourse(trip: TripResult, selection: SegmentChoice = {}) {
  const path = courseOf(trip.path)
  const { first, last, departure: start, arrival: end, playable } = tripSection(trip, selection)
  if (!playable || !path.total || trip.offsets.length !== trip.calls.length) return
  const stops = trip.offsets.map((index) => path.lengths[index])
  if (stops.some((s, i) => !Number.isFinite(s) || (i > 0 && s < stops[i - 1]))) return
  const gaps = trip.schematic
    ? trip.gaps?.map(([a, b]) => [path.lengths[a], path.lengths[b]])
    : undefined
  function aligned(s: number) {
    return (
      !trip.schematic ||
      (!!gaps?.length && !gaps.some(([a, b]) => (a === 0 || s > a) && (b === path.total || s < b)))
    )
  }
  const family = fleetFor(trip.line)
  const vehicle = stock[family]
  const radius = vehicle.kind === 'train' ? 20 : vehicle.kind === 'bus' ? 6 : 10
  const height = vehicle.kind === 'train' ? 3.15 : vehicle.kind === 'bus' ? 1.96 : 2.4
  const direction = (s: number) => legAt(path, s, s >= stops[first] && s <= stops[first] + 0.2)
  function position(s: number): Coord {
    return direction(s).at(s)
  }
  // A published line can contain a right angle between two 3 m
  // segments. Apply one common curve to the ground and the driver's eye,
  // while keeping the original metre offsets for station times.
  function centerline(s: number, { at: position } = direction(s)) {
    const inner = mix(position(s - radius * 0.42), position(s + radius * 0.42), 0.5)
    const outer = mix(position(s - radius * 0.88), position(s + radius * 0.88), 0.5)
    return mix(position(s), mix(inner, outer, 0.28), 0.72)
  }
  function heading(s: number, part = direction(s)) {
    return bearing(centerline(s - radius * 0.55, part), centerline(s + radius * 0.55, part))
  }
  function lookAhead(s: number) {
    const part = direction(s)
    const head = heading(s, part)
    const toward = bearing(centerline(s, part), centerline(s + radius * 2.15, part))
    return head + clamp(turnAngle(head, toward) * 0.69, -31, 31)
  }
  return {
    path,
    stops,
    aligned,
    position,
    direction,
    centerline,
    lookAhead,
    heading,
    height,
    family,
    vehicle,
    start,
    end,
    first,
    last,
  }
}
export type ServiceCourse = NonNullable<ReturnType<typeof serviceCourse>>
export function cabFix(course: ServiceCourse, trip: TripResult, at: number) {
  const window = trainWindow(trip, at)
  if (!window) return
  return locateObservation(trip, at, window, course.path, course.stops)
}

export type CabFix = ReturnType<typeof cabFix>
export function cabPosition(course: ServiceCourse, trip: TripResult, at: number, fix?: CabFix) {
  const window = trainWindow(trip, at)
  if (!window) return
  const { prior, index, t } = window
  const a = course.stops[prior],
    b = course.stops[index]
  const latest = vehicleAt(trip, at, window)
  const observed = fix && latest?.time === fix.time ? fix : undefined
  if (latest && !observed && !locateObservation(trip, at, window, course.path, course.stops)) return
  const offset = observed ? presentationOffset(observed, at) : a + (b - a) * t
  const next = observed?.index ?? index
  const atStop = observed
    ? observed.atStop || (!!observed.coast && Math.abs(offset - course.stops[next]) < 0.1)
    : t === 1
  return {
    offset,
    index: next,
    atStop,
    remaining: Math.max(0, course.stops[next] - offset),
    source: observed?.source,
    projected: !!observed?.coast && offset > observed.offset,
    moving: !!observed?.coast && presentationOffset(observed, at + 0.2) > offset,
    waiting: window.waiting,
    done: window.done && !observed,
  }
}
export type CabPosition = NonNullable<ReturnType<typeof cabPosition>>
export function adjacentStop(trip: TripResult, at: number, direction: 1 | -1) {
  const matches = (stop: TripResult['calls'][number], i: number) =>
    served(stop) && direction * (passageAt(trip.calls, i, served) - at) > 0.05
  const i = direction === 1 ? trip.calls.findIndex(matches) : trip.calls.findLastIndex(matches)
  return i < 0 ? undefined : passageAt(trip.calls, i, served)
}
export function cabDistance(a: Coord, b: Coord) {
  const east = distance(a, [b[0], a[1]]) * Math.sign(b[0] - a[0])
  const south = distance(a, [a[0], b[1]]) * Math.sign(a[1] - b[1])
  return { east, south }
}

// Preserve a short visible halt even during fast previews of services
// whose feed publishes identical arrival and departure seconds.
export function replay(
  course: ServiceCourse,
  trip: TripResult,
  initial: number,
  speed: number,
  now: number,
) {
  let at = clamp(initial, course.start, course.end)
  const stops = trip.calls.flatMap((v, i) =>
    served(v) ? [{ at: passageAt(trip.calls, i, served), dwell: v.departure - v.arrival }] : [],
  )
  let previous = now
  let release = now
  return (timestamp: number) => {
    const delta = (clamp(timestamp - Math.max(release, previous), 0, 250) * speed) / 1000
    previous = timestamp
    if (!delta) return at
    const target = Math.min(course.end, at + delta)
    const next = stops.find((v) => v.at > at && v.at <= target)
    if (next) {
      release = timestamp + Math.max(0, 790 - (1000 * next.dwell) / speed)
      at = next.at
    } else at = target
    return at
  }
}
