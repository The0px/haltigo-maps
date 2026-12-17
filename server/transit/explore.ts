import type { Language } from '../../shared/i18n'
import { distance, normalize } from '../../shared/geo'
import { nowSeconds, today } from '../../shared/time'
import {
  tileCenter,
  forecastDelay,
  movingService,
  serviceProgress,
  type BoardResult,
  type LineResult,
  type Passage,
  type TripResult,
  type TripProgress,
  type TransitRequests,
  type AreaResult,
  type Mode,
  type MovingService,
  type SearchResult,
} from '../../shared/transit'
import {
  arr,
  scheduled,
  dep,
  head,
  info,
  lineInfo,
  matches,
  serves,
  station,
  platformStop,
  type Belgium,
  type Day,
  type Node,
  type Pattern,
  type Route,
  type Run,
  type Schedule,
} from './network'
import { canBoard } from './schema'
import { callTime } from './realtime'
import { validObservation } from '../../shared/vehicleMotion'
import { corridors } from './corridors'
import { stationWays } from './stationWays'
import { geometryFor, pathFor, reported } from './geometry'

function rank(n: string, q: string, words: string[]) {
  if (!q) return 0
  if (n === q) return 120
  if (n.startsWith(q + ' ')) return 100
  if (n.startsWith(q)) return 90
  if ((' ' + n).includes(' ' + q)) return 76
  if (n.includes(q)) return 60
  return words.length > 1 && words.every((w) => n.includes(w)) ? 48 : -1
}
const descriptors: Record<string, Mode> = {
  'metro leger': 'metro',
  'lichte metro': 'metro',
  'u bahn': 'metro',
  metro: 'metro',
  stadtbahn: 'metro',
  bus: 'bus',
  tram: 'tram',
  strassenbahn: 'tram',
  train: 'train',
  trein: 'train',
  zug: 'train',
}
function stopQuery(q: string) {
  for (const [text, mode] of Object.entries(descriptors)) {
    const label = q.startsWith(text + ' ')
      ? q.slice(text.length + 1)
      : q.endsWith(' ' + text)
        ? q.slice(0, -text.length - 1)
        : ''
    if (label) return { mode, label, words: label.split(' ') }
  }
}
export function publicStops(net: Belgium, input: TransitRequests['stops'][0], lang: Language) {
  if ('stop' in input) {
    const node = net.stops.get(input.stop)
    return node && serves(node, input) ? [station(node, lang)] : []
  }
  // The furthest tile corner in Belgium is 3.4 km from its centre.
  return net.nearby(tileCenter(input.tile), 6500, input).map(({ node }) => station(node, lang))
}
export function searchNetwork(
  net: Belgium,
  input: TransitRequests['search'][0],
  lang: Language,
): SearchResult {
  const q = normalize(input.query)
    .replace(/^(gare de |station van |gare d |bahnhof )/, '')
    .replace(/\bsaint(e)?\b/g, 'st$1')
  const words = q.split(' ')
  const query = stopQuery(q)
  const ranked: { node: Node; score: number }[] = []
  const lines: { route: Route; score: number }[] = []
  for (const n of net.stops.values()) {
    if (!serves(n, input)) continue
    let score = -1
    const preferred = query && n.stop.modes.includes(query.mode)
    for (const name of n.names) {
      score = Math.max(score, rank(name, q, words))
      if (n.stop.operator === 'tec' && q && name.endsWith(' ' + q)) score = Math.max(score, 110)
      if (preferred) {
        const typed = rank(name, query.label, query.words)
        if (typed >= 0) score = Math.max(score, typed + 20)
        if (name.endsWith(' ' + query.label)) score = Math.max(score, 134)
      }
    }
    if (score < 0) continue
    // A selected line breaks ties between namesakes. Other stops remain
    // valid endpoints for the walks at either end of a journey.
    if (input.preferredLine && !query && score >= 76 && serves(n, { line: input.preferredLine }))
      score += 32
    score += Math.min(16, Math.log2(1 + n.services.length) * 1.3)
    if (n.stop.modes.includes('train')) score += 7
    if (n.stop.modes.includes('metro')) score += 3
    if (input.near) score -= Math.log(1 + distance(input.near, n.stop.coord) / 200) * (q ? 2 : 9)
    ranked.push({ node: n, score })
  }
  if (!input.stopsOnly)
    for (const route of net.lines.values()) {
      if (!matches(route, input)) continue
      const exact = normalize(route.line.name) === q
      const score = exact ? 130 : rank(route.search, q, words)
      if (score < 0) continue
      lines.push({
        route,
        score: score + (route.line.mode === 'bus' ? 0 : 5) + (route.patterns.length > 2 ? 2 : 0),
      })
    }
  return {
    stops: ranked
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)
      .map((s) => station(s.node, lang)),
    lines: lines
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.route.line.name.localeCompare(b.route.line.name, 'fr', { numeric: true }),
      )
      .slice(0, 30)
      .map((s) => lineInfo(s.route, lang)),
  }
}
export function timetable(
  net: Belgium,
  node: Node,
  input: TransitRequests['board'][0],
  lang: Language,
): BoardResult {
  const { at } = input,
    until = at + 86400
  const days = node.agency.window(at, until)
  const routes = new Set<Route>()
  // New live boards opt in so older clients never receive a late bus
  // whose published departure is already in the past.
  const now = node.agency.rt?.now() ?? nowSeconds()
  const traffic = input.traffic && Math.abs(now - at) <= 60
  const all: { run: Run; index: number; time: ReturnType<typeof callTime>; expected: number }[] = []
  for (const { pattern: p, index: i } of node.services) {
    if (!matches(p.route, { mode: input.mode, operator: input.operator })) continue
    routes.add(p.route)
    if ((input.line && p.route.line.id !== input.line) || !canBoard(p, i)) continue
    for (const day of days) {
      for (let row = 0; row < p.data.length; row += p.width) {
        if (!scheduled(p, day, row)) continue
        const run = { pattern: p, day, row }
        const when = dep(run, i)
        if (when < at - 21600 || when > until + 3600) continue
        const time = callTime(run, i, true)
        if (!time.board && time.status !== 'skipped' && time.status !== 'cancelled') continue
        if (!traffic && time.road) delete time.road
        const expected = time.departure + (traffic ? forecastDelay(time, now) : 0)
        if (expected < at || expected > until) continue
        all.push({ run, index: i, time, expected })
      }
    }
  }
  const departures: Passage[] = []
  const ordered = all.sort(
    (a, b) =>
      a.expected - b.expected ||
      Math.abs(a.time.scheduled - a.time.departure) - Math.abs(b.time.scheduled - b.time.departure),
  )
  const seen = new Set<string>()
  let next: number | undefined
  let last: number | undefined
  for (const { run, index, time, expected } of ordered) {
    if (departures.length >= 32 && last != null && expected > last) {
      next = expected
      break
    }
    const service = info(run, lang)
    // STIB's estimates have no trip id. Never show the same reported
    // passage twice if two timetable rows were close to it.
    if (node.agency.id === 'stib' && time.status === 'updated') {
      const key = [service.line.id, service.destination, time.departure].join('/')
      if (seen.has(key)) continue
      seen.add(key)
    }
    last = expected
    departures.push({ ...service, index, ...time })
  }
  const nearby = net
    .nearby(node.stop.coord, 550)
    .filter(({ node: n }) => n !== node)
    .sort(
      (a, b) =>
        Number(b.node.agency !== node.agency) - Number(a.node.agency !== node.agency) ||
        a.metres - b.metres,
    )
  return {
    stop: { ...station(node, lang), id: input.stop, names: { fr: node.stop.name, ...node.stop.names } },
    departures,
    lines: [...routes]
      .map((route) => lineInfo(route, lang))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true })),
    nearby: nearby.slice(0, 8).map((s) => station(s.node, lang)),
    next,
    alerts: [],
    ...node.agency.rt?.status(lang, [...routes], node),
  }
}
export function lineView(route: Route, at: number, lang: Language): LineResult {
  const { agency } = route
  const days = agency.window(at, at + 86400 * 2)
  const selectedDay = today(at)
  const candidates = new Map<string, { run: Run; score: number; onDate: boolean }>()
  for (const p of route.patterns)
    for (const day of days) {
      for (let row = 0; row < p.data.length; row += p.width) {
        if (!scheduled(p, day, row)) continue
        const run = { pattern: p, row, day }
        const last = arr(run, p.nodes.length - 1)
        if (last < at || dep(run, 0) > at + 2 * 86400) continue
        const destination = head(p, lang)
        const score = p.nodes.length * 150 - Math.abs(dep(run, 0) - at)
        // A shorter, diverted STIB service can be the last one today.
        // Tomorrow's longer route is only a fallback for that destination.
        const onDate = agency.id === 'stib' && day.date <= selectedDay
        const prior = candidates.get(destination)
        if (!prior || (onDate !== prior.onDate ? onDate : score > prior.score))
          candidates.set(destination, { run, score, onDate })
      }
    }
  const variants = [...candidates.values()]
    .sort((a, b) => Number(b.onDate) - Number(a.onDate) || b.score - a.score)
    .slice(0, 6)
    .map(({ run }) => {
      const { ref, destination, day } = info(run, lang)
      const { path, schematic, gaps } = pathFor(run.pattern)
      return {
        ref,
        destination,
        day,
        stops: run.pattern.nodes.map((_, i) => platformStop(run.pattern, i, lang)),
        path,
        schematic,
        gaps,
      }
    })
  return { line: lineInfo(route, lang), variants, alerts: [], ...agency.rt?.status(lang, [route]) }
}
function tripGeometry(run: Run, lang: Language, now: number, preview = false): TripResult {
  const service = info(run, lang),
    p = run.pattern
  const { geometry, platforms, key } = geometryFor(run)
  const calls = p.nodes.map((_, i) => ({
    stop: platformStop(p, i, lang, platforms[i]),
    ...callTime(run, i, !preview),
  }))
  const issued =
    p.agency.id === 'sncb' && p.route.line.mode === 'train' && !preview
      ? p.agency.rt?.fresh('updates')
      : undefined
  const rail = issued
    ? (p.agency.rt?.prediction(run.day.date, p, run.row)?.rail ?? { issued, departures: [] })
    : undefined
  return {
    ...service,
    calls,
    ...geometry,
    platformKey: key,
    rail,
    vehicle: preview ? undefined : reported(run, service.ref, geometry, calls, now),
    alerts: [],
  }
}

