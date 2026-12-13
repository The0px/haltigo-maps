import type { Ride } from '../shared/journey'
import { clamp } from '../shared/geo'
import { passage, type Timetable, type Train, type Visit } from '../shared/metro'
import type { Observation } from '../shared/types'
import { rideProgress, type Fix, type Progress } from '../shared/tracking'
import { railOffset, scheduleOffset, type Rail } from './map/railNetwork'
import type { MotionReading } from './rideSensors'

export type StationFix = { index: number; time: number }
type Estimate = {
  started: number
  time: number
  measured: number
  anchor: number
  offset: number
  speed: number
  assisted: boolean
  platform?: number
  manual?: boolean
}
export type TrackingState = {
  raw: Progress
  progress: Progress
  estimate?: Estimate
}
type Input = {
  tt: Timetable
  ride: Ride
  rail: Rail
  at: number
  fix?: Fix
  vehicle?: Observation
  motion?: MotionReading
  station?: StationFix
}

function measuredProgress(input: Input, previous: Progress | undefined, assist: boolean) {
  const { tt, ride, at, fix, vehicle } = input
  const raw = rideProgress(tt, ride, at, fix, vehicle, previous)
  if (assist && fix && vehicle && (raw.source === 'gps' || raw.source === 'outside')) {
    const weak = fix.accuracy > 40 && vehicle.time >= fix.time - 3
    if (weak || (raw.source === 'gps' && vehicle.time > fix.time + 6)) {
      const tram = rideProgress(tt, ride, at, undefined, vehicle, previous)
      if (tram.source === 'tec' && at - tram.measured <= 16) return tram
    }
  }
  return raw
}

function anchorAt(input: Input, raw: Progress, motion: MotionReading, prior?: Estimate): Estimate {
  const { rail, vehicle, fix, at } = input
  const ref = railOffset(rail, raw.offset)
  const low = rail.offsets[input.ride.from.index]
  const high = rail.offsets[input.ride.to.index]
  // Match a real measurement to the surveyed track near its GTFS position.
  // Limit the search at junctions where other tracks follow a similar path.
  const projected = rail.path.project(raw.coord, Math.max(low, ref - 140), Math.min(high, ref + 140))
  const point = projected.distance < 45 ? projected.offset : ref
  const speed = raw.source === 'gps' ? fix?.speed : vehicle?.speed
  const dt = prior ? raw.measured - prior.measured : 0
  const measured = prior && dt >= 2 && dt <= 25 ? (point - prior.anchor) / dt : undefined
  const velocity =
    speed != null && speed >= 0 && speed <= 26
      ? speed
      : measured != null && measured >= 0 && measured <= 26
        ? measured
        : undefined
  const platform = raw.current && (velocity ?? 0) < 1 ? raw.current.index : undefined
  const offset = platform == null ? point : rail.offsets[platform]
  return {
    started: motion.started,
    measured: raw.measured,
    anchor: point,
    time: Math.min(at, Math.max(raw.measured, motion.since, at - 16)),
    offset,
    speed: velocity ?? 0,
    platform,
    assisted: false,
  }
}

function nextAfter(stops: Visit[], offsets: number[], position: number) {
  return stops.find((v) => offsets[v.index] > position + 0.01)
}

// Calibrate from the last fix, then return gradually to the expected speed
// for this stretch. Phone vibrations gate travel, they do not measure speed.
function advance(
  state: Estimate,
  motion: MotionReading,
  at: number,
  ride: Ride,
  rail: Rail,
  stops: Visit[],
) {
  const now = { ...state, time: at }
  const { offsets } = rail
  const next = nextAfter(stops, offsets, state.offset)
  if (!next || state.time >= at || motion.phase === 'uncertain') return now
  const end = offsets[next.index]
  const last = stops[stops.indexOf(next) - 1] ?? ride.from
  const length = end - offsets[last.index]
  if (motion.phase === 'quiet') {
    now.speed = 0
    // A quiet handset between stations can equally mean smooth travel. Only
    // snap to a nearby platform after measured movement and a sustained lull.
    const approach = Math.min(120, length * 0.14, 45 + state.speed * 4)
    if (state.assisted && state.platform == null && end - state.offset <= approach) {
      now.offset = end
      now.platform = next.index
    }
    return now
  }
  const elapsed = at - Math.max(state.time, motion.since)
  if (elapsed <= 0) return now
  const duration = passage(next, ride.run) - Math.max(last.departure, passage(last, ride.run))
  const cruise = clamp(length / Math.max(20, duration - 14), 4, 20)
  now.assisted = true
  now.platform = undefined
  // Leave a margin before the platform until a pause or a real fix.
  const limit = end - Math.min(15, length * 0.05)
  for (let t = 0; t < elapsed && now.offset < limit; t++) {
    const step = Math.min(1, elapsed - t)
    const braking = Math.sqrt(2 * 1.1 * (end - now.offset))
    const speed = Math.min(braking, now.speed + clamp((cruise - now.speed) * 0.15, -1.2, 1.05) * step)
    now.offset = Math.min(limit, now.offset + (step * (now.speed + speed)) / 2)
    now.speed = speed
  }
  return now
}

