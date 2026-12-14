import type {
  Alert,
  Coord,
  Feed,
  Line,
  Live,
  Network,
  Observation,
  Pattern,
  Station,
  StopUpdate,
  Trip,
  Update,
} from './types'
import { clamp, distance, projectVehicle, track } from './geo'
import { isoDay, plusDay, startOfService, today } from './time'

export const colors: Record<string, string> = {
  M1: '#e63c43',
  M2: '#00a769',
  M3: '#ff9d12',
  M4: '#1477ed',
  M5: '#924ee8',
}
export const color = (line: Line) => colors[line] ?? '#a64774'
export function stationLabel(stop: Station) {
  return stop.name === 'Monument' ? stop.city + ' ' + stop.name : stop.name
}
export function headsign(pattern: Pattern) {
  return pattern.destination
    .replace(/^CHARLEROI /, '')
    .replace(/^[\p{Lu}'-]+/u, (s) => (s.length > 1 ? s[0] + s.slice(1).toLowerCase() : s))
}
export function fresh<T>(feed: Feed<T> | undefined, now: number, ttl: number) {
  return !!feed?.timestamp && now - feed.timestamp <= ttl && feed.timestamp - now < 90
}
export function covers(alert: Alert, from: number, to: number) {
  return (
    !alert.periods.length ||
    alert.periods.some((p) => (!p.start || p.start <= to) && (!p.end || p.end >= from))
  )
}

export type Visit = {
  station: Station
  platform: string
  index: number
  scheduled: number
  arrival: number
  departure: number
  updated: boolean
  skipped: boolean
  board: boolean
  alight: boolean
}
export type Run = {
  trip: Trip
  key: string
  line: Line
  date: string
  pattern: Pattern
  cancelled: boolean
  visits: Visit[]
  first: number
  last: number
}
export type Departure = { run: Run; visit: Visit }
export type Train = {
  key: string
  run?: Run
  line: Line
  position: Coord
  bearing: number
  next?: Visit
  current?: Visit
  observation?: Observation
  offset?: number
  inconsistent?: boolean
}
export function makeTrack(n: Network, p: Pattern) {
  const stops = p.stops.map((id) => n.platforms[id].coord)
  const raw = n.shapes[p.shape] ?? []
  const points = raw.length > 1 ? raw : stops
  const path = track(points)
  let min = 0
  const offsets = stops.map((point) => {
    const nearest = path.project(point, min)
    min = nearest.offset
    return min
  })
  return { path, offsets }
}
function normalizeVisits(trip: Trip, pattern: Pattern, n: Network, start: number, update?: Update) {
  let delay = update?.delay
  const bySequence = new Map(update?.stops.map((s) => [s.seq, s]))
  const byStop = new Map(update?.stops.map((s) => [s.stop, s]))
  return pattern.stops.map((platform, index): Visit => {
    const scheduled = start + trip.departures[index]
    const arrival = start + (trip.arrivals ?? trip.departures)[index]
    let s: StopUpdate | undefined = bySequence.get(pattern.sequences[index])
    if (!s || (s.stop && s.stop !== platform)) s = byStop.get(platform)
    const skipped = s?.state === 1
    if (s?.state === 2) delay = undefined
    else if (s && !skipped) {
      if (s.departure) delay = s.departure - scheduled
      else if (s.arrival) delay = s.arrival - arrival
      else if (s.delay != null) delay = s.delay
    }
    const estimate = delay ?? 0
    return {
      station: n.stations[n.platforms[platform].station],
      platform,
      index,
      scheduled,
      skipped,
      arrival: s?.state !== 2 && s?.arrival ? s.arrival : arrival + estimate,
      departure: scheduled + estimate,
      updated: delay != null,
      board: !pattern.noBoard.includes(index) && !skipped,
      alight: !pattern.noAlight.includes(index) && !skipped,
    }
  })
}
// Some LETEC services publish consecutive stops within the same minute.
// Spread these apart only for animation. Timetables retain the published timestamps.
export function passage(visit: Visit, run: Run) {
  const prev = run.visits[visit.index - 1],
    next = run.visits[visit.index + 1]
  if (prev && next && prev.departure === visit.arrival && visit.arrival === visit.departure)
    return visit.arrival + clamp(Math.floor((next.arrival - visit.departure) / 2), 0, 30)
  return visit.arrival
}

// Interpolate only between served platforms. LETEC usually publishes one
// timestamp per stop. Split a short dwell around it, within the time budget
// of each leg. Keep explicit arrival/departure intervals and trip times intact.
function scheduledPosition(run: Run, offsets: number[], at: number) {
  let origin: Visit | undefined, target: Visit | undefined
  for (const visit of run.visits) {
    if (visit.skipped) continue
    if (origin && passage(visit, run) > at) {
      target = visit
      break
    }
    origin = visit
  }
  if (!origin) return { offset: offsets[0], current: undefined, next: undefined }
  const start = offsets[origin.index]
  if (!target) return { offset: start, current: origin, next: undefined }

  const departure = Math.max(passage(origin, run), origin.departure)
  const arrival = passage(target, run)
  const allowance = clamp((arrival - departure) * 0.15, 0, 6)
  const leave = departure + (origin.index && origin.arrival === origin.departure ? allowance : 0)
  const reach = arrival - (target.arrival === target.departure ? allowance : 0)
  const end = offsets[target.index]
  if (at <= leave) return { offset: start, current: origin, next: target }
  if (at >= reach) {
    const next = run.visits.find((v) => v.index > target.index && !v.skipped)
    return { offset: end, current: target, next }
  }
  // Constant acceleration, cruise, then symmetric braking to zero speed.
  const duration = reach - leave
  const ramp = Math.min(7, duration / 4)
  const elapsed = at - leave
  const remaining = reach - at
  const travelled =
    elapsed < ramp
      ? elapsed ** 2 / (2 * ramp)
      : remaining < ramp
        ? duration - ramp - remaining ** 2 / (2 * ramp)
        : elapsed - ramp / 2
  return {
    offset: start + ((end - start) * travelled) / (duration - ramp),
    current: undefined,
    next: target,
  }
}

export function trainFix(tt: Timetable, run: Run, observation: Observation) {
  const { path, offsets } = tt.tracks[run.trip.pattern]
  const target = observation.segmentEnd == null ? undefined : run.visits[observation.segmentEnd]
  const end =
    target && !target.skipped && target.platform === observation.stop ? target.index : undefined
  const projected = projectVehicle(path, offsets, observation.coord, end)
  const offset = projected.offset
  const reported = run.visits.find((v) => v.platform === observation.stop)
  const distanceToStop = (v: Visit) => distance(observation.coord, tt.data.platforms[v.platform].coord)
  const current = run.visits.find(
    (v) =>
      !v.skipped &&
      Math.abs(offsets[v.index] - offset) <= 120 &&
      distanceToStop(v) < (v === reported && observation.status === 1 ? 85 : 42),
  )
  const next = run.visits.find(
    (v) => !v.skipped && offsets[v.index] > offset + 15 && (!current || v.index > current.index),
  )
  const mismatch =
    reported &&
    Math.abs(offsets[reported.index] - offset) > 180 &&
    reported.index !== (next?.index ?? current?.index)
  const inconsistent = projected.distance > 170 || !!mismatch
  return { offset, current, next, inconsistent, bearing: observation.bearing ?? path.bearingAt(offset) }
}
export class Timetable {
  readonly lines: Line[]
  readonly days: string[]
  readonly tracks: ReturnType<typeof makeTrack>[]
  readonly alerts: Alert[]
  readonly observations: Observation[]
  private readonly runs = new Map<string, Run[]>()
  private readonly updates = new Map<string, Update>()
  private readonly cancelled = new Map<string, Alert[]>()
  constructor(
    readonly data: Network,
    readonly live: Live | undefined,
    readonly now: number,
  ) {
    this.lines = [...new Set(Object.values(data.routes))].sort()
    this.days = Object.keys(data.calendar)
      .filter((d) => data.calendar[d].length)
      .sort()
    this.tracks = data.patterns.map((p) => makeTrack(data, p))
    this.alerts = fresh(live?.alerts, now, 1800) ? live!.alerts.items : []
    this.observations = fresh(live?.vehicles, now, 125)
      ? live!.vehicles.items.filter((v) => v.time > now - 120 && v.time <= now + 60)
      : []
    if (fresh(live?.updates, now, 600))
      for (const u of live!.updates.items) this.updates.set((u.date ?? today(now)) + ':' + u.trip, u)
    for (const a of this.alerts.filter((a) => a.cancelled)) {
      for (const t of a.trips) {
        const key = (t.date ?? today(now)) + ':' + t.id
        this.cancelled.set(key, [...(this.cancelled.get(key) ?? []), a])
      }
    }
  }
  day(date: string) {
    const cached = this.runs.get(date)
    if (cached) return cached
    const services = new Set(this.data.calendar[date])
    if (!services.size) return []
    const start = startOfService(date)
    const runs: Run[] = []
    for (const t of this.data.trips) {
      if (!services.has(t.service)) continue
      const pattern = this.data.patterns[t.pattern]
      const key = date + ':' + t.id
      const update = this.updates.get(key)
      const visits = normalizeVisits(t, pattern, this.data, start, update)
      const first = visits[0].departure,
        last = visits.at(-1)!.arrival
      const cancelled =
        !!update?.cancelled || !!this.cancelled.get(key)?.some((a) => covers(a, first, last))
      runs.push({ trip: t, key, line: pattern.line, pattern, date, visits, first, last, cancelled })
    }
    runs.sort((a, b) => a.first - b.first)
    this.runs.set(date, runs)
    return runs
  }
  around(at: number) {
    const d = today(at)
    return [...this.day(plusDay(d, -1)).filter((r) => r.last >= at - 120), ...this.day(d)]
  }
  upcoming(at: number, days = 2) {
    const d = today(at)
    return [
      ...this.around(at),
      ...this.days
        .filter((day) => day > d)
        .slice(0, days)
        .flatMap((day) => this.day(day)),
    ]
  }
  atStation(id: string, date: string, line?: string, destination?: string) {
    const runs = this.day(date)
    const departures: Departure[] = []
    for (const run of runs) {
      if ((line && line !== run.line) || (destination && run.pattern.destination !== destination))
        continue
      for (const visit of run.visits)
        if (visit.station.id === id && !run.pattern.noBoard.includes(visit.index))
          departures.push({ run, visit })
    }
    return departures.sort((a, b) => a.visit.departure - b.visit.departure)
  }
  nextAt(id: string, at: number, line?: string, count = 5, destination?: string) {
    const current = today(at)
    const departures: Departure[] = []
    for (const date of [
      plusDay(current, -1),
      current,
      ...this.days.filter((day) => day > current).slice(0, 4),
    ]) {
      departures.push(
        ...this.atStation(id, date, line, destination).filter((d) => d.visit.departure >= at - 10),
      )
      if (departures.filter((d) => !d.run.cancelled && d.visit.board).length >= count) break
    }
    return departures.sort((a, b) => a.visit.departure - b.visit.departure)
  }
  trains(at: number, preview: boolean): Train[] {
    const runs = this.around(at)
    const byRun = new Map(runs.map((r) => [r.key, r]))
    const trains = new Map<string, Train>()
    if (!preview)
      for (const o of this.observations) {
        const key = (o.date ? isoDay(o.date) : today(at)) + ':' + o.trip
        const run = byRun.get(key)
        if (run?.cancelled || at - o.time > 70 || o.time - at > 5) continue
        const fix = run ? trainFix(this, run, o) : undefined
        // Some tunnel reports repeat a GPS point with new timestamps. Only
        // drop it between platforms, once the corrected service has moved on.
        if (
          run &&
          fix?.next &&
          !fix.current &&
          o.unchangedSince != null &&
          o.time - o.unchangedSince >= 45 &&
          o.time > fix.next.arrival + 15
        )
          continue
        const id = o.trip ? key : 'vehicle:' + o.id
        trains.set(id, {
          key: id,
          line: o.line,
          position: o.coord,
          run,
          observation: o,
          bearing: o.bearing ?? 0,
          ...fix,
        })
      }
    for (const run of runs) {
      if (run.cancelled || trains.has(run.key) || run.first > at || run.last <= at) continue
      trains.set(run.key, { key: run.key, run, line: run.line, ...this.estimate(run, at) })
    }
    return [...trains.values()]
  }
  estimate(run: Run, at: number) {
    const { path, offsets } = this.tracks[run.trip.pattern]
    const { offset, current, next } = scheduledPosition(run, offsets, at)
    return { position: path.at(offset), bearing: path.bearingAt(offset, 25), offset, next, current }
  }
  servicePreview(now: number) {
    const current = today(now)
    const currentRuns = this.day(current).filter((r) => !r.cancelled)
    if (currentRuns.some((r) => r.first <= now && r.last >= now)) return null
    if (this.observations.length) return null
    const first = currentRuns.find((r) => r.first > now)?.first
    if (first && first - now <= 1800) return null
    const day = first ? current : this.days.find((d) => d > current)
    if (!day) return null
    const service = this.day(day).filter((r) => !r.cancelled)
    if (!service.length) return null
    const anchor = Math.max(service[0].first, startOfService(day) + 8 * 3600 + 15 * 60, first ?? 0)
    return anchor < service.at(-1)!.last ? anchor : service[0].first
  }
  closest(coord: Coord, line?: Line, board = true) {
    const ids = new Set<string>()
    for (const p of this.data.patterns) {
      if (line && p.line !== line) continue
      for (const [i, s] of p.stops.entries()) {
        if (!(board ? p.noBoard : p.noAlight).includes(i)) ids.add(this.data.platforms[s].station)
      }
    }
    return [...ids]
      .map((id) => this.data.stations[id])
      .sort((a, b) => distance(a.coord, coord) - distance(b.coord, coord))
  }
}
