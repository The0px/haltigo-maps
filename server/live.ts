import type {
  Alert,
  Feed,
  Live,
  LiveStatus,
  Network,
  Observation,
  Polling,
  Update,
} from '../shared/types'
import { isoDay, startOfService } from '../shared/time'
import { retryDelay, tec } from './bmc'

type Numeric = number | string | { low: number; high: number }
type Descriptor = {
  tripId?: string
  routeId?: string
  startDate?: string
  scheduleRelationship?: number
}
type When = { time?: Numeric; delay?: number }
type Translation = { translation?: { text: string; language?: string }[] }
export type Entity = {
  id: string
  vehicle?: {
    timestamp?: Numeric
    trip?: Descriptor
    vehicle?: { id?: string }
    position?: { latitude: number; longitude: number; bearing?: number; speed?: number }
    congestionLevel?: number
    currentStatus?: number
    currentStopSequence?: number
    stopId?: string
  }
  tripUpdate?: {
    timestamp?: Numeric
    trip: Descriptor
    delay?: number
    stopTimeUpdate?: {
      stopSequence?: number
      stopId?: string
      scheduleRelationship?: number
      arrival?: When
      departure?: When
    }[]
  }
  alert?: {
    headerText?: Translation
    descriptionText?: Translation
    url?: Translation
    activePeriod?: { start?: Numeric; end?: Numeric }[]
    informedEntity?: {
      agencyId?: string
      routeId?: string
      routeType?: number
      stopId?: string
      trip?: Descriptor
    }[]
    effect?: number
  }
}
export interface Payload {
  header: { timestamp: Numeric }
  entity: Entity[]
}
export function numberValue(value?: Numeric) {
  if (value == null) return undefined
  const num = typeof value === 'object' ? (value.low >>> 0) + value.high * 4294967296 : Number(value)
  return Number.isFinite(num) ? num : undefined
}
export const translated = (value: Translation | undefined, code: string) =>
  value?.translation?.find((v) => v.language?.toLowerCase().split(/[-_]/)[0] === code)?.text
const translate = (t?: Translation) => translated(t, 'fr') || t?.translation?.[0]?.text || ''
const date = (d?: string) => (d ? isoDay(d) : undefined)
const distinct = (a: string[]) => [...new Set(a)].sort()

// The TEC JSON positions feed reports km/h. Both maps use metres per second.
export function tecSpeed(speed?: number) {
  return typeof speed === 'number' && speed >= 0 && speed <= 100 ? speed / 3.6 : undefined
}

// In some TEC snapshots a delay in seconds is added to the absolute time
// as minutes (08:00:08 for a 480 s delay). Require the exact signature
// against the matching service day and platform. Other absolute times win.
export function tecEventTime(event: When | undefined, scheduled?: number) {
  const absolute = numberValue(event?.time)
  const delay = event?.delay
  if (
    absolute &&
    scheduled != null &&
    delay &&
    Math.abs(delay) < 21600 &&
    delay % 60 === 0 &&
    (absolute - scheduled) * 60 === delay
  )
    return scheduled + delay
  return absolute
}

// A vehicle can be assigned its next trip while the last report for its
// incoming trip is still present in the same snapshot. Only an explicit
// fleet identifier is evidence of identity. Never merge by route or distance.
export function distinctVehicles(feed: Payload) {
  const identified = new Map<string, { entity: Entity; time: number }>()
  const unassigned: Entity[] = []
  const published = numberValue(feed.header.timestamp) ?? 0
  for (const entity of feed.entity) {
    const v = entity.vehicle
    const point = v?.position
    if (
      !v ||
      !point ||
      !(point.longitude > 2 && point.longitude < 7 && point.latitude > 49 && point.latitude < 52) ||
      [3, 7].includes(v.trip?.scheduleRelationship ?? 0)
    )
      continue
    const time = numberValue(v.timestamp) || published
    const key = v.vehicle?.id?.trim()
    if (!key || /^(0+|-1|unknown|null|n\/?a)$/i.test(key)) {
      unassigned.push(entity)
      continue
    }
    if (time > published + 15) continue
    const last = identified.get(key)
    if (
      !last ||
      time > last.time ||
      (time === last.time && (v.trip?.tripId ?? '') > (last.entity.vehicle?.trip?.tripId ?? ''))
    ) {
      identified.set(key, { entity, time })
    }
  }
  return unassigned.concat(Array.from(identified.values(), (v) => v.entity))
}

export function confirmedSegment(
  seq: number | undefined,
  stop: string | undefined,
  ids: string[],
  sequences: number[],
) {
  if (!stop || seq == null) return
  const i = ids.indexOf(stop)
  if (i <= 0 || ids.lastIndexOf(stop) !== i) return
  if (seq === sequences[i] || (seq === i && sequences[i] === i + 1)) return i
}

