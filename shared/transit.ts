import type { Coord } from './types'
import type { Language } from './i18n'
import { clamp, distance, mix } from './geo'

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
  variants: {
    destination: string
    stops: TransitStop[]
    path: Coord[]
    ref: string
    day: string
    schematic: boolean
  }[]
}
export interface VehiclePoint {
  coord: Coord
  time: number
  source: 'gps' | 'network'
}
export interface TripResult extends Realtime, RunInfo {
  calls: Call[]
  path: Coord[]
  offsets: number[]
  vehicle?: VehiclePoint
  schematic: boolean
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
export interface TransitLeg extends RunInfo {
  from: Call
  to: Call
  start: number
  end: number
  walk: number
  metres: number
  path: Coord[]
  schematic: boolean
}
export interface Connection {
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
  until?: number
}
export interface AreaResult {
  stops: TransitStop[]
  vehicles: MovingService[]
}
export interface TransitRequests {
  sources: [{}, DataSource[]]
  search: [TransitFilter & { query: string; near?: Coord; stopsOnly?: boolean }, SearchResult]
  board: [TransitFilter & { stop: string; line?: string; at: number }, BoardResult]
  line: [{ line: string; at: number }, LineResult]
  trip: [{ operator: Operator; ref: string; day: string }, TripResult]
  progress: [{ operator: Operator; ref: string; day: string }, TripProgress]
  area: [TransitFilter & { center: Coord; radius: number; line?: string }, AreaResult]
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
function served(call: Call) {
  return call.status !== 'cancelled' && call.status !== 'skipped'
}
export function serviceProgress(trip: TripResult, now: number) {
  const { calls, offsets, path, vehicle } = trip
  if (calls.length < 2 || !path.length) return
  const origin = calls.findIndex(served)
  if (origin < 0) return
  let index = calls.findIndex((s) => s.departure >= now && served(s))
  const done = index === -1
  if (done) index = calls.findLastIndex(served)
  let prior = index
  while (prior > origin) {
    if (served(calls[--prior])) break
  }
  const first = calls[index],
    previous = calls[prior]
  const t =
    index === origin || done || now >= first.arrival
      ? 1
      : clamp((now - previous.departure) / Math.max(1, first.arrival - previous.departure), 0, 1)
  // Skip closed stops as time anchors, keeping their track vertices.
  let coord = first.stop.coord
  const a = offsets[prior] ?? 0,
    b = offsets[index] ?? a
  if (t < 1 && b > a) {
    let total = 0
    for (let i = a; i < b; i++) total += distance(path[i], path[i + 1])
    let left = total * t
    for (let i = a; i < b; i++) {
      const len = distance(path[i], path[i + 1])
      if (left <= len) {
        coord = mix(path[i], path[i + 1], left / (len || 1))
        break
      }
      left -= len
    }
  } else coord = path[b] ?? coord
  const observed =
    vehicle &&
    now - vehicle.time < (vehicle.source === 'gps' ? 36 : 90) &&
    vehicle.time <= now + 15 &&
    !done &&
    now >= calls[origin].departure - 90
      ? vehicle
      : undefined
  return {
    index,
    coord: observed?.coord ?? coord,
    source: observed?.source ?? (first.status === 'updated' ? 'updated' : 'planned'),
    done,
    waiting: now < calls[origin].departure,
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
  if (observed) return item
  const end = trip.calls.findLast(served)!.departure
  item.until = end
  item.samples = []
  for (let i = 1; i <= 8; i++) {
    const t = Math.min(now + stepSeconds * i, end)
    const p = serviceProgress(trip, t)
    if (!p || p.done) break
    item.samples.push([Math.round(p.coord[0] * 1e6) / 1e6, Math.round(p.coord[1] * 1e6) / 1e6])
    if (t === end) break
  }
  return item
}
export function displayedCoord(v: MovingService, now: number): Coord | undefined {
  const age = now - v.time
  if (
    age > (v.source === 'gps' ? 35 : v.source === 'network' ? 90 : 45) ||
    (v.until != null && now > v.until)
  )
    return
  if (age <= 0 || !v.samples?.length) return v.coord
  const i = Math.floor(age / stepSeconds)
  if (i >= v.samples.length) return v.samples.at(-1)
  const left = i * stepSeconds
  const length = Math.min(stepSeconds, (v.until ?? Infinity) - v.time - left)
  if (length <= 0) return v.samples[i]
  return mix(i > 0 ? v.samples[i - 1] : v.coord, v.samples[i], clamp((age - left) / length, 0, 1))
}
