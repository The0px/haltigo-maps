import type { RouteShape } from './routeShape'
import type { Coord } from './types'
import { legTimes, neighbour, passageWindow } from './passage'
import type { Language } from './i18n'
import { clamp, distance, mix, track, projectVehicle, type Track } from './geo'

export const operators = ['sncb', 'tec', 'stib', 'delijn'] as const
export type Operator = (typeof operators)[number]
export const modes = ['train', 'bus', 'tram', 'metro'] as const
export type Mode = (typeof modes)[number]
export const operatorName: Record<Operator, string> = {
  sncb: 'SNCB',
  tec: 'TEC',
  stib: 'STIB',
  delijn: 'De Lijn',
}
export const operatorColor: Record<Operator, string> = {
  sncb: '#0069a6',
  tec: '#e5a907',
  stib: '#2862c1',
  delijn: '#f2bb11',
}
export const operatorModes: Record<Operator, Mode[]> = {
  sncb: ['train', 'bus'],
  tec: ['bus', 'tram', 'metro'],
  stib: ['metro', 'tram', 'bus'],
  delijn: ['bus', 'tram'],
}
export interface TransitFilter {
  operator?: Operator
  mode?: Mode
}
export interface LineInfo {
  id: string
  operator: Operator
  name: string
  title: string
  mode: Mode
  color: string
}
export interface TransitStop {
  id: string
  operator: Operator
  name: string
  coord: Coord
  modes: Mode[]
  names?: Partial<Record<Language, string>>
}
export type Endpoint = { stop: string } | { coord: Coord }
export interface DataSource {
  operator: Operator
  published: number
  first: string
  last: string
  stops: number
  lines: number
  byMode: Partial<Record<Mode, number>>
  trips: number
}
export interface SearchResult {
  stops: TransitStop[]
  lines: LineInfo[]
}
export type Status = 'planned' | 'updated' | 'cancelled' | 'skipped'
export interface ServiceTime {
  arrival: number
  departure: number
  scheduledArrival: number
  scheduled: number
  platform?: string
  plannedPlatform?: string
  status: Status
  board: boolean
  alight: boolean
}
export type Call = ServiceTime & { stop: TransitStop }
export interface RunInfo {
  ref: string
  day: string
  line: LineInfo
  destination: string
  number?: string
  otherNumber?: string
}
export interface Passage extends RunInfo, ServiceTime {
  index: number
}
export interface Disruption {
  title: string
  detail: string
  network?: boolean
}
export interface Realtime {
  time?: number
  alerts: Disruption[]
  alertsTime?: number
}
export interface BoardResult extends Realtime {
  stop: TransitStop
  departures: Passage[]
  lines: LineInfo[]
  nearby: TransitStop[]
  next?: number
}
export interface LineResult extends Realtime {
  line: LineInfo
  variants: (RouteShape & {
    destination: string
    stops: TransitStop[]
    ref: string
    day: string
  })[]
}
export interface VehiclePoint {
  coord: Coord
  time: number
  source: 'gps' | 'network'
}
export interface TripResult extends Realtime, RunInfo, RouteShape {
  calls: Call[]
  offsets: number[]
  vehicle?: VehiclePoint
}
export type TripProgress = Pick<
  TripResult,
  'ref' | 'day' | 'line' | 'vehicle' | 'time' | 'alertsTime' | 'alerts'