export function createDecoder(network: Network) {
  const trips = new Map(
    network.trips.map((t) => [t.id, { trip: t, pattern: network.patterns[t.pattern] }]),
  )
  const route = (r?: string) => r && (network.routes[r] || network.routes['gr:tec:' + r])
  const getLine = (t?: Descriptor) =>
    route(t?.routeId) || (t?.tripId ? trips.get(t.tripId)?.pattern.line : undefined)
  function segmentEnd(v: NonNullable<Entity['vehicle']>, line: string) {
    const pattern = v.trip?.tripId ? trips.get(v.trip.tripId)?.pattern : undefined
    const seq = v.currentStopSequence
    if (
      !pattern ||
      pattern.line !== line ||
      seq == null ||
      !v.stopId ||
      (v.currentStatus != null && v.currentStatus !== 0 && v.currentStatus !== 2)
    )
      return
    // Some TEC vehicle reports count from zero while the published trips count
    // from one. Never shift a sequence without confirming the actual platform.
    return confirmedSegment(seq, v.stopId, pattern.stops, pattern.sequences)
  }
  let lastStopped = new Map<string, number>()
  function vehicles(payload: Payload): Observation[] {
    const stopped = new Map<string, number>()
    const items: Observation[] = []
    for (const { vehicle: v, id } of distinctVehicles(payload)) {
      const line = getLine(v?.trip)
      const pos = v?.position
      if (
        !line ||
        !v ||
        !pos ||
        !(pos.longitude > 2 && pos.longitude < 7 && pos.latitude > 49 && pos.latitude < 52)
      )
        continue
      const time = numberValue(v.timestamp) || numberValue(payload.header.timestamp)!
      let unchangedSince: number | undefined
      if (pos.speed === 0 && pos.bearing === 0 && v.currentStatus !== 1) {
        const key = [v.vehicle?.id || id, v.trip?.tripId, pos.longitude, pos.latitude].join('/')
        unchangedSince = Math.min(time, lastStopped.get(key) ?? time)
        stopped.set(key, unchangedSince)
      }
      items.push({
        id: v.vehicle?.id || id,
        line,
        trip: v.trip?.tripId ?? '',
        date: date(v.trip?.startDate),
        coord: [pos.longitude, pos.latitude],
        time,
        unchangedSince,
        bearing: pos.bearing,
        speed: tecSpeed(pos.speed),
        stop: v.stopId,
        status: v.currentStatus,
        segmentEnd: segmentEnd(v, line),
      })
    }
    lastStopped = stopped
    return items
  }
  function updates(payload: Payload): Update[] {
    const items = new Map<string, Update>()
    for (const { tripUpdate: u } of payload.entity) {
      const trip = u?.trip
      if (!trip?.tripId || !u || !getLine(trip)) continue
      const key = trip.tripId + '/' + trip.startDate
      const cancelled = trip.scheduleRelationship === 3 || trip.scheduleRelationship === 7
      if (items.get(key)?.cancelled) continue
      const day = date(trip.startDate)
      const match = trips.get(trip.tripId)
      const start =
        match && day && network.calendar[day]?.includes(match.trip.service)
          ? startOfService(day)
          : undefined
      items.set(key, {
        trip: trip.tripId,
        date: day,
        cancelled,
        delay: u.delay,
        stops: (u.stopTimeUpdate ?? []).map((s) => {
          let arrival: number | undefined, departure: number | undefined
          if (match && start != null && s.stopId) {
            const { pattern, trip: run } = match
            const i =
              s.stopSequence == null
                ? pattern.stops.indexOf(s.stopId)
                : pattern.sequences.indexOf(s.stopSequence)
            if (
              i >= 0 &&
              pattern.stops[i] === s.stopId &&
              (s.stopSequence != null || pattern.stops.lastIndexOf(s.stopId) === i)
            ) {
              arrival = start + (run.arrivals ?? run.departures)[i]
              departure = start + run.departures[i]
            }
          }
          return {
            seq: s.stopSequence,
            stop: s.stopId,
            state: s.scheduleRelationship,
            arrival: tecEventTime(s.arrival, arrival),
            departure: tecEventTime(s.departure, departure),
            delay: s.departure?.delay ?? s.arrival?.delay,
          }
        }),
      })
    }
    return [...items.values()]
  }
  function alerts(payload: Payload): Alert[] {
    const items = new Map<string, Alert>()
    for (const { alert: a, id } of payload.entity) {
      if (!a) continue
      const lines: string[] = [],
        stations: string[] = []
      const affected: Alert['trips'] = []
      for (const e of a.informedEntity ?? []) {
        const line = route(e.routeId) || getLine(e.trip)
        const s = e.stopId && (network.platforms[e.stopId]?.station || network.stations[e.stopId]?.id)
        const all =
          !e.routeId &&
          !e.trip &&
          !e.stopId &&
          (e.routeType === 1 || (e.routeType == null && e.agencyId === 'tec'))
        if (!line && !s && !all) continue
        if (line) lines.push(line)
        if (s) {
          stations.push(s)
          if (!line) lines.push(...network.stations[s].lines)
        }
        if (all) lines.push(...Object.values(network.routes))
        if (e.trip?.tripId) affected.push({ id: e.trip.tripId, date: date(e.trip.startDate) })
      }
      if (!lines.length) continue
      const link = translate(a.url)
      const item: Alert = {
        id,
        lines: distinct(lines),
        stations: distinct(stations),
        trips: affected,
        title: translate(a.headerText) || 'Information TEC',
        detail: translate(a.descriptionText),
        link: /^https:\/\/(?:www\.)?letec\.be\//i.test(link) ? link : undefined,
        cancelled: a.effect === 1,
        periods: (a.activePeriod ?? []).map((p) => ({
          start: numberValue(p.start),
          end: numberValue(p.end),
        })),
      }
      for (const code of ['nl', 'de', 'en'] as const) {
        const title = translated(a.headerText, code)
        const detail = translated(a.descriptionText, code)
        if (title || detail) (item.translations ??= {})[code] = { title, detail }
      }
      const key = JSON.stringify([
        item.lines,
        item.stations,
        item.trips,
        item.title,
        item.detail,
        item.translations,
        item.periods,
      ])
      items.set(key, item)
    }
    return [...items.values()]
  }
  return { vehicles, updates, alerts }
}

