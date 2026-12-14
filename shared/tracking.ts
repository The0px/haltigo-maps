import { tr } from './i18n'
import type { Coord, Observation } from './types'
import { passage, trainFix, type Timetable, type Visit } from './metro'
import type { Ride } from './journey'
import { clamp, distance } from './geo'

export type Fix = { coord: Coord; time: number; accuracy: number; speed?: number }
type Source =
  'gps' | 'tec' | 'hybrid' | 'timetable' | 'preview' | 'lost' | 'outside' | 'waiting' | 'conflict'
export interface Progress {
  source: Source
  measured: number
  coord: Coord
  accuracy?: number
  offset: number
  current?: Visit
  last: Visit
  next?: Visit
  remaining: number
  toNext: number
  completed: boolean
  observed: boolean
  arrival: number
}

export function rideProgress(
  tt: Timetable,
  ride: Ride,
  at: number,
  fix?: Fix,
  vehicle?: Observation,
  previous?: Progress,
  preview = false,
): Progress {
  const { run, from, to } = ride
  const { path, offsets } = tt.tracks[run.trip.pattern]
  const low = offsets[from.index],
    high = offsets[to.index]
  const stops = run.visits.slice(from.index, to.index + 1).filter((s) => !s.skipped)
  const gps =
    !preview &&
    fix &&
    at - fix.time <= 18 &&
    at - fix.time >= -3 &&
    fix.accuracy > 0 &&
    fix.accuracy <= 70
      ? fix
      : undefined
  const tec =
    !preview &&
    vehicle &&
    at - vehicle.time <= 70 &&
    at - vehicle.time >= -5 &&
    vehicle.trip === run.trip.id &&
    vehicle.line === run.line &&
    (!vehicle.date || vehicle.date === run.date)
      ? vehicle
      : undefined
  const schedule = tt.estimate(run, at)
  let source: Source = preview ? 'preview' : 'timetable'
  let measured = at
  let offset = clamp(schedule.offset, low, high)
  let coord = path.at(offset)
  const accuracy = gps?.accuracy
  const platformDistance = (v: Visit) => distance(tt.data.platforms[v.platform].coord, coord)
  if (gps || tec) {
    const obs = (gps ?? tec)!
    coord = obs.coord
    measured = obs.time
    if (gps) {
      const projected = path.project(coord, low, high)
      offset = projected.offset
      source = projected.distance > Math.max(100, gps.accuracy * 2) ? 'outside' : 'gps'
    } else if (tec) {
      const report = trainFix(tt, run, tec)
      offset = clamp(report.offset, low, high)
      if (report.inconsistent || report.offset > high + 100) source = 'conflict'
      else if (report.offset < low - 75) source = 'waiting'
      else source = 'tec'
    }
    if ((source === 'gps' || source === 'tec') && previous?.observed) {
      const delta = measured - previous.measured
      // A delayed vehicle report must not drag a fresh personal fix backwards into the previous stop.
      const jump = Math.abs(offset - previous.offset) > Math.max(115, Math.max(0, delta) * 30 + 60)
      if ((delta < 30 && jump) || (delta < 0 && offset + 75 < previous.offset)) {
        if (at - previous.measured < 18) return previous
        source = 'lost'
      }
      if (previous.offset > offset && previous.offset - offset < 75) offset = previous.offset
    }
  } else if (
    !preview &&
    previous &&
    (previous.observed || previous.source === 'lost') &&
    at - previous.measured < 120
  ) {
    source = 'lost'
  }
  const observed = source === 'gps' || source === 'tec'
  const missing =
    source === 'outside' || source === 'lost' || source === 'conflict' || source === 'waiting'
  if (missing) {
    offset = previous?.offset ?? low
    if (source === 'lost' || source === 'conflict') {
      coord = previous?.coord ?? path.at(offset)
      if (previous) measured = previous.measured
    }
  }
  let current: Visit | undefined
  let last = from
  let near = Infinity
  for (const v of stops) {
    const along = offsets[v.index]
    if (offset >= along && v.index < to.index) last = v
    if (missing) continue
    const d = observed ? platformDistance(v) : Math.abs(along - offset)
    const stopped = source === 'tec' && tec?.status === 1 && tec.stop === v.platform
    // Only measured locations need a tolerance. A simulated tram has an exact platform position.
    if (!observed && d !== 0) continue
    const radius = stopped ? 80 : clamp(34 + (accuracy ?? 16) * 0.46, 36, 57)
    const threshold =
      previous?.current?.index === v.index && previous.source === source ? radius + 20 : radius
    if (d <= threshold && d < near) {
      current = v
      near = d
    }
  }
  if (current) last = current
  const rest = stops.filter((v) => v.index > last.index)
  const next = rest[0]
  const completed = !!current && current.index === to.index
  const toNext = next ? Math.max(0, offsets[next.index] - offset) : 0
  let arrival = to.arrival
  if (observed && next && at >= from.departure) {
    const length = offsets[next.index] - offsets[last.index]
    const fraction = current || length <= 0 ? 0 : clamp(1 - toNext / length, 0, 1)
    const expected = passage(last, run) + fraction * (passage(next, run) - passage(last, run))
    // Use the time at the measured location. Published updates are already included in the stop times.
    const skew = measured - expected
    if (Math.abs(skew) > 30) arrival = Math.max(at, to.arrival + clamp(skew, -900, 1800))
  }
  return {
    source,
    measured,
    coord,
    accuracy,
    offset,
    current,
    last,
    next,
    remaining: rest.length,
    toNext,
    completed,
    observed,
    arrival,
  }
}