export function viewTrip(run: Run, lang: Language, now = nowSeconds()): TripResult {
  const p = run.pattern
  return { ...tripGeometry(run, lang, now), ...p.agency.rt?.status(lang, [p.route], undefined, p) }
}

// Once a rider has the route, only the changing information is needed.
// Do not retransmit its complete shape and translated stop names at every poll.
export function tripProgress(trip: TripResult): TripProgress {
  const { ref, day, line, vehicle, time, alertsTime, alerts } = trip
  return {
    ref,
    day,
    line,
    vehicle,
    time,
    alertsTime,
    alerts,
    rail: trip.rail,
    platformKey: trip.platformKey,
    calls: trip.calls.map(({ stop, ...times }) => ({ stop: { id: stop.id }, ...times })),
  }
}
export function area(
  net: Belgium,
  input: TransitRequests['area'][0],
  lang: Language,
  now = nowSeconds(),
): AreaResult {
  const near = net.nearby(input.center, input.radius, input)
  const shown = near.slice(0, 32)
  const stops = shown.map((n) => station(n.node, lang))
  const seen = new Set<Pattern>()
  const active = new Map<Schedule, Day[]>()
  const nearby = new Map<Schedule, { routes: Set<Route>; stops: Set<number> }>()
  type Candidate = { run: Run; metres: number }
  const candidates: Candidate[] = []
  const observed: Candidate[] = []
  const liveRuns = new Set<string>()
  const keyOf = ({ pattern, day, row }: Run) =>
    pattern.agency.id + '/' + day.date + '/' + pattern.id + '/' + row
  const preview = input.at != null
  const brussels = !preview && net.agencies.find((a) => a.id === 'stib')?.rt?.fresh('positions')
  const reporting = brussels && validObservation('network', brussels, now)
  if (!preview)
    for (const agency of net.agencies) {
      if (!agency.rt || (input.operator && input.operator !== agency.id)) continue
      for (const entry of agency.rt.nearbyVehicles(input.center, input.radius, now)) {
        const { pattern, day, row } = entry.run
        if (!matches(pattern.route, input) || agency.rt.prediction(day.date, pattern, row)?.cancelled)
          continue
        observed.push(entry)
        liveRuns.add(keyOf(entry.run))
        let region = nearby.get(agency)
        if (!region) nearby.set(agency, (region = { routes: new Set(), stops: new Set() }))
        region.routes.add(pattern.route)
      }
    }
  for (const { node, metres } of near.slice(0, 90)) {
    let days = active.get(node.agency)
    if (!days) active.set(node.agency, (days = node.agency.window(now - 3600, now)))
    let region = nearby.get(node.agency)
    if (!region) nearby.set(node.agency, (region = { routes: new Set(), stops: new Set() }))
    region.stops.add(node.id)
    for (const { pattern: p, index: i } of node.services) {
      if (seen.has(p) || !matches(p.route, input)) continue
      region.routes.add(p.route)
      seen.add(p)
      if (!preview && p.agency.id === 'tec') continue
      for (const day of days)
        for (let row = 0; row < p.data.length; row += p.width) {
          if (!scheduled(p, day, row)) continue
          const run = { pattern: p, day, row }
          const t = dep(run, i)
          if (
            Math.abs(t - now) > 5400 ||
            dep(run, 0) > now + 300 ||
            arr(run, p.stops.length - 1) < now - 5400
          )
            continue
          const prediction = preview
            ? p.agency.rt?.prediction(day.date, p, row)
            : p.agency.rt?.displayTimes(day.date, p, row)
          if (prediction?.cancelled) continue
          const at = prediction?.calls[i]?.departure ?? t
          if (Math.abs(at - now) > Math.max(720, input.radius / 5)) continue
          if (liveRuns.size && liveRuns.has(keyOf(run))) continue
          candidates.push({
            run,
            metres: metres + Math.abs(at - now) * (p.route.line.mode === 'train' ? 20 : 5),
          })
        }
    }
  }
  const vehicles: MovingService[] = []
  const maximum = 80
  // Measured positions are independent of timetable candidates. Resolve
  // the closest first and do not rescan all service alerts for every pin.
  const add = (run: Run, measured: boolean) => {
    const trip = tripGeometry(run, lang, now, preview)
    const pos = serviceProgress(trip, now)
    if (!pos || (measured && pos.source !== 'gps') || distance(input.center, pos.coord) > input.radius)
      return
    // A STIB position has no trip ID. While the feed is current, showing
    // adjacent timetable slots as well would duplicate the same vehicle.
    // Riders can still open estimated trips from the board or a preview.
    if (reporting && trip.line.operator === 'stib' && pos.source !== 'network') return
    const vehicle = movingService(trip, now, pos)
    if (vehicle) vehicles.push(vehicle)
  }
  observed.sort((a, b) => a.metres - b.metres)
  const primary = maximum - 12
  for (const { run } of observed.slice(0, primary)) add(run, true)
  // Reserve candidates for every mode before filling the remaining places
  // by distance. Bus frequencies otherwise hide trains at large interchanges.
  const sorted = candidates.sort((a, b) => a.metres - b.metres)
  const counts = new Map<string, number>()
  const first: typeof candidates = [],
    rest: typeof candidates = []
  for (const candidate of sorted) {
    const { operator, mode } = candidate.run.pattern.route.line
    const family = operator + '/' + mode
    const n = counts.get(family) ?? 0
    counts.set(family, n + 1)
    if (n < 4) first.push(candidate)
    else if (rest.length < 120) rest.push(candidate)
  }
  // In a dense area reserve a few slots for other modes. Fill unused
  // places with actual observations before any more timetable guesses.
  const groups = new Set(vehicles.map((v) => v.line.operator + '/' + v.line.mode))
  const extra: typeof candidates = []
  for (const entry of first) {
    const { operator, mode } = entry.run.pattern.route.line
    const family = operator + '/' + mode
    if (groups.has(family)) {
      extra.push(entry)
      continue
    }
    if (vehicles.length >= maximum) break
    const before = vehicles.length
    add(entry.run, false)
    if (vehicles.length > before) groups.add(family)
  }
  for (const { run } of observed.slice(primary, maximum + 12)) {
    if (vehicles.length >= maximum) break
    add(run, true)
  }
  for (const { run } of [...extra, ...rest].slice(0, 128)) {
    if (vehicles.length >= maximum) break
    add(run, false)
  }
  const traffic = [...nearby].map(([agency, { routes, stops }]) => ({
    operator: agency.id,
    alerts: [],
    ...agency.rt?.status(lang, [...routes], stops),
  }))
  const tracks = input.tracks
    ? [
        ...stationWays(input.center, input.radius, input),
        ...corridors(seen, new Set(near.slice(0, 90).map((v) => v.node))),
      ]
    : undefined
  return { stops, vehicles, traffic, tracks }
}