> & {
  calls: (ServiceTime & { stop: { id: string } })[]
}
// Verify the service identity and ordered stops across a feed replacement.
// Omitting an old vehicle or track change clears it on the next refresh.
export function applyProgress(trip: TripResult, update: TripProgress): TripResult | undefined {
  if (
    trip.ref !== update.ref ||
    trip.day !== update.day ||
    trip.line.operator !== update.line.operator ||
    trip.line.id !== update.line.id ||
    trip.calls.length !== update.calls.length
  )
    return
  if (
    update.calls.some(
      (c, i) =>
        c.stop.id !== trip.calls[i].stop.id ||
        c.scheduled !== trip.calls[i].scheduled ||
        c.scheduledArrival !== trip.calls[i].scheduledArrival,
    )
  )
    return
  const calls = update.calls.map((c, i) => ({ ...c, stop: trip.calls[i].stop }))
  return {
    ...trip,
    ...update,
    calls,
    vehicle: update.vehicle,
    time: update.time,
    alertsTime: update.alertsTime,
  }
}
export interface TransitLeg extends RunInfo, RouteShape {
  // Optional for schedules outside the live window and older app versions.
  updatedAt?: number
  vehicle?: MovingService
  from: Call
  to: Call
  start: number
  end: number
  walk: number
  metres: number
}
export interface Connection {
  alerts?: Disruption[]
  legs: TransitLeg[]
  departure: number
  arrival: number
  walk: number
  metres: number
}
export interface JourneyResult {
  journeys: Connection[]
  checked: Operator[]
}
export interface MovingService extends RunInfo {
  index: number
  coord: Coord
  time: number
  source: 'gps' | 'network' | 'updated' | 'planned'
  next: string
  when: number
  samples?: Coord[]
  // Relative microdegrees on a short stretch of the actual route, plus
  // (seconds, metres) knots. Never transmit a city's full set of shapes.
  trace?: { points: number[]; motion: number[] }
  until?: number
}
export type AreaTrack = { path: Coord[]; color: string; offset?: number }
export interface AreaResult {
  tracks?: AreaTrack[]
  traffic: (Realtime & { operator: Operator })[]
  stops: TransitStop[]
  vehicles: MovingService[]
}
// Address search can request a public area of stops without sharing a precise position.
export type StopTile = [column: number, row: number]
const cellsPerDegree = 20
export function stopTile([lon, lat]: Coord): StopTile {
  return [Math.round(lon * cellsPerDegree), Math.round(lat * cellsPerDegree)]
}
export function tileCenter([x, y]: StopTile): Coord {
  return [x / cellsPerDegree, y / cellsPerDegree]
}
export interface TransitRequests {
  stops: [TransitFilter & ({ tile: StopTile } | { stop: string }), TransitStop[]]
  sources: [{}, DataSource[]]
  search: [TransitFilter & { query: string; near?: Coord; stopsOnly?: boolean }, SearchResult]
  board: [TransitFilter & { stop: string; line?: string; at: number }, BoardResult]
  line: [{ line: string; at: number }, LineResult]
  trip: [{ operator: Operator; ref: string; day: string }, TripResult]
  progress: [{ operator: Operator; ref: string; day: string }, TripProgress]
  area: [
    TransitFilter & { center: Coord; radius: number; line?: string; tracks?: boolean; at?: number },
    AreaResult,
  ]
  plan: [
    TransitFilter & {
      from: Endpoint
      to: Endpoint
      at: number
      arriveBy: boolean
      speed: number
      margin: number
      line?: string
    },
    JourneyResult,
  ]
}
export type TransitAction = keyof TransitRequests
export type TransitQuery = {
  [K in TransitAction]: { action: K; language: Language } & TransitRequests[K][0]
}[TransitAction]

export const hasRun = (a: RunInfo, b: RunInfo) =>
  a.ref === b.ref && a.line.operator === b.line.operator && a.day === b.day