export type Notice = { key: string; title: string; body: string }
const arrivalMessage = () => tr('Tu es à destination. Descends ici.')
function nextMessage(ride: Ride, next: Visit) {
  const warning = next.index === ride.to.index ? tr('Prépare-toi à descendre.') + ' ' : ''
  return warning + (tr('Prochain arrêt,') + ' ') + next.station.name + '.'
}

export function previewTime(ride: Ride, visit: Visit) {
  const time = passage(visit, ride.run)
  return visit.index === ride.to.index ? time : Math.max(time, visit.departure)
}

export function previewAnnouncement(ride: Ride, visit: Visit) {
  const { run, from, to } = ride
  if (
    run.cancelled ||
    from.skipped ||
    to.skipped ||
    visit.skipped ||
    visit.index < from.index ||
    visit.index > to.index
  )
    return
  const name = visit.station.name + '. '
  if (visit.index === to.index) return name + arrivalMessage()
  const next = run.visits.find((v) => v.index > visit.index && v.index <= to.index && !v.skipped)
  if (!next) return
  const intro = visit.index === from.index ? tr('Ligne') + ' ' + run.line + (tr('. Départ,') + ' ') : ''
  return intro + name + nextMessage(ride, next)
}

export function journeyNotice(
  ride: Ride,
  progress: Progress,
  mode: 'all' | 'arrival',
): Notice | undefined {
  const { current, observed, next, last } = progress
  if (!observed || ride.run.cancelled || ride.to.skipped || ride.from.skipped || current?.skipped) return
  const prefix = ride.run.line + ' · '
  const key = ride.run.key + '-'
  if (progress.completed)
    return {
      key: key + ride.to.index,
      title: prefix + ride.to.station.name,
      body: arrivalMessage(),
    }
  if (
    next?.index === ride.to.index &&
    current?.index !== ride.from.index &&
    (current || progress.toNext <= 700)
  ) {
    // Reuse the penultimate stop's key even if a sparse signal skipped the platform itself.
    return {
      key: key + last.index,
      title: prefix + (current?.station.name ?? tr('Arrivée proche')),
      body: nextMessage(ride, ride.to),
    }
  }
  if (current && current.index !== ride.from.index && next && mode === 'all') {
    return {
      key: key + current.index,
      title: prefix + current.station.name,
      body: nextMessage(ride, next),
    }
  }
}
