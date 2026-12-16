import type { Language } from '../../shared/i18n'
import type { Disruption, Realtime, ServiceTime, VehiclePoint } from '../../shared/transit'
import { movementEvidence, validObservation } from '../../shared/vehicleMotion'
import { distance, normalize } from '../../shared/geo'
import type { Coord } from '../../shared/types'
import { isoDay, nowSeconds, today } from '../../shared/time'
import { distinctVehicles, numberValue, tecSpeed, translated, type Entity, type Payload } from '../live'
import { tec, retryDelay } from '../bmc'
import { arr, dep, type Node, type Pattern, type Route, type Run, type Schedule } from './network'
import { RoadTraffic } from './roadTraffic'
import { canBoard, canExit, feeds, type Names } from './schema'

export type Channel = 'positions' | 'updates' | 'alerts'
type Change = {
  arrival?: number
  departure?: number
  platform?: string
  alternative?: number
  skipped?: boolean
  estimated?: boolean
}
type Prediction = {
  date?: string
  cancelled: boolean
  calls: Change[]
  rail?: { issued: number; departures: number[] }
}
const withdrawn: Prediction = { cancelled: true, calls: [] }
type Notice = { routes: Set<string>; stops: Set<number>; title: Names; body: Names }
type Waiting = { destination: string; arrival: number }
type Position = { toward: string; point: string; distance: number; speed?: number }
type Report = VehiclePoint & {
  measured?: boolean
  congestion?: number
  unit?: string
  stopId?: string
  sequence?: number
  previousStop?: Coord
  stopped?: boolean
}
type StibPayload = { results: Record<string, string>[] }
const channels = {
  positions: 'vehicle-position',
  updates: 'trip-update',
  alerts: 'alert',
} as const
const brussels = {
  positions: 'VehiclePositions',
  updates: 'WaitingTimes',
  alerts: 'TravellersInformation',
} as const
function parse<T>(v: string) {
  try {
    const a = JSON.parse(v)
    return Array.isArray(a) ? (a as T[]) : []
  } catch {
    return []
  }
}
function name(t: Names, lang: Language) {
  return t[lang] || t.fr || t.nl || t.de || ''
}
function text(t: NonNullable<Entity['alert']>['headerText']): Names {
  return {
    fr: translated(t, 'fr') || t?.translation?.[0]?.text,
    nl: translated(t, 'nl'),
    de: translated(t, 'de'),
  }
}
// Permanent bay letters can be missing from the live feed. A temporary
// Z stop has a different location and cannot inherit the original's times.
function point(key: string) {
  return key.replace(/[a-z]$/i, '').padStart(4, '0') + (/z$/i.test(key) ? 'Z' : '')
}
function key(p: Pattern, i: number) {
  return p.route.line.name + '/' + point(p.agency.book.platforms[p.stops[i]].id)
}

// Missing predictions are not evidence of an on-time train. Bridge a gap
// between known calls in schedule-time space. A missing last prediction
// keeps the last known delay as an estimate until the bulletin expires.
// The inferred calls remain distinct from the operator's own estimates.
export function bridgeRailGaps(
  calls: Change[],
  size: number,
  scheduled: (index: number) => [number, number],
) {
  let previous = -1
  for (let i = 0; i <= size; i++) {
    if (i < size && (calls[i]?.skipped || calls[i]?.arrival == null)) continue
    if (previous >= 0 && i - previous > 1) {
      const left = calls[previous].departure!
      const start = scheduled(previous)[1]
      const right = i < size ? calls[i].arrival! : Infinity
      const end = i < size ? scheduled(i)[0] : Infinity
      if ((left > start || (i < size && right > end)) && right >= left && end > start) {
        const map = (t: number) =>
          Number.isFinite(right)
            ? Math.round(left + (right - left) * Math.min(1, Math.max(0, (t - start) / (end - start))))
            : t + left - start
        for (let j = previous + 1; j < i; j++) {
          if (calls[j]?.skipped) continue
          const [a, d] = scheduled(j)
          if (map(a) !== a || map(d) !== d)
            calls[j] = { ...calls[j], arrival: map(a), departure: map(d), estimated: true }
        }
      }
    }
    previous = i
  }
}

