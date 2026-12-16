import { distance } from '../../shared/geo'
import type { RoadEstimate, VehiclePoint } from '../../shared/transit'
import { gpsLifetime, validObservation } from '../../shared/vehicleMotion'
import { confirmedSegment } from '../live'
import { arr, dep, type Pattern, type Run, type Schedule } from './network'

type Report = Pick<VehiclePoint, 'coord' | 'time' | 'day' | 'unchangedSince'> & {
  sequence?: number
  stopId?: string
  measured?: boolean
  congestion?: number
  unit?: string
}
type Passage = { index: number; time: number }
type Bus = {
  time: number
  segment: number
  end: number
  unit?: string
  passage?: Passage
  // Remaining fraction and delay at a confirmed point between the stops.
  between?: { remaining: number; delay: number }
  slow: boolean
}
type Sample = { key: string; unit?: string; time: number; seconds: number; normal: number }

const retention = 12 * 60
const ageLimit = 3 * 60
const horizon = 6 * 60
const platforms = new WeakMap<Pattern, string[]>()

export function segmentEnd(p: Pattern, sequence?: number, stopId?: string) {
  let ids = platforms.get(p)
  if (!ids) {
    ids = p.stops.map((i) => p.agency.book.platforms[i].id)
    platforms.set(p, ids)
  }
  return confirmedSegment(sequence, stopId, ids, p.sequences)
}
function runKey(run: Run) {
  return run.day.date + '/' + run.pattern.id + '/' + run.row
}
function pair(p: Pattern, i: number) {
  return p.stops[i - 1] + '/' + p.stops[i]
}

// One instance per operator. Only store short-lived passage times between
// ordered platform pairs. Never use rider data, rendered motion, schedule
// predictions or the HTTP receipt time as a traffic observation.
export class RoadTraffic {
  private active = new Map<string, Bus>()
  private segments = new Map<string, Sample[]>()

  observe(agency: Schedule, reports: ReadonlyMap<string, Report>, now: number) {
    const buses = new Map<string, Bus>()
    for (const [id, samples] of this.segments) {
      const current = samples.filter((s) => now - s.time < retention)
      if (!current.length) this.segments.delete(id)
      else if (current.length !== samples.length) this.segments.set(id, current)
    }
    for (const [ref, v] of reports) {
      if (
        !v.day ||
        !v.measured ||
        v.time > now ||
        !validObservation('gps', v.time, now, v.unchangedSince)
      )
        continue
      const run = agency.find(ref, v.day)
      if (!run || run.pattern.route.line.mode !== 'bus') continue
      const p = run.pattern,
        end = segmentEnd(p, v.sequence, v.stopId)
      if (!end || v.time < dep(run, end - 1) - horizon || v.time > arr(run, end) + 1800) continue
      const start = agency.book.platforms[p.stops[end - 1]].coord,
        finish = agency.book.platforms[p.stops[end]].coord
      const length = distance(start, finish)
      if (length < 100 || length > 3600) continue
      const left = distance(v.coord, start),
        right = distance(v.coord, finish)
      // No departure inference for an unrelated parallel road or a detour.
      if (left + right > length * 1.6 + 65) continue
      const id = runKey(run),
        old = this.active.get(id)
      const recorded = v.unchangedSince ?? v.time
      const continuous =
        old &&
        old.unit === v.unit &&
        recorded >= old.time &&
        recorded - old.time < gpsLifetime &&
        (end === old.segment || end === old.segment + 1)
      if (continuous && recorded === old.time) {
        buses.set(id, old)
        continue
      }
      const bus: Bus = {
        time: recorded,
        segment: end,
        end,
        unit: v.unit,
        slow: [2, 3, 4].includes(v.congestion ?? 0),
        passage: continuous ? old.passage : undefined,
      }
      const i = left <= 42 ? end - 1 : right <= 42 ? end : undefined
      if (i != null) {
        const last = bus.passage
        // First sighting near B minus the last sighting near A. Do not
        // count a dwell twice, even if a report changes its next-stop ID.
        if (last && i === last.index + 1) {
          const seconds = recorded - last.time,
            normal = arr(run, i) - dep(run, i - 1)
          if (v.unit && normal >= 25 && normal <= 480 && seconds >= 15 && seconds <= normal + 300) {
            const k = pair(p, i)
            const history = (this.segments.get(k) ?? []).filter(
              (s) => s.key !== id && (!v.unit || v.unit !== s.unit),
            )
            history.push({ time: recorded, seconds, normal, key: id, unit: v.unit })
            if (history.length > 10) history.shift()
            if (!this.segments.has(k) && this.segments.size >= 12000)
              this.segments.delete(this.segments.keys().next().value!)
            this.segments.set(k, history)
          }
        }
        // An unchanged point with a newer feed timestamp is not a new passage.
        if (!last || i > last.index || (i === last.index && v.unchangedSince == null))
          bus.passage = { index: i, time: recorded }
        if (i === end) bus.end = end + 1
      } else if (left + right <= length * 1.15 + 15) {
        // Stay conservative on the first observation. Only infer progress
        // inside a short, unambiguous segment and never move the bus itself.
        const arrival = arr(run, end)
        const normal = arrival - dep(run, end - 1)
        if (normal >= 25 && normal <= 300) {
          const remaining = right / (left + right)
          const delay = Math.round(recorded + normal * remaining - arrival)
          bus.between = { remaining, delay }
        }
      }
      buses.set(id, bus)
    }
    this.active = buses
  }

