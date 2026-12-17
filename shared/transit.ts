import type { RouteShape } from './routeShape'
import type { Coord } from './types'
import { legFraction, legTimes, neighbour, passageWindow } from './passage'
import type { Language } from './i18n'
import { clamp, distance, mix, track, projectVehicle, turnAngle, type Track } from './geo'
import { coastDistance, gpsLifetime, validObservation, type Coast } from './vehicleMotion'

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
  short?: string
  coord: Coord
  modes: Mode[]
  names?: Partial<Record<Language, string>>
}
export function pinName(stop: TransitStop) {
  if (stop.operator !== 'tec') return stop.name
  // LETEC prefixes local stops with the municipality in uppercase.
  return stop.name.replace(/^(?:[\p{Lu}.'’()-]{2,}\s+)+(?=\p{Lu}\p{Ll})/u, '')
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
// Supplemental passage outlook. Never use as an actual departure or a GPS fix.
export type RoadEstimate = {
  time: number
  delay: number
  // Only differs at a timed stop where a scheduled pause can absorb a delay.
  departureDelay?: number
  slow: boolean
}
export interface ServiceTime {
  road?: RoadEstimate
  arrival: number
  departure: number
  scheduledArrival: number
  scheduled: number
  platform?: string
  plannedPlatform?: string
  status: Status
  estimated?: boolean
  board: boolean
  alight: boolean
}
export function recentRoadEstimate(call: ServiceTime, now: number, arrival = false) {
  const hint = call.road
  if (call.status !== 'planned' || !hint || hint.time > now || now - hint.time >= gpsLifetime) return
  if (!arrival && hint.departureDelay != null) {
    if (hint.slow || hint.departureDelay >= 60) return { ...hint, delay: hint.departureDelay }
    return
  }
  if (hint.slow || hint.delay >= 60) return hint
}

export function forecastDelay(call: ServiceTime, now: number, arrival = false) {
  const hint = recentRoadEstimate(call, now, arrival)
  return hint && hint.delay >= 60 ? hint.delay : 0
}

// The live card can show an estimate. The published timetable, alarms and
// connection checks always keep their own unmodified times.
export function nextPassageTime(call: ServiceTime, now: number, departing: boolean) {
  if (call.status === 'cancelled' || call.status === 'skipped') return
  const time = (departing ? call.departure : call.arrival) + forecastDelay(call, now, !departing)
  return Math.floor(time / 60) >= Math.floor(now / 60) ? time : undefined
}

// If a late bus has lost its last usable fix, don't let an expired
// estimate turn back into a departure several minutes in the past.
export function currentDeparture(call: ServiceTime, now: number) {
  return !call.road || nextPassageTime(call, now, true) != null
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
  day?: string
  speed?: number
  bearing?: number
  segmentEnd?: number
  /** Metres on this segment when two recent GPS fixes resolve a double-back. */
  alignedOffset?: number
  stopped?: boolean
  leftPlatform?: boolean
  /** Start of a repeated coordinate without confirmation at a stop. */
  unchangedSince?: number
}
export interface TripResult extends Realtime, RunInfo, RouteShape {
  calls: Call[]
  offsets: number[]
  vehicle?: VehiclePoint
  rail?: { issued: number; departures: number[] }
  platformKey?: string
}
export type TripProgress = Pick<
  TripResult,
  'ref' | 'day' | 'line' | 'vehicle' | 'time' | 'alertsTime' | 'alerts' | 'rail' | 'platformKey'
> & {
  calls: (ServiceTime & { stop: { id: string } })[]
}
// Verify the service identity and ordered stops across a feed replacement.
// Omitting an old vehicle or track change clears it on the next refresh.
export function applyProgress(trip: TripResult, update: TripProgress): TripResult | undefined {
  if (
    trip.ref !== update.ref ||
    trip.platformKey !== update.platformKey ||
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
    rail: update.rail,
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
  // Endpoint used by the local footpath graph, at the street entrance when known.
  // Use that graph for directions too. The stop stays on the platform.
  access?: Coord
}
export interface Connection {
  alerts?: Disruption[]
  legs: TransitLeg[]
  departure: number
  arrival: number
  walk: number
  metres: number
  // Start of the locally measured final walk, at the street exit when known.
  access?: Coord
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
  bearing?: number
  when: number
  terminal?: { event: 'departure' | 'arrival' | 'pending'; platform: string }
  samples?: Coord[]
  // Relative microdegrees on a short stretch of the actual route, plus
  // (seconds, metres) knots. Never transmit a city's full set of shapes.
  // Absolute start in metres disambiguates two overlapping parts of a loop
  // when the clipped window moves between reports.
  trace?: { points: number[]; motion: number[]; coast?: Coast; origin?: number }
  until?: number
}
export type AreaTrack = { path: Coord[]; color: string; offset?: number; kind?: 'rail' | 'lane' }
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
  search: [
    TransitFilter & { query: string; near?: Coord; stopsOnly?: boolean; preferredLine?: string },
    SearchResult,
  ]
  board: [TransitFilter & { stop: string; line?: string; at: number; traffic?: boolean }, BoardResult]
  line: [{ line: string; at: number }, LineResult]
  trip: [{ operator: Operator; ref: string; day: string; native?: boolean }, TripResult]
  progress: [{ operator: Operator; ref: string; day: string; native?: boolean }, TripProgress]
  area: [
    TransitFilter & {
      center: Coord
      radius: number
      line?: string
      tracks?: boolean
      at?: number
      native?: boolean
    },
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
// Keep route progress and the map on the same dwell, skipped stops and updates.
export function serviceWindow(calls: Call[], now: number) {
  if (calls.length < 2) return
  return passageWindow(calls, now, served)
}
// A bulletin for a later station does not establish that the train has
// left this platform. For a live train, allow the next feed cycle to arrive.
// Never delay an arrival deadline, a preview, a measured fix or a real call.
export function trainWindow(trip: TripResult, now: number) {
  const w = serviceWindow(trip.calls, now)
  const report = trip.rail
  if (
    !w ||
    !report ||
    w.done ||
    w.waiting ||
    trip.vehicle ||
    w.prior === w.index ||
    w.t >= 1 ||
    trip.line.operator !== 'sncb' ||
    trip.line.mode !== 'train' ||
    now - report.issued > 300
  )
    return w
  const stop = trip.calls[w.prior]
  if (report.issued >= stop.departure && report.departures.includes(w.prior)) return w
  const { leave, reach } = legTimes(trip.calls, w.origin, w.prior, w.index, served)
  // Waiting for the first update is most useful at the terminus. Keep
  // enough running time to reach even a very close following station.
  const resume = leave + Math.min(w.prior === w.origin ? 90 : 35, (reach - leave) * 0.25)
  if (now <= resume) return { ...w, index: w.prior, next: w.index, t: 1, pendingDeparture: true }
  return { ...w, t: legFraction(resume, reach, now) }
}

export function vehicleAt(
  trip: TripResult,
  now: number,
  window: NonNullable<ReturnType<typeof serviceWindow>>,
) {
  const { vehicle, calls } = trip
  // A dated location remains useful for a late bus even when the last
  // scheduled arrival has passed. Never attach it to tomorrow's trip.
  const assigned = vehicle?.source === 'gps' && vehicle.day === trip.day
  return vehicle &&
    (!vehicle.day || vehicle.day === trip.day) &&
    validObservation(vehicle.source, vehicle.time, now, vehicle.unchangedSince) &&
    (!window.done || (assigned && now <= calls[window.index].departure + 5400)) &&
    now >= calls[window.origin].departure - (assigned ? 1800 : 90)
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
  const end =
    fix.segmentEnd && fix.segmentEnd < stops.length && fix.segmentEnd > 0 ? fix.segmentEnd : undefined
  let hit = projectVehicle(course, stops, fix.coord, end ?? window.index)
  // Two directions can share the same vertices. A coordinate alone loses
  // which pass the server resolved. Discard a hint if the shape changed.
  const offset = fix.alignedOffset
  if (
    fix.source === 'gps' &&
    end != null &&
    offset != null &&
    Number.isFinite(offset) &&
    offset >= stops[end - 1] &&
    offset <= stops[end]
  ) {
    const point = course.at(offset)
    const gap = distance(fix.coord, point)
    if (gap <= hit.distance + 10) {
      hit = { point, offset, distance: gap, index: Math.max(1, course.lowerBound(offset)) }
    }
  }
  // A detour can cross a different part of a loop. A distant observation
  // has no reliable position on the published path, even while stationary.
  if (hit.distance > (trip.line.mode === 'bus' ? 17 : 32)) return
  const rolling = !fix.stopped && fix.speed != null && fix.speed >= 0.6
  // A relative network point is already measured along this shape. Applying
  // a GPS tolerance would pull a departing vehicle back to the last stop
  // whenever two bulletins give the same positive distance and no speed.
  const radius = rolling
    ? 0
    : fix.source === 'network'
      ? 0.5
      : fix.stopped
        ? 32
        : trip.line.mode === 'bus'
          ? 13
          : 18
  // A train's antenna may still be behind the platform centre on departure.
  // Resume only when movement follows a measured halt and the validated
  // platform sequence has advanced. Never impose a fixed live dwell.
  const leaving =
    rolling && fix.leftPlatform && end != null && Math.abs(stops[end - 1] - hit.offset) <= 24
      ? end - 1
      : -1
  const closest = stops.findIndex(
    (s, i) => i > leaving && s >= hit.offset - radius && served(trip.calls[i]),
  )
  const index = closest < 0 ? trip.calls.findLastIndex(served) : closest
  if (index < 0 || !Number.isFinite(stops[index])) return
  const atStop = radius > 0 && Math.abs(stops[index] - hit.offset) <= radius
  // A bearing alone cannot establish motion. Only animate an aligned,
  // moving observation on a real shape, up to the next served platform.
  let coast: Coast | undefined
  if (
    rolling &&
    !trip.schematic &&
    (fix.bearing == null || Math.abs(turnAngle(fix.bearing, course.bearingAt(hit.offset, 8))) <= 85)
  ) {
    const target = stops.findIndex(
      (s, i) => i > leaving && s > hit.offset + 0.5 && served(trip.calls[i]),
    )
    const arriving = end != null && served(trip.calls[end]) && Math.abs(hit.offset - stops[end]) < 4
    if (target >= 0 && !arriving) coast = { speed: fix.speed!, limit: stops[target] - hit.offset }
  }
  return {
    index,
    atStop,
    offset: atStop ? stops[index] : hit.offset,
    segment: atStop ? trip.offsets[index] : Math.max(0, hit.index - 1),
    time: fix.time,
    source: fix.source,
    coast,
  }
}
export function presentationOffset(
  progress: { offset: number; coast?: Coast; time: number },
  at: number,
) {
  return progress.offset + (progress.coast ? coastDistance(progress.coast, at - progress.time) : 0)
}

export function serviceProgress(trip: TripResult, now: number) {
  const { calls, offsets, path } = trip
  const window = trainWindow(trip, now)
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
      coast: located.coast,
      pendingDeparture: false,
      done: false,
      // Once a fresh fix has passed the origin, a later timetable estimate
      // must not show the vehicle waiting to start.
      waiting: waiting && located.index === window.origin,
    }
  if (observed) {
    // The operator may have closed a stop on a diverted segment. Prefer
    // the validated stop sequence over the timetable, even on a late run.
    const end = observed.segmentEnd
    const next = end == null ? -1 : calls.findIndex((call, i) => i >= end && served(call))
    return {
      index: next < 0 ? index : next,
      coord: observed.coord,
      source: observed.source,
      atStop: false,
      segment: offsets[next < 0 ? index : next] ?? 0,
      pendingDeparture: false,
      done: false,
      waiting: false,
      offRoute: true as const,
      uncertainNext: next < 0,
    }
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
    coord,
    segment,
    routeOffset: !Number.isFinite(routeOffset) ? undefined : routeOffset,
    source: first.status === 'updated' || calls[prior].status === 'updated' ? 'updated' : 'planned',
    pendingDeparture: 'pendingDeparture' in window && window.pendingDeparture === true,
    done,
    waiting,
    atStop: t === 1,
  }
}

const stepSeconds = 5
type RouteProgress = NonNullable<ReturnType<typeof serviceProgress>>

// The fleet and the on-board clock use identical stops, dwell times and
// distances. The latter only needs seconds and metres, never a vehicle fix.
function addScheduledMotion(
  trip: TripResult,
  now: number,
  pos: RouteProgress,
  knots: number[],
  end: number,
  horizon: number,
) {
  const course = courseOf(trip.path)
  const times = new Set<number>()
  for (let i = 1; i * stepSeconds <= horizon; i++) times.add(Math.min(now + i * stepSeconds, end))
  // Keep the exact start and end of every halt in the compact map trace,
  // even if neither falls on a five-second sampling boundary.
  const origin = trip.calls.findIndex(served)
  let from = pos.atStop ? pos.index : neighbour(trip.calls, pos.index, -1, served)
  while (from >= 0) {
    const to = neighbour(trip.calls, from, 1, served)
    if (to < 0) break
    const { leave, reach } = legTimes(trip.calls, origin, from, to, served)
    if (leave > now + horizon) break
    for (const t of [leave, reach]) if (t > now && t <= now + horizon) times.add(t)
    if (reach > now + horizon) break
    from = to
  }
  for (const t of [...times].sort((a, b) => a - b)) {
    if (t <= now) continue
    // The sampled trace only needs metres. Use the cumulative distances
    // already built for this route instead of projecting its coordinates
    // to and from the track for every five-second sample.
    const window = trainWindow(trip, t)
    if (!window || window.done) break
    const from = course.lengths[trip.offsets[window.prior]]
    const to = course.lengths[trip.offsets[window.index]]
    const position = from + (to - from) * window.t
    if (!Number.isFinite(position)) break
    knots.push(t - now, Math.max(knots.at(-1)!, position))
  }
}

export function rideClock(trip: TripResult, now: number, pos: RouteProgress, horizon: 40 | 150) {
  if (
    pos.done ||
    pos.waiting ||
    pos.pendingDeparture ||
    pos.routeOffset == null ||
    (pos.source !== 'planned' && pos.source !== 'updated')
  )
    return
  const knots = [0, pos.routeOffset]
  addScheduledMotion(trip, now, pos, knots, trip.calls.findLast(served)!.departure, horizon)
  for (let i = 1; i < knots.length; i += 2) knots[i] = Math.round(knots[i] * 10) / 10
  return knots
}

// Keep the raw coordinate and timestamp intact. Only the display trace can
// advance a short distance when a moving vehicle has a credible speed.
export function movingService(
  trip: TripResult,
  now: number,
  pos = serviceProgress(trip, now),
): MovingService | undefined {
  if (!pos) return
  const { line, ref, day, destination, number } = trip
  const next = trip.calls[pos.index]
  let terminal: MovingService['terminal']
  // SNCB reports passenger calls, not the physical presence of parked
  // rolling stock. Keep a short estimated boarding/alighting window only
  // for a published platform at an actual end of a passenger service.
  if (pos.pendingDeparture && next.platform) terminal = { event: 'pending', platform: next.platform }
  if (pos.done || (pos.waiting && pos.source !== 'gps')) {
    if (
      line.operator !== 'sncb' ||
      line.mode !== 'train' ||
      !next?.platform ||
      !served(next) ||
      trip.calls.length < 2 ||
      !pos.atStop
    )
      return
    if (pos.waiting && pos.index === 0 && next.board && now >= next.departure - 180)
      terminal = { event: 'departure', platform: next.platform }
    else if (pos.done && pos.index === trip.calls.length - 1 && next.alight && now <= next.arrival + 90)
      terminal = { event: 'arrival', platform: next.platform }
    else return
  }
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
    when: terminal && terminal.event !== 'arrival' ? next.departure : next.arrival,
    next: next.stop.name,
    ...(terminal ? { terminal } : {}),
  }
  if (observed && trip.vehicle?.unchangedSince != null)
    item.until = trip.vehicle.unchangedSince + gpsLifetime - 1
  if (pos.offRoute) {
    const bearing = trip.vehicle?.bearing
    if (bearing != null && Number.isFinite(bearing) && bearing >= 0 && bearing < 360)
      item.bearing = bearing
    else if (line.mode !== 'bus' && !trip.schematic) {
      // Keep rail cars aligned with their tracks when the network omits
      // the heading. The observation itself stays at its reported point.
      const rail = courseOf(trip.path)
      if (rail.total) item.bearing = rail.bearingAt(rail.project(pos.coord).offset, 8)
    }
    if (pos.uncertainNext) item.next = ''
    return item
  }
  const course = courseOf(trip.path)
  const offset = (v: NonNullable<typeof pos>) =>
    course.lengths[v.segment] + distance(v.coord, trip.path[v.segment])
  const initial = pos.routeOffset ?? offset(pos)
  const knots = [0, initial]
  if (!observed) {
    const end = trip.calls.findLast(served)!.departure
    item.until =
      line.operator === 'sncb' && line.mode === 'train' && trip.calls.at(-1)?.platform
        ? Math.max(end, trip.calls.at(-1)!.arrival + 90)
        : end
    addScheduledMotion(trip, now, pos, knots, end, 40)
  }
  if (course.total > 0) {
    // A previous observation may be several blocks behind the current
    // fix. Keep enough of the actual route to rejoin it around corners.
    const history = !observed
      ? 330
      : line.mode === 'train'
        ? 2000
        : pos.source === 'network'
          ? 1500
          : 960
    let start = Math.max(0, initial - history)
    let stop = Math.min(course.total, knots.at(-1)! + (observed ? 640 : 330))
    let clip = course.slice(start, stop)
    if (observed && clip.length > 512) {
      start = Math.max(0, initial - 330)
      stop = Math.min(course.total, knots.at(-1)! + 330)
      clip = course.slice(start, stop)
    }
    const points: number[] = []
    for (let i = 0; i < clip.length; i++) {
      const c = clip[i]
      if (i && i < clip.length - 1 && distance(c, clip[i - 1]) < 0.7) continue
      points.push(Math.round((c[0] - item.coord[0]) * 1e6), Math.round((c[1] - item.coord[1]) * 1e6))
    }
    for (let i = 1; i < knots.length; i += 2) knots[i] = Math.round((knots[i] - start) * 10) / 10
    if (points.length >= 4 && points.length <= 1024)
      item.trace = { points, motion: knots, coast: pos.coast, origin: Math.round(start * 10) / 10 }
  }
  return item
}
// The TEC publishes vehicle positions. On its live map a missing report
// must not cause another bus to appear at the scheduled stop. Timetables,
// previews and rider guidance remain available when the signal drops.
export function mapVehicle(v: MovingService | undefined, preview = false) {
  return v?.line.operator === 'tec' && !preview && v.source !== 'gps' ? undefined : v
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
  if (v.trace?.coast) return a[1] + coastDistance(v.trace.coast, t)
  for (let i = 2; i < a.length; i += 2) {
    if (t > a[i]) continue
    return a[i - 1] + (a[i + 1] - a[i - 1]) * clamp((t - a[i - 2]) / (a[i] - a[i - 2]), 0, 1)
  }
  return a.at(-1)!
}
export function movingAt(v: MovingService, time: number) {
  const a = v.trace?.motion
  if (v.until != null && time > v.until) return false
  if (!a) return !!v.samples?.length
  const t = time - v.time
  if ((v.source === 'gps' || v.source === 'network') && !validObservation(v.source, v.time, time))
    return false
  if (v.trace?.coast)
    return t >= 0 && coastDistance(v.trace.coast, t + 0.25) > coastDistance(v.trace.coast, t)
  for (let i = 2; i < a.length; i += 2) if (t < a[i]) return t >= 0 && a[i - 1] !== a[i + 1]
  return false
}
export function displayedCoord(v: MovingService, now: number): Coord | undefined {
  const age = now - v.time
  if (
    (v.source === 'gps' || v.source === 'network'
      ? !validObservation(v.source, v.time, now)
      : age > 45) ||
    (v.until != null && now > v.until)
  )
    return
  if (age > 0 && v.trace && (v.trace.coast || v.trace.motion.length > 2))
    return traceOf(v)!.at(tracedOffset(v, now))
  if (age <= 0 || !v.samples?.length) return v.coord
  const i = Math.floor(age / stepSeconds)
  if (i >= v.samples.length) return v.samples.at(-1)
  const left = i * stepSeconds
  const length = Math.min(stepSeconds, (v.until ?? Infinity) - v.time - left)
  if (length <= 0) return v.samples[i]
  return mix(i > 0 ? v.samples[i - 1] : v.coord, v.samples[i], clamp((age - left) / length, 0, 1))
}