export function updateTimes(
  p: Pattern,
  row: number,
  update: NonNullable<Entity['tripUpdate']>,
  published?: number,
): Prediction {
  const stops = p.agency.book.platforms
  const calls: Change[] = []
  const train = p.agency.id === 'sncb' && p.route.line.mode === 'train'
  const departures: number[] = []
  const cancelled = [3, 7].includes(update.trip.scheduleRelationship ?? 0)
  const date = update.trip.startDate ? isoDay(update.trip.startDate) : undefined
  for (const u of update.stopTimeUpdate ?? []) {
    let i = u.stopSequence == null ? -1 : p.sequences.indexOf(u.stopSequence)
    const platform = u.stopId ? p.agency.platforms.get(u.stopId) : undefined
    if (u.stopId && (i < 0 || u.stopId !== stops[p.stops[i]].id)) {
      if (platform == null) continue
      // A changed rail platform can refer to the same parent station.
      if (i < 0 || stops[platform].station !== p.nodes[i].id) {
        const pos = p.stops.indexOf(platform)
        if (pos < 0 || pos !== p.stops.lastIndexOf(platform)) continue
        i = pos
      }
    }
    if (i < 0) continue
    if (u.scheduleRelationship === 2) {
      calls[i] = {}
      continue
    }
    const when = (value: typeof u.arrival, scheduled: number) => {
      const absolute = numberValue(value?.time)
      return absolute && Math.abs(absolute - scheduled) < 21600
        ? absolute
        : typeof value?.delay === 'number' && Math.abs(value.delay) < 21600
          ? scheduled + value.delay
          : undefined
    }
    const start = date ? p.agency.day(date)?.start : undefined
    if (start == null) continue
    const at = start + p.data[row + i * 2 + 1],
      leave = start + p.data[row + i * 2 + 2]
    const arrival = when(u.arrival, at),
      departure = when(u.departure, leave)
    const offset = departure != null ? departure - leave : arrival != null ? arrival - at : undefined
    if (train && departure != null && u.scheduleRelationship !== 1) departures.push(i)
    calls[i] = {
      ...(train &&
      platform != null &&
      platform !== p.stops[i] &&
      stops[platform].station === p.nodes[i].id
        ? { alternative: platform }
        : {}),
      arrival: arrival ?? (offset != null ? at + offset : undefined),
      departure: departure ?? (offset != null ? leave + offset : undefined),
      skipped: u.scheduleRelationship === 1,
      platform: platform != null ? stops[platform].label : undefined,
    }
  }
  if (date) {
    const start = p.agency.day(date)?.start
    if (start != null) {
      let delay = update.delay
      for (let i = 0; i < p.stops.length; i++) {
        const at = start + p.data[row + 1 + 2 * i],
          scheduled = start + p.data[row + 2 + 2 * i]
        if (calls[i]) {
          if (!calls[i].skipped)
            delay = calls[i].departure == null ? undefined : calls[i].departure! - scheduled
        } else if (delay != null && Math.abs(delay) < 21600)
          calls[i] = {
            arrival: at + delay,
            departure: scheduled + delay,
            ...(train && delay !== 0 ? { estimated: true } : {}),
          }
      }
      if (train && !cancelled)
        bridgeRailGaps(calls, p.stops.length, (i) => [
          start + p.data[row + 1 + 2 * i],
          start + p.data[row + 2 + 2 * i],
        ])
    }
  }
  const timestamp = numberValue(update.timestamp)
  const issued = timestamp && published && timestamp <= published + 15 ? timestamp : published
  return { date, cancelled, calls, ...(train && issued ? { rail: { issued, departures } } : {}) }
}
export class RealtimeFeed {
  readonly received: Partial<Record<Channel, number>> = {}
  private updates = new Map<string, Map<number, Map<number, Prediction>>>()
  // A temporary gap must not send a delayed train kilometres ahead. Reuse
  // only times (no observations, platform changes or service decisions)
  // for a short display estimate. The router still needs a fresh update.
  private railTimes = new Map<string, { until: number; prediction: Prediction }>()
  readonly roads = new RoadTraffic()
  private vehicles = new Map<string, Report>()
  private uncertain = new Map<string, Report>()
  private notices: Notice[] = []
  private cancelled = new Map<string, Map<Pattern, Set<number>>>()
  private waiting = new Map<string, Waiting[]>()
  private positions = new Map<string, Position[]>()
  private pending: Partial<Record<Channel, Promise<void>>> = {}
  private retry: Partial<Record<Channel, number>> = {}
  private etags: Partial<Record<Channel, string>> = {}
  constructor(
    readonly agency: Schedule,
    private source = tec,
    readonly now = nowSeconds,
  ) {
    agency.rt = this
  }
  private async load(kind: Channel) {
    const stib = this.agency.id === 'stib'
    const response = await this.source.request(
      stib ? brussels[kind] : channels[kind],
      this.etags[kind],
      feeds[this.agency.id],
    )
    if (response.status === 304) return
    if (!response.ok) {
      this.retry[kind] = this.now() + retryDelay(response, this.now() * 1000) / 1000
      await response.body?.cancel()
      return
    }
    const payload = (await response.json()) as Payload | StibPayload
    const stamp = Date.parse(response.headers.get('last-modified') ?? '')
    if (stib)
      this.stib(
        kind,
        payload as StibPayload,
        Number.isFinite(stamp) ? Math.floor(stamp / 1000) : this.now(),
      )
    else this.gtfs(kind, payload as Payload)
    this.etags[kind] = response.headers.get('etag') ?? undefined
  }
  async refresh(focused = false) {
    if (this.agency.id === 'tec') return
    const plan = this.source.status()
    const list: Channel[] = ['updates', 'alerts']
    if (this.agency.id === 'stib') list.push('positions')
    // Only for the networks being viewed. Reserve every attempt under the
    // same rolling subscription budget as the Charleroi data.
    await Promise.all(
      list.map((kind) => {
        if (this.pending[kind]) return this.pending[kind]
        if (this.now() < (this.retry[kind] ?? 0) || plan.paused) return
        const gap =
          kind === 'updates' && this.agency.id === 'sncb' && plan.updates > 240
            ? 240
            : kind === 'alerts'
              ? Math.max(plan.alerts, 240)
              : focused && this.agency.id === 'sncb' && plan.updates === 30
                ? 15
                : Math.max(plan.updates, 30)
        this.retry[kind] = this.now() + gap
        return (this.pending[kind] = this.load(kind)
          .catch(() => {})
          .finally(() => {
            delete this.pending[kind]
          }))
      }),
    )
  }
  fresh(kind: Channel) {
    const t = this.received[kind]
    if (
      t &&
      t <= this.now() + 45 &&
      this.now() - t < { positions: 100, updates: 300, alerts: 1800 }[kind]
    )
      return t
  }
  gtfs(kind: Channel, feed: Payload) {
    const t = numberValue(feed.header.timestamp)
    if (!t || t > this.now() + 45 || !Array.isArray(feed.entity) || t <= (this.received[kind] ?? 0))
      return
    if (kind === 'positions') {
      const positions = new Map<string, Report>()
      const uncertain = new Map<string, Report>()
      for (const { vehicle: v } of distinctVehicles(feed)) {
        const x = v?.position?.longitude,
          y = v?.position?.latitude
        if (
          !v?.trip?.tripId ||
          !x ||
          !y ||
          !Number.isFinite(x + y) ||
          x < 2 ||
          x > 7 ||
          y < 49 ||
          y > 52 ||
          [3, 7].includes(v.trip.scheduleRelationship ?? 0)
        )
          continue
        const time = numberValue(v.timestamp) || t
        const ref = v.trip.tripId
        const day = v.trip.startDate ? isoDay(v.trip.startDate) : undefined
        if (time > t + 15 || t - time >= 100 || time <= (positions.get(ref)?.time ?? 0)) continue
        const last = this.vehicles.get(ref)
        if (last && last.day === day && time <= last.time) {
          positions.set(ref, last)
          continue
        }
        const coord: Coord = [x, y]
        const speed = tecSpeed(v.position?.speed)
        const stopped = v.currentStatus === 1
        const current: Report = {
          coord,
          time,
          day,
          speed: stopped ? 0 : speed,
          stopped,
          bearing: v.position?.bearing,
          stopId: v.stopId,
          sequence: v.currentStopSequence,
          measured: !!numberValue(v.timestamp),
          congestion: v.congestionLevel,
          unit: v.vehicle?.id,
          source: 'gps',
        }
        const { jump, unchangedSince, previousStop } = movementEvidence(
          last?.day === day ? last : undefined,
          current,
          stopped,
        )
        if (jump) {
          const check = this.uncertain.get(ref)
          // Quarantine an isolated GPS spike. Two consistent reports after a
          // dropout can re-establish the vehicle without traversing the gap.
          if (
            !check ||
            check.day !== day ||
            check.time >= time ||
            movementEvidence(check, current, false).jump
          ) {
            uncertain.set(ref, current)
            if (last) positions.set(ref, last)
            continue
          }
        }
        if (unchangedSince != null) {
          current.unchangedSince = unchangedSince
          if (time - unchangedSince > 2) current.speed = 0
        }
        if (previousStop) current.previousStop = previousStop
        positions.set(ref, current)
      }
      this.uncertain = uncertain
      this.vehicles = positions
      this.roads.observe(this.agency, positions, this.now())
    } else if (kind === 'updates') {
      this.updates.clear()
      for (const [id, value] of this.railTimes) {
        if (value.until <= this.now()) this.railTimes.delete(id)
      }
      for (const { tripUpdate: u } of feed.entity) {
        if (!u?.trip?.tripId) continue
        const id = this.agency.lookup.get(u.trip.tripId)
        if (!id) continue
        const date = u.trip.startDate ? isoDay(u.trip.startDate) : today(t)
        const services = this.updates.get(date) ?? new Map<number, Map<number, Prediction>>()
        const rows = services.get(id.p) ?? new Map<number, Prediction>()
        if (rows.get(id.idx)?.cancelled) continue
        const change = u.trip.startDate ? u : { ...u, trip: { ...u.trip, startDate: date } }
        const prediction = updateTimes(this.agency.patterns[id.p], id.idx, change, t)
        if (prediction.rail && t - prediction.rail.issued > 300 && !prediction.cancelled) continue
        if (prediction.rail) {
          const key = date + '/' + id.p + '/' + id.idx
          const pattern = this.agency.patterns[id.p]
          const start = this.agency.day(date)?.start
          this.railTimes.delete(key)
          if (
            start != null &&
            !prediction.cancelled &&
            !prediction.calls.some((call) => call.skipped) &&
            prediction.calls.some(
              (call, i) =>
                call.departure != null &&
                call.departure - start - pattern.data[id.idx + 2 * i + 2] >= 60,
            )
          ) {
            this.railTimes.set(key, {
              until: prediction.rail.issued + 600,
              prediction: {
                date,
                cancelled: false,
                calls: prediction.calls.map(({ arrival, departure }) =>
                  arrival != null && departure != null ? { arrival, departure, estimated: true } : {},
                ),
              },
            })
          }
        }
        rows.set(id.idx, prediction)
        services.set(id.p, rows)
        this.updates.set(date, services)
      }
    } else {
      this.notices = []
      this.cancelled.clear()
      for (const { alert: a } of feed.entity) {
        if (!a) continue
        const routes = new Set<string>(),
          stops = new Set<number>()
        const valid = (from: number, until: number) =>
          !a.activePeriod?.length ||
          a.activePeriod.some(
            (period) =>
              (numberValue(period.start) ?? 0) <= until && (numberValue(period.end) ?? Infinity) >= from,
          )
        for (const e of a.informedEntity ?? []) {
          // A cancellation can be announced solely as a service alert. It
          // affects one dated trip, never the entire route in the selector.
          if (e.trip?.tripId) {
            if (!e.stopId && (a.effect === 1 || [3, 7].includes(e.trip.scheduleRelationship ?? 0))) {
              const day = e.trip.startDate ? isoDay(e.trip.startDate) : today(t)
              const run = this.agency.find(e.trip.tripId, day)
              if (run && valid(dep(run, 0), arr(run, run.pattern.nodes.length - 1))) {
                const service = this.cancelled.get(day) ?? new Map<Pattern, Set<number>>()
                const rows = service.get(run.pattern) ?? new Set<number>()
                rows.add(run.row)
                service.set(run.pattern, rows)
                this.cancelled.set(day, service)
              }
              continue
            }
          }
          const id = e.routeId || e.trip?.routeId
          if (id) routes.add(id)
          const stop = e.stopId && this.agency.platforms.get(e.stopId)
          if (typeof stop === 'number') stops.add(this.agency.book.platforms[stop].station)
        }
        if (!valid(t, t)) continue
        if (!stops.size && !routes.size && a.informedEntity?.some((e) => e.trip?.tripId || e.stopId))
          continue
        const title = text(a.headerText)
        // SNCB supplies agency-wide selectors even for an incident limited to
        // two stations. Use only explicit station names from its headline.
        if (this.agency.id === 'sncb' && !routes.size && !stops.size) {
          for (const entry of Object.values(title))
            for (const part of (entry ?? '').split(/\s+[-–—]\s+|\s*:\s*/)) {
              const index = this.agency.railNames.get(normalize(part))
              if (index != null) stops.add(index)
            }
        }
        this.notices.push({ routes, stops, title, body: text(a.descriptionText) })
      }
      this.notices.sort(
        (a, b) => Number(!a.stops.size && !a.routes.size) - Number(!b.stops.size && !b.routes.size),
      )
    }
    this.received[kind] = t
  }
  stib(kind: Channel, feed: StibPayload, time: number) {
    if (!Array.isArray(feed.results) || time > this.now() + 45 || time <= (this.received[kind] ?? 0))
      return
    if (kind === 'updates') {
      this.waiting.clear()
      for (const r of feed.results) {
        const stops = parse<{ expectedArrivalTime: string; destination?: Names }>(r.passingtimes)
        const k = r.lineid + '/' + point(r.pointid)
        const times = this.waiting.get(k) ?? []
        for (const s of stops) {
          const arrival = Math.round(Date.parse(s.expectedArrivalTime) / 1000)
          if (Number.isFinite(arrival))
            times.push({ arrival, destination: normalize(s.destination?.fr ?? '') })
        }
        this.waiting.set(k, times)
      }
    } else if (kind === 'positions') {
      const previous = this.positions
      const elapsed = time - (this.received.positions ?? 0)
      this.positions = new Map()
      for (const r of feed.results) {
        const points = parse<{ directionId: string; pointId: string; distanceFromPoint: number }>(
          r.vehiclepositions,
        )
        for (const pos of points) {
          if (!pos.directionId || !pos.pointId || !Number.isFinite(pos.distanceFromPoint)) continue
          const k = r.lineid + '/' + point(pos.pointId)
          const entries = this.positions.get(k) ?? []
          const toward = point(pos.directionId)
          const prior = previous.get(k)?.filter((s) => s.toward === toward)
          const speed =
            elapsed >= 2 && elapsed <= 65 && prior?.length === 1
              ? (pos.distanceFromPoint - prior[0].distance) / elapsed
              : undefined
          entries.push({
            toward,
            point: point(pos.pointId),
            distance: pos.distanceFromPoint,
            speed: speed != null && speed > 0 && speed <= 26 ? speed : undefined,
          })
          this.positions.set(k, entries)
        }
      }
    } else {
      this.notices = []
      for (const r of feed.results) {
        const routes = new Set(parse<{ id: string }>(r.lines).map((v) => v.id))
        const stops = new Set<number>()
        for (const p of parse<{ id: string }>(r.points)) {
          const id = this.agency.platforms.get(p.id)
          if (id != null) stops.add(this.agency.book.platforms[id].station)
        }
        const parts = parse<{ text: Names[] }>(r.content)
        for (const p of parts)
          if (p.text?.[0]) this.notices.push({ routes, stops, title: p.text[0], body: {} })
      }
    }
    this.received[kind] = time
  }
  status(lang: Language, routes: Route[], node?: Node | Set<number>, run?: Pattern): Realtime {
    const alerts: Disruption[] = []
    const seen = new Set<string>()
    const alertsTime = this.fresh('alerts')
    if (alertsTime)
      for (const notice of this.notices) {
        if (notice.stops.size || notice.routes.size) {
          const relevant = routes.some((l) =>
            this.agency.id === 'stib'
              ? notice.routes.has(l.line.name)
              : l.line.routes.some((r) => notice.routes.has(r)),
          )
          const serves =
            notice.stops.size > 0 &&
            (node
              ? node instanceof Set
                ? [...notice.stops].some((id) => node.has(id))
                : notice.stops.has(node.id)
              : run
                ? run.nodes.some((n) => notice.stops.has(n.id))
                : routes.some((r) =>
                    r.patterns.some((p) => p.nodes.some((n) => notice.stops.has(n.id))),
                  ))
          if (notice.stops.size && !serves) continue
          if (notice.routes.size && !relevant) continue
        }
        const title = name(notice.title, lang),
          detail = name(notice.body, lang)
        if (!(title || detail) || seen.has(title + detail)) continue
        seen.add(title + detail)
        alerts.push({ title, detail, network: (!notice.stops.size && !notice.routes.size) || undefined })
        if (alerts.length >= 8) break
      }
    return { alerts, alertsTime, time: this.fresh('updates') }
  }
  prediction(day: string, p: Pattern, row: number) {
    const paired = p.pair?.get(row)?.other
    const cancellations = this.cancelled.get(day)?.get(p)
    if (
      (cancellations?.has(row) || (paired !== undefined && cancellations?.has(paired))) &&
      this.fresh('alerts')
    )
      return withdrawn
    if (!this.fresh('updates')) return
    const entries = this.updates.get(day)?.get(p.id)
    const update = entries?.get(row) ?? (paired !== undefined ? entries?.get(paired) : undefined)
    if (update?.rail && !update.cancelled && this.now() - update.rail.issued >= 300) return
    return update
  }
  displayTimes(day: string, p: Pattern, row: number) {
    const current = this.prediction(day, p, row)
    if (current || p.agency.id !== 'sncb' || p.route.line.mode !== 'train') return current
    const base = day + '/' + p.id + '/'
    const other = p.pair?.get(row)?.other
    const prior =
      this.railTimes.get(base + row) ?? (other != null ? this.railTimes.get(base + other) : undefined)
    if (prior && prior.until > this.now()) return prior.prediction
  }
  expected(p: Pattern, i: number, scheduled: number) {
    if (!this.fresh('updates') || this.agency.id !== 'stib' || Math.abs(this.now() - scheduled) > 3600)
      return
    const list = this.waiting.get(key(p, i))
    if (!list?.length) return
    const head = normalize(p.head)
    let closest: number | undefined
    for (const s of list) {
      if (s.destination && s.destination !== head && !p.nodes.at(-1)!.names.includes(s.destination))
        continue
      if (
        Math.abs(s.arrival - scheduled) <
        Math.min(240, closest ? Math.abs(closest - scheduled) : Infinity)
      )
        closest = s.arrival
    }
    return closest
  }
  // An express bus may cross the viewport without serving any of its stops.
  // Find the observation first and resolve only those trips that are nearby.
  *nearbyVehicles(center: Coord, radius: number, at: number) {
    if (!this.vehicles.size || !this.fresh('positions')) return
    for (const [ref, v] of this.vehicles) {
      if (
        !validObservation(v.source, v.time, at, v.unchangedSince) ||
        Math.abs(center[1] - v.coord[1]) > radius / 110000
      )
        continue
      const metres = distance(center, v.coord)
      if (metres > radius) continue
      const run = this.agency.find(ref, v.day ?? today(v.time))
      if (run) yield { run, metres }
    }
  }
  vehicle(ref: string, day: string) {
    const v = this.vehicles.get(ref)
    if (
      v &&
      (!v.day || v.day === day) &&
      this.fresh('positions') &&
      validObservation(v.source, v.time, this.now(), v.unchangedSince)
    )
      return v
  }
  relative(p: Pattern, i: number) {
    if (this.agency.id !== 'stib' || !this.fresh('positions')) return
    const pos = this.positions.get(key(p, i))
    if (!pos?.length) return
    const end = point(this.agency.book.platforms[p.stops.at(-1)!].id)
    const hits = pos.filter((s) => s.toward === end)
    if (hits.length === 1) return hits[0]
  }
}