export function served(call: Call) {
  return call.status !== 'cancelled' && call.status !== 'skipped'
}
// Keep camera and map on the same dwell, skipped stops and updates. A cabin
// frame can use metre offsets directly instead of rescanning every vertex.
export function serviceWindow(calls: Call[], now: number) {
  if (calls.length < 2) return
  return passageWindow(calls, now, served)
}
export function vehicleAt(
  trip: TripResult,
  now: number,
  window: NonNullable<ReturnType<typeof serviceWindow>>,
) {
  const { vehicle, calls } = trip
  return vehicle &&
    now - vehicle.time < (vehicle.source === 'gps' ? 36 : 90) &&
    vehicle.time <= now + 15 &&
    !window.done &&
    now >= calls[window.origin].departure - 90
    ? vehicle
    : undefined
}
// The stop list, map and first-person camera must agree when a measured
// vehicle is ahead of or behind the timetable. Keep the unmodified reading
// separate from its distance along the route, especially at crossings.
export function locateObservation(
  trip: TripResult,
  now: number,
  window: NonNullable<ReturnType<typeof serviceWindow>>,
  course = courseOf(trip.path),
  stops = trip.offsets.map((i) => course.lengths[i]),
) {
  const fix = vehicleAt(trip, now, window)
  if (!fix || !course.total || stops.length !== trip.calls.length) return
  const hit = projectVehicle(course, stops, fix.coord, window.index)
  if (hit.distance > 120) return
  const radius = hit.distance > 40 ? 0 : 13
  const closest = stops.findIndex((s, i) => s >= hit.offset - radius && served(trip.calls[i]))
  const index = closest < 0 ? trip.calls.findLastIndex(served) : closest
  if (index < 0 || !Number.isFinite(stops[index])) return
  const atStop = radius > 0 && Math.abs(stops[index] - hit.offset) <= radius
  return {
    index,
    atStop,
    offset: atStop ? stops[index] : hit.offset,
    segment: atStop ? trip.offsets[index] : Math.max(0, hit.index - 1),
    time: fix.time,
    source: fix.source,
  }
}
export function serviceProgress(trip: TripResult, now: number) {
  const { calls, offsets, path } = trip
  const window = serviceWindow(calls, now)
  if (!window || !path.length) return
  const { index, prior, t, done, waiting } = window
  const observed = vehicleAt(trip, now, window)
  const located = observed && locateObservation(trip, now, window)
  if (located)
    return {
      index: located.index,
      segment: located.segment,
      coord: observed!.coord,
      source: located.source,
      atStop: located.atStop,
      routeOffset: located.offset,
      done,
      waiting,
    }
  const first = calls[index]
  // Skip closed stops as time anchors, keeping their track vertices.
  let coord = first.stop.coord,
    segment = offsets[index] ?? 0
  const a = offsets[prior] ?? 0,
    b = offsets[index] ?? a
  const course = courseOf(path)
  const from = course.lengths[a],
    to = course.lengths[b]
  const routeOffset = from + (to - from) * t
  if (t < 1 && b > a) {
    segment = Math.max(a, course.lowerBound(routeOffset) - 1)
    coord = course.at(routeOffset)
  } else coord = path[b] ?? coord
  return {
    index,
    coord: observed?.coord ?? coord,
    segment,
    routeOffset: observed || !Number.isFinite(routeOffset) ? undefined : routeOffset,
    source: observed?.source ?? (first.status === 'updated' ? 'updated' : 'planned'),
    done,
    waiting,
    atStop: t === 1 && (!observed || distance(observed.coord, coord) < 75),
  }
}