function feed<T>(
  source: typeof tec,
  resource: Parameters<typeof tec.request>[0],
  decode: (payload: Payload) => T[],
  interval: 'positions' | 'updates' | 'alerts',
  observe?: Observer,
) {
  let last: Feed<T> = { timestamp: 0, items: [] }
  let etag: string | undefined
  let checked = -Infinity
  let retryAt = 0
  let pending: Promise<Feed<T>> | undefined
  function due(plan: Polling) {
    return Math.max(retryAt, checked + plan[interval] * 1000)
  }
  async function request() {
    checked = source.now()
    try {
      const r = await source.request(resource, etag)
      if (r.status === 304 && last.timestamp) {
        if (last.error) last = { timestamp: last.timestamp, items: last.items }
        return last
      }
      if (!r.ok) {
        const now = source.now()
        retryAt = now + retryDelay(r, now)
        return (last = {
          ...last,
          error: r.status === 429 ? 'quota' : [401, 403].includes(r.status) ? 'access' : 'network',
        })
      }
      const bytes = observe ? await r.bytes() : undefined
      const payload = (bytes ? JSON.parse(new TextDecoder().decode(bytes)) : await r.json()) as Payload
      const timestamp = numberValue(payload.header.timestamp)
      if (!timestamp || timestamp < last.timestamp || !Array.isArray(payload.entity))
        throw new Error('Données GTFS-RT invalides')
      const tag = r.headers.get('etag') ?? undefined
      if (timestamp !== last.timestamp || tag !== etag || last.error) {
        last = { timestamp, items: decode(payload) }
        if (bytes) observe?.(interval, bytes)
        etag = tag
      }
    } catch {
      retryAt = source.now() + 15_000
      last = { ...last, error: 'network' }
    }
    return last
  }
  function read(plan: Polling) {
    if (pending) return pending
    if (source.now() < due(plan)) return last
    pending = request().finally(() => {
      pending = undefined
    })
    return pending
  }
  return { read, due }
}

type Observer = (kind: 'positions' | 'updates' | 'alerts', value: Uint8Array) => void
export function liveService(network: Network, source = tec, observe?: Observer) {
  const decoder = createDecoder(network)
  const positions = feed(source, 'vehicle-position', decoder.vehicles, 'positions', observe)
  const trips = feed(source, 'trip-update', decoder.updates, 'updates', observe)
  const alerts = feed(source, 'alert', decoder.alerts, 'alerts', observe)
  let previous: Live | undefined
  let revision = ''
  const readLive = async (): Promise<Live & LiveStatus> => {
    const plan = source.status()
    const [v, t, a] = await Promise.all([positions.read(plan), trips.read(plan), alerts.read(plan)])
    if (v !== previous?.vehicles || t !== previous.updates || a !== previous.alerts) {
      previous = { vehicles: v, updates: t, alerts: a, standard: source.standard }
      revision = crypto.randomUUID()
    }
    const polling = source.status()
    // Group nearly simultaneous deadlines even when network latency shifts the five-second cycle.
    const positionDue = positions.due(polling)
    const earliest = Math.min(positionDue, trips.due(polling), alerts.due(polling))
    const due = positionDue - earliest < 1500 ? positionDue : earliest
    const nextPollMs = Math.max(500, Math.min(60_000, due - source.now()))
    return { ...previous, published: network.published, revision, nextPollMs, polling }
  }
  // A multi-megabyte trip update or alert feed should not delay a position.
  // All readers still share the same requests, cache and rolling quota.
  async function map() {
    const plan = source.status()
    const fixes = positions.read(plan)
    void Promise.all([trips.read(plan), alerts.read(plan)]).catch(() => {})
    await fixes
  }
  return Object.assign(readLive, { map })
}

export function liveReply(data: Live & LiveStatus, revision: string | null) {
  if (revision !== data.revision) return data
  const { published, nextPollMs, polling } = data
  return { published, nextPollMs, polling, revision }
}