export function callTime(run: Run, i: number, forDisplay = false): ServiceTime {
  const { pattern: p, row, day } = run
  const predicted = forDisplay
    ? p.agency.rt?.displayTimes(day.date, p, row)
    : p.agency.rt?.prediction(day.date, p, row)
  const change = predicted?.calls[i]
  const scheduled = dep(run, i),
    scheduledArrival = arr(run, i)
  const stib = p.agency.rt?.expected(p, i, scheduled)
  const arrival = change?.arrival ?? stib ?? scheduledArrival
  const departure = Math.max(arrival, change?.departure ?? stib ?? scheduled)
  const plannedPlatform = p.agency.book.platforms[p.stops[i]].label
  const platform = change?.platform || plannedPlatform
  const cancelled = !!predicted?.cancelled,
    skipped = !!change?.skipped
  const status = cancelled
    ? 'cancelled'
    : skipped
      ? 'skipped'
      : !change?.estimated && (change?.departure != null || change?.arrival != null || stib != null)
        ? 'updated'
        : 'planned'
  const rt = p.agency.rt
  const road =
    forDisplay && rt && status === 'planned' && p.route.line.mode === 'bus'
      ? rt.roads.estimate(run, i, rt.now(), (n) => {
          const call = predicted?.calls[n]
          return !!call?.skipped || call?.arrival != null || call?.departure != null
        })
      : undefined
  return {
    ...(road ? { road } : {}),
    scheduled,
    scheduledArrival,
    arrival,
    departure,
    platform,
    plannedPlatform: plannedPlatform !== platform ? plannedPlatform : undefined,
    status,
    ...(change?.estimated ? { estimated: true } : {}),
    board: canBoard(p, i) && !cancelled && !skipped,
    alight: canExit(p, i) && !cancelled && !skipped,
  }
}
