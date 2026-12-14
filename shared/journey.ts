import { translator, language, type Phrase } from './i18n'
import type { Line, Station, Walk, WalkSummary } from './types'
import type { Timetable, Run, Visit } from './metro'
import { localTime, plusDay, today } from './time'

export type Access = WalkSummary & { station: Station }
export type Ride = { run: Run; from: Visit; to: Visit }
export type Journey = {
  id: string
  start: Access
  end: Access
  rides: Ride[]
  leave: number
  arrival: number
  board: number
  score: number
  arriveBy?: number
}
export type Request = { start: Access[]; end: Access[]; line?: Line; margin: number; arriveBy?: number }

const transferSeconds = 150

function arrivalWindow(arriveBy?: number) {
  const day = arriveBy == null ? undefined : today(arriveBy)
  const start = day ? localTime(day, '00:00') : -Infinity
  return { day, accepts: (arrival: number) => arrival >= start && arrival <= (arriveBy ?? Infinity) }
}

export function connections(
  tt: Timetable,
  at: number,
  { start, end, line, margin, arriveBy }: Request,
): Journey[] {
  if (!start.length || !end.length || (arriveBy != null && arriveBy < at)) return []
  // Arrival is measured at the destination, on the requested Brussels date.
  // A trip may have started on the previous service day or cross midnight on foot.
  const { day, accepts } = arrivalWindow(arriveBy)
  const services = day ? [...tt.day(plusDay(day, -1)), ...tt.day(day)] : tt.upcoming(at, 2)
  const leaveAt = (s: Access, from: Visit) => from.departure - s.duration - (s.duration ? margin : 0)
  const byPreference = (a: Journey, b: Journey) => {
    if (arriveBy != null && a.leave !== b.leave) return b.leave - a.leave
    return a.score - b.score || b.leave - a.leave
  }
  const starts = new Map(start.map((p) => [p.station.id, p]))
  const ends = new Map(end.map((p) => [p.station.id, p]))
  const options = new Map<string, Journey>()
  const transferByStation = new Map<string, Map<string, { s: Access; ride: Ride }>>()
  const runs = services.filter(
    (r) =>
      !r.cancelled &&
      (!line || r.line === line) &&
      r.last >= at &&
      (arriveBy == null || r.first <= arriveBy),
  )
  function add(s: Access, e: Access, rides: Ride[]) {
    if (s.station.id === e.station.id) return
    const board = rides[0].from.departure
    const leave = leaveAt(s, rides[0].from)
    const arrival = rides.at(-1)!.to.arrival + e.duration
    if (leave < at || arrival < board || rides.some((r) => r.to.arrival < r.from.departure)) return
    if (!accepts(arrival)) return
    const id = rides.map((r) => r.run.key).join('|')
    const score = arrival + (s.duration + e.duration) * 0.55 + (rides.length - 1) * 300
    const old = options.get(id)
    const option = { id, start: s, end: e, rides, leave, arrival, board, score, arriveBy }
    if (!old || byPreference(option, old) < 0) options.set(id, option)
  }
  for (const run of runs) {
    const firsts: { s: Access; from: Visit }[] = []
    for (const stop of run.visits) {
      if (stop.skipped) continue
      const station = stop.station
      const endAt = ends.get(station.id)
      if (stop.alight)
        for (const { s, from } of firsts) {
          const ride = { run, from, to: stop }
          if (endAt) add(s, endAt, [ride])
          if (!line && station.lines.length > 1) {
            let atStation = transferByStation.get(station.id)
            if (!atStation) {
              atStation = new Map()
              transferByStation.set(station.id, atStation)
            }
            const last = atStation.get(run.key)
            // Several boarding stops on this same vehicle can reach the transfer.
            const better =
              !last ||
              (arriveBy == null
                ? last.s.duration > s.duration
                : leaveAt(s, from) > leaveAt(last.s, last.ride.from))
            if (better) atStation.set(run.key, { s, ride })
          }
        }
      const s = starts.get(station.id)
      if (s && stop.board && leaveAt(s, stop) >= at && (arriveBy == null || stop.departure <= arriveBy))
        firsts.push({ s, from: stop })
    }
  }
  if (!line) {
    for (const run of runs) {
      const destinations = run.visits.filter((v) => v.alight && ends.has(v.station.id))
      if (!destinations.length) continue
      for (const from of run.visits) {
        const possible = transferByStation.get(from.station.id)
        if (!from.board || !possible) continue
        for (const { s, ride } of possible.values()) {
          if (ride.run.line === run.line) continue
          const change = from.departure - ride.to.arrival
          if (change < transferSeconds || change > 3600) continue
          for (const to of destinations) {
            if (
              to.index <= from.index ||
              ride.run.visits.some(
                (v) =>
                  v.index >= ride.from.index &&
                  v.index <= ride.to.index &&
                  v.station.id === to.station.id,
              )
            )
              continue
            add(s, ends.get(to.station.id)!, [ride, { run, from, to }])
          }
        }
      }
    }
  }
  const sorted = [...options.values()].sort(byPreference)
  const direct = sorted.filter((j) => j.rides.length === 1)
  const seen = new Set<string>()
  return sorted
    .filter((j) => {
      const key = j.rides[0].run.key
      if (seen.has(key)) return false
      if (
        j.rides.length > 1 &&
        direct.some(
          (d) =>
            d.leave >= j.leave &&
            d.arrival <= j.arrival &&
            d.start.duration + d.end.duration <= j.start.duration + j.end.duration,
        )
      )
        return false
      seen.add(key)
      return true
    })
    .slice(0, 6)
}
export type ArrivalTarget = { by: number; walkSeconds: number }
export type Continuation = { next?: Ride; walk?: Walk; destination?: string; target?: ArrivalTarget }
export function remainingJourney(
  ride: Ride,
  journey?: Journey,
  walk?: Walk,
  destination?: string,
): Continuation | undefined {
  if (!journey) return
  const i = journey.rides.findIndex(
    (leg) => leg.run.key === ride.run.key && leg.to.index === ride.to.index,
  )
  if (i === -1) return
  const target =
    journey.arriveBy == null
      ? undefined
      : {
          by: journey.arriveBy,
          walkSeconds: journey.end.duration,
        }
  return { next: journey.rides[i + 1], walk, destination, target }
}