function projectedProgress(s: Estimate, ride: Ride, rail: Rail, stops: Visit[]): Progress {
  const next = nextAfter(stops, rail.offsets, s.offset)
  const last = next ? (stops[stops.indexOf(next) - 1] ?? ride.from) : ride.to
  const current = s.platform === last.index ? last : undefined
  const completed = current?.index === ride.to.index
  const remaining = next ? stops.length - stops.indexOf(next) : 0
  const toNext = next ? Math.max(0, rail.offsets[next.index] - s.offset) : 0
  const fraction = next
    ? clamp(1 - toNext / Math.max(1, rail.offsets[next.index] - rail.offsets[last.index]), 0, 1)
    : 0
  const scheduled = passage(last, ride.run)
  const expected = next ? scheduled + fraction * (passage(next, ride.run) - scheduled) : scheduled
  const awaitingDeparture = current?.index === ride.from.index && s.time < ride.from.departure
  return {
    source: 'hybrid',
    observed: false,
    measured: s.measured,
    offset: scheduleOffset(rail, s.offset),
    coord: rail.path.at(s.offset),
    current,
    last,
    next,
    remaining,
    toNext,
    completed,
    arrival: awaitingDeparture
      ? ride.to.arrival
      : Math.max(s.time, ride.to.arrival + clamp(s.time - expected, -900, 1800)),
  }
}

export function hybridStep(input: Input, previous?: TrackingState): TrackingState {
  const { at, ride, rail, motion, station } = input
  const active = motion && at - motion.time <= 2.5 && motion.time - at <= 2
  let raw = measuredProgress(input, previous?.raw, !!active)
  if (!active || ride.run.cancelled || ride.from.skipped || ride.to.skipped)
    return { raw, progress: raw }
  const stops = ride.run.visits.slice(ride.from.index, ride.to.index + 1).filter((v) => !v.skipped)
  let state = previous?.estimate
  if (
    state &&
    (state.started !== motion.started ||
      at < state.time ||
      at - state.time > 3 ||
      at - state.measured > 180 ||
      (state.platform != null && !stops.some((v) => v.index === state!.platform)))
  )
    state = undefined
  // Keep the last reliable anchor through a long GPS outage. A delayed packet
  // or a single implausible leap to the destination cannot confirm arrival.
  if (state && raw.observed) {
    const elapsed = raw.measured - state.measured
    const traveled = Math.abs(railOffset(rail, raw.offset) - state.anchor)
    if (elapsed < 0 || traveled > 120 + 28 * elapsed)
      raw = rideProgress(input.tt, ride, at, undefined, undefined, previous?.raw)
  }
  const fallback = { raw, progress: raw }
  const manual =
    station && station.time <= at && at - station.time < 2 && station.index !== ride.to.index
      ? stops.find((v) => v.index === station.index)
      : undefined
  if (manual && station && (!state || station.time > state.measured)) {
    const offset = rail.offsets[manual.index]
    state = {
      time: at,
      started: motion.started,
      measured: station.time,
      anchor: offset,
      offset,
      speed: 0,
      assisted: false,
      manual: true,
      platform: manual.index,
    }
  } else if (
    raw.observed &&
    at - raw.measured <= (raw.source === 'tec' ? 35 : 18) &&
    (!state || raw.measured > state.measured)
  ) {
    state = anchorAt(input, raw, motion, state)
  }
  if (
    !state ||
    (['outside', 'conflict', 'waiting'].includes(raw.source) &&
      raw.measured >= state.measured &&
      (!state.manual ||
        (raw.source === 'outside' && (raw.accuracy ?? Infinity) <= 40 && raw.measured > state.measured)))
  )
    return fallback
  const estimate = advance(state, motion, at, ride, rail, stops)
  const recent =
    raw.observed &&
    raw.measured >= state.measured &&
    at - raw.measured <= (raw.source === 'gps' ? 4 : 16)
  if (!state.manual && (recent || !estimate.assisted)) return { ...fallback, estimate }
  return { raw, progress: projectedProgress(estimate, ride, rail, stops), estimate }
}

// Give the map the same estimate as the panel and cab without inventing a TEC observation.
export function estimatedTrain(ride: Ride, p: Progress, rail: Rail): Train {
  const { run } = ride
  return {
    run,
    key: run.key,
    line: run.line,
    position: p.coord,
    offset: p.offset,
    current: p.current,
    next: p.next,
    bearing: rail.path.bearingAt(railOffset(rail, p.offset)),
  }
}