// A small strip of future schedule samples keeps the map moving between
// refreshes. Never extrapolate a reported fix or silently change its source.
const stepSeconds = 5
export function movingService(
  trip: TripResult,
  now: number,
  pos = serviceProgress(trip, now),
): MovingService | undefined {
  if (!pos || pos.done || pos.waiting) return
  const { line, ref, day, destination, number } = trip
  const next = trip.calls[pos.index]
  const observed = pos.source === 'gps' || pos.source === 'network'
  const item: MovingService = {
    line,
    ref,
    day,
    destination,
    number,
    coord: pos.coord,
    index: pos.index,
    source: pos.source as MovingService['source'],
    time: observed ? trip.vehicle!.time : now,
    when: next.arrival,
    next: next.stop.name,
  }
  const course = courseOf(trip.path)
  const offset = (v: NonNullable<typeof pos>) =>
    course.lengths[v.segment] + distance(v.coord, trip.path[v.segment])
  const initial = pos.routeOffset ?? (observed ? course.project(pos.coord).offset : offset(pos))
  const knots = [0, initial]
  if (!observed) {
    const end = trip.calls.findLast(served)!.departure
    item.until = end
    const times = new Set<number>()
    for (let i = 1; i <= 8; i++) times.add(Math.min(now + i * stepSeconds, end))
    // Keep the exact start and end of every halt in the compact map trace,
    // even if neither falls on a five-second sampling boundary.
    const origin = trip.calls.findIndex(served)
    let from = pos.atStop ? pos.index : neighbour(trip.calls, pos.index, -1, served)
    while (from >= 0) {
      const to = neighbour(trip.calls, from, 1, served)
      if (to < 0) break
      const { leave, reach } = legTimes(trip.calls, origin, from, to, served)
      if (leave > now + 40) break
      for (const t of [leave, reach]) if (t > now && t <= now + 40) times.add(t)
      if (reach > now + 40) break
      from = to
    }
    for (const t of [...times].sort((a, b) => a - b)) {
      if (t <= now) continue
      // The sampled trace only needs metres. Use the cumulative distances
      // already built for this route instead of projecting its coordinates
      // to and from the track for every five-second sample.
      const window = serviceWindow(trip.calls, t)
      if (!window || window.done) break
      const from = course.lengths[trip.offsets[window.prior]]
      const to = course.lengths[trip.offsets[window.index]]
      const position = from + (to - from) * window.t
      if (!Number.isFinite(position)) break
      knots.push(t - now, Math.max(knots.at(-1)!, position))
    }
  }
  if (course.total > 0) {
    const start = Math.max(0, initial - 330)
    const stop = Math.min(course.total, knots.at(-1)! + 330)
    const clip = course.slice(start, stop)
    const points: number[] = []
    for (let i = 0; i < clip.length; i++) {
      const c = clip[i]
      if (i && i < clip.length - 1 && distance(c, clip[i - 1]) < 0.7) continue
      points.push(Math.round((c[0] - item.coord[0]) * 1e6), Math.round((c[1] - item.coord[1]) * 1e6))
    }
    for (let i = 1; i < knots.length; i += 2) knots[i] = Math.round((knots[i] - start) * 10) / 10
    if (points.length >= 4 && points.length <= 1024) item.trace = { points, motion: knots }
  }
  return item
}
const courses = new WeakMap<Coord[], Track>()
export function courseOf(points: Coord[]) {
  let path = courses.get(points)
  if (!path) {
    path = track(points)
    courses.set(points, path)
  }
  return path
}
const traces = new WeakMap<MovingService, Track>()
export function traceOf(v: MovingService) {
  if (!v.trace) return
  let rail = traces.get(v)
  if (!rail) {
    const points: Coord[] = []
    const a = v.trace.points
    for (let i = 0; i + 1 < a.length; i += 2)
      points.push([v.coord[0] + a[i] / 1e6, v.coord[1] + a[i + 1] / 1e6])
    rail = track(points)
    traces.set(v, rail)
  }
  return rail
}
export function tracedOffset(v: MovingService, time: number) {
  const a = v.trace!.motion
  const t = time - v.time
  for (let i = 2; i < a.length; i += 2) {
    if (t > a[i]) continue
    return a[i - 1] + (a[i + 1] - a[i - 1]) * clamp((t - a[i - 2]) / (a[i] - a[i - 2]), 0, 1)
  }
  return a.at(-1)!
}
export function movingAt(v: MovingService, time: number) {
  const a = v.trace?.motion
  if (!a) return !!v.samples?.length
  const t = time - v.time
  for (let i = 2; i < a.length; i += 2) if (t < a[i]) return t >= 0 && a[i - 1] !== a[i + 1]
  return false
}
export function displayedCoord(v: MovingService, now: number): Coord | undefined {
  const age = now - v.time
  if (
    age > (v.source === 'gps' ? 35 : v.source === 'network' ? 90 : 45) ||
    (v.until != null && now > v.until)
  )
    return
  if (age > 0 && v.trace && v.trace.motion.length > 2) return traceOf(v)!.at(tracedOffset(v, now))
  if (age <= 0 || !v.samples?.length) return v.coord
  const i = Math.floor(age / stepSeconds)
  if (i >= v.samples.length) return v.samples.at(-1)
  const left = i * stepSeconds
  const length = Math.min(stepSeconds, (v.until ?? Infinity) - v.time - left)
  if (length <= 0) return v.samples[i]
  return mix(i > 0 ? v.samples[i - 1] : v.coord, v.samples[i], clamp((age - left) / length, 0, 1))
}
