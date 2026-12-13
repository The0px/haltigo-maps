import type { Alert, Feed, Live, Network, Observation, Update } from '../shared/types'
import { isoDay, nowSeconds } from '../shared/time'
import { standard, tecFetch } from './bmc'

type Numeric = number | string | { low: number; high: number }
type Descriptor = {
  tripId?: string
  routeId?: string
  startDate?: string
  scheduleRelationship?: number
}
type When = { time?: Numeric; delay?: number }
type Translation = { translation?: { text: string; language?: string }[] }
type Entity = {
  id: string
  vehicle?: {
    timestamp?: Numeric
    trip?: Descriptor
    vehicle?: { id?: string }
    position?: { latitude: number; longitude: number; bearing?: number; speed?: number }
    currentStatus?: number
    stopId?: string
  }
  tripUpdate?: {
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
interface Payload {
  header: { timestamp: Numeric }
  entity: Entity[]
}
function numberValue(value?: Numeric) {
  if (value == null) return undefined
  const num = typeof value === 'object' ? (value.low >>> 0) + value.high * 4294967296 : Number(value)
  return Number.isFinite(num) ? num : undefined
}
const translate = (t?: Translation) =>
  t?.translation?.find((v) => v.language?.startsWith('fr'))?.text || t?.translation?.[0]?.text || ''
const date = (d?: string) => (d ? isoDay(d) : undefined)
const distinct = (a: string[]) => [...new Set(a)].sort()

export function createDecoder(network: Network) {
  const trips = new Map(network.trips.map((t) => [t.id, network.patterns[t.pattern].line]))
  const route = (r?: string) => r && (network.routes[r] || network.routes['gr:tec:' + r])
  const getLine = (t?: Descriptor) => route(t?.routeId) || (t?.tripId ? trips.get(t.tripId) : undefined)
  let lastStopped = new Map<string, number>()
  function vehicles(payload: Payload): Observation[] {
    const stopped = new Map<string, number>()
    const items: Observation[] = []
    for (const { vehicle: v, id } of payload.entity) {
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
        // The TEC JSON feed reports km/h. Only the renderer uses this speed, in m/s.
        speed:
          typeof pos.speed === 'number' && pos.speed >= 0 && pos.speed <= 100
            ? pos.speed / 3.6
            : undefined,
        stop: v.stopId,
        status: v.currentStatus,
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
      items.set(key, {
        trip: trip.tripId,
        date: date(trip.startDate),
        cancelled,
        delay: u.delay,
        stops: (u.stopTimeUpdate ?? []).map((s) => ({
          seq: s.stopSequence,
          stop: s.stopId,
          state: s.scheduleRelationship,
          arrival: numberValue(s.arrival?.time),
          departure: numberValue(s.departure?.time),
          delay: s.departure?.delay ?? s.arrival?.delay,
        })),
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
      const key = JSON.stringify([
        item.lines,
        item.stations,
        item.trips,
        item.title,
        item.detail,
        item.periods,
      ])
      items.set(key, item)
    }
    return [...items.values()]
  }
  return { vehicles, updates, alerts }
}

function feed<T>(
  resource: Parameters<typeof tecFetch>[0],
  decode: (payload: Payload) => T[],
  interval: number,
) {
  let last: Feed<T> = { timestamp: 0, items: [] }
  let next = 0
  let pending: Promise<Feed<T>> | undefined
  async function request() {
    const now = nowSeconds()
    next = now + interval
    try {
      const r = await tecFetch(resource)
      if (!r.ok) {
        next = now + Math.max(interval, Number(r.headers.get('retry-after')) || 60)
        if (r.status === 401 || r.status === 403) next = now + 900
        return (last = {
          ...last,
          error: r.status === 429 ? 'quota' : [401, 403].includes(r.status) ? 'access' : 'network',
        })
      }
      const payload = (await r.json()) as Payload
      const timestamp = numberValue(payload.header.timestamp)
      if (!timestamp || !Array.isArray(payload.entity)) throw new Error('Données GTFS-RT invalides')
      last = { timestamp, items: decode(payload) }
    } catch {
      last = { ...last, error: 'network' }
    }
    return last
  }
  return () => {
    if (pending) return pending
    if (nowSeconds() < next) return Promise.resolve(last)
    pending = request().finally(() => {
      pending = undefined
    })
    return pending
  }
}

export function liveService(network: Network) {
  const decoder = createDecoder(network)
  const positions = feed('vehicle-position', decoder.vehicles, standard ? 19 : 2400)
  const trips = feed('trip-update', decoder.updates, standard ? 29 : 2400)
  const alerts = feed('alert', decoder.alerts, standard ? 89 : 3600)
  return async (): Promise<Live> => {
    const [v, t, a] = await Promise.all([positions(), trips(), alerts()])
    return { vehicles: v, updates: t, alerts: a, standard }
  }
}