export function destinationArrival(target: ArrivalTarget, stationTime: number, transfer?: Ride) {
  if (
    transfer &&
    (transfer.run.cancelled ||
      !transfer.from.board ||
      !transfer.to.alight ||
      transfer.from.departure - stationTime < transferSeconds)
  )
    return
  return (transfer?.to.arrival ?? stationTime) + target.walkSeconds
}

export function refreshRide(tt: Timetable, ride?: Ride) {
  if (!ride) return
  const run = tt.day(ride.run.date).find((r) => r.key === ride.run.key)
  if (!run) return ride
  const from = run.visits[ride.from.index],
    to = run.visits[ride.to.index]
  if (from?.station.id !== ride.from.station.id || to?.station.id !== ride.to.station.id) return ride
  return { run, from, to }
}

export function requiresPreview(ride: Ride, now: number, preview: boolean) {
  return preview || now < ride.from.departure - 600 || now > ride.to.arrival + 120
}

export function recentRides(
  tt: Timetable,
  at: number,
  start: Access[],
  end: Access[],
  line?: Line,
  arriveBy?: number,
) {
  const boarding = new Set(start.filter((a) => a.distance <= 300).map((a) => a.station.id))
  if (!boarding.size) return []
  const { accepts } = arrivalWindow(arriveBy)
  const destinations = new Map(end.map((a) => [a.station.id, a]))
  const options: Ride[] = []
  for (const run of tt.around(at)) {
    if (run.cancelled || (line && line !== run.line) || run.last < at || run.first >= at) continue
    const from = run.visits.find(
      (v) => boarding.has(v.station.id) && v.board && v.departure < at && v.departure >= at - 8 * 60,
    )
    if (!from) continue
    const to = run.visits.find((v) => {
      const stop = destinations.get(v.station.id)
      return (
        stop && v.index > from.index && v.alight && v.arrival >= at && accepts(v.arrival + stop.duration)
      )
    })
    if (to) options.push({ run, from, to })
  }
  return options.sort((a, b) => b.from.departure - a.from.departure)
}

export function linePath(tt: Pick<Timetable, 'tracks'>, ride: Ride) {
  const { path, offsets } = tt.tracks[ride.run.trip.pattern]
  return { coords: path.slice(offsets[ride.from.index], offsets[ride.to.index]), line: ride.run.line }
}

export function stepText(
  step: { name: string; type: string; modifier?: string },
  selected = language(),
) {
  const tr = translator(selected)
  const modifiers: Record<string, Phrase> = {
    'slight left': 'légèrement à gauche',
    'slight right': 'légèrement à droite',
    left: 'à gauche',
    right: 'à droite',
    'sharp left': 'franchement à gauche',
    'sharp right': 'franchement à droite',
    straight: 'tout droit',
  }
  const next = step.modifier && modifiers[step.modifier]
  const name = ['les escaliers', 'de trap', 'die Treppe'].includes(step.name)
    ? tr('les escaliers')
    : step.name
  const road = name ? ' ' + tr('sur {0}', name) : ''
  if (step.type === 'arrive') return tr('Tu es arrivé')
  if (step.type === 'depart') return name ? tr('Emprunte') + ' ' + name : tr('Commence à marcher')
  if (step.modifier === 'uturn') return tr('Fais demi-tour') + road
  if (step.type.includes('roundabout')) return tr('Au rond-point, continue') + road
  if (step.type === 'new name' || !next || next === 'tout droit')
    return tr('Continue') + (road || ' ' + tr('tout droit'))
  return tr('Tourne {0}', tr(next)) + road
}