  private slowdown(id: string, run: Run, bus: Bus, end: number, now: number) {
    const samples = this.segments.get(pair(run.pattern, end))
    if (!samples || samples.length < 2) return 0
    const normal = arr(run, end) - dep(run, end - 1)
    if (normal < 25 || normal > 480) return 0
    const delays = samples
      .filter(
        (s) =>
          s.key !== id &&
          (!bus.unit || bus.unit !== s.unit) &&
          s.time <= now &&
          now - s.time < retention,
      )
      .map((s) => s.seconds - Math.max(s.normal, normal))
      .sort((a, b) => a - b)
    // Lower median, including fast journeys. One slow vehicle is never
    // sufficient. GTFS times can be rounded to the nearest minute.
    if (delays.length < 2) return 0
    const delta = delays[Math.floor((delays.length - 1) / 2)]
    return delta >= 60 ? Math.min(delta, 180) : 0
  }

  // Passenger information only. Never change routing, boarding, departure
  // or notification clocks, even when a bus is running late.
  estimate(
    run: Run,
    i: number,
    now: number,
    blocked: (index: number) => boolean,
  ): RoadEstimate | undefined {
    if (!this.active.size || run.pattern.route.line.mode !== 'bus') return
    const id = runKey(run),
      bus = this.active.get(id)
    if (
      !bus ||
      i < bus.end ||
      i > bus.end + 3 ||
      bus.time > now ||
      now - bus.time >= gpsLifetime ||
      arr(run, i) > now + horizon
    )
      return
    const observed = bus.passage
    let delay =
      observed && now - observed.time < ageLimit && observed.index === bus.end - 1
        ? Math.max(0, observed.time - dep(run, observed.index))
        : 0
    if (bus.between) {
      // A late bus may recover time. Discard an earlier delay if the next
      // stop is now within reach on time. Avoid inferring a new delay solely
      // from a noisy fix early in the segment.
      const current = Math.max(0, bus.between.delay)
      delay = delay >= 60 || bus.time >= arr(run, bus.end) ? current : 0
    }
    if (delay > 1200) return
    let slow = bus.slow && i === bus.end
    for (let n = bus.end; n <= i; n++) {
      if (blocked(n)) return
      const factor = n === bus.end ? (bus.between?.remaining ?? 1) : 1
      const extra = Math.round(factor * this.slowdown(id, run, bus, n, now))
      if (extra >= 60) slow = true
      delay += extra
      if (n < i) {
        delay = Math.max(0, delay - Math.max(0, dep(run, n) - arr(run, n)))
        if (delay < 60) slow = false
      }
    }
    if (!slow && delay < 60) return
    if (arr(run, i) + delay < now - 20) return
    const dwell = dep(run, i) - arr(run, i)
    const result: RoadEstimate = { time: bus.time, delay: delay >= 60 ? delay : 0, slow }
    // A scheduled layover can absorb some or all of an incoming delay.
    // The following segments above already use the post-layover delay.
    if (dwell > 0 && result.delay > 0) result.departureDelay = Math.max(0, result.delay - dwell)
    return result
  }
}
