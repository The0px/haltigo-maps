import { distance, projectVehicle } from '../../shared/geo'
import type { RoadEstimate, VehiclePoint } from '../../shared/transit'
import { gpsLifetime, validObservation } from '../../shared/vehicleMotion'
import { courseOf } from '../../shared/transit'
import type { Change } from './passageForecast'
import { matchedSegment, pathFor } from './geometry'
import { arr, dep, type Pattern, type Run, type Schedule } from './network'

type Report = Pick<VehiclePoint, 'coord' | 'time' | 'day' | 'unchangedSince'> & {
  sequence?: number
  stopId?: string
  measured?: boolean
  congestion?: number
  unit?: string
}
type Passage = { index: number; time: number }
type Vehicle = {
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
function runKey(run: Run) {
  return run.day.date + '/' + run.pattern.id + '/' + run.row
}
function pair(p: Pattern, i: number) {
  return p.route.line.mode + '/' + p.stops[i - 1] + '/' + p.stops[i]
}

// Along-track distances are important on the Charleroi loop. A chord can
// cross a street, another platform or the other branch of the same line.
function distances(p: Pattern, end: number, v: Report) {
  const stops = p.agency.book.platforms
  if (p.route.line.mode === 'bus') {
    const a = stops[p.stops[end - 1]].coord,
      b = stops[p.stops[end]].coord
    return { length: distance(a, b), left: distance(v.coord, a), right: distance(v.coord, b) }
  }
  const geometry = pathFor(p)
  if (geometry.schematic) return
  const path = courseOf(geometry.path)
  const offsets = geometry.offsets.map((i) => path.lengths[i])
  const a = offsets[end - 1],
    b = offsets[end]
  const hit = projectVehicle(path, offsets, v.coord, end)
  if (hit.distance > 32 || hit.offset < a - 25 || hit.offset > b + 25) return
  return { length: b - a, left: Math.max(0, hit.offset - a), right: Math.max(0, b - hit.offset) }
}

// One instance per operator. Only store short-lived passage times between
// ordered platform pairs. Never use rider data, rendered motion, schedule
// predictions or the HTTP receipt time as a traffic observation.
export class PassageTraffic {
  private active = new Map<string, Vehicle>()
  private segments = new Map<string, Sample[]>()

  private projected = new Map<
    string,
    {
      now: number
      calls?: Change[]
      outlook: (RoadEstimate | undefined)[]
    }
  >()

  observe(agency: Schedule, reports: ReadonlyMap<string, Report>, now: number) {
    this.projected.clear()
    const active = new Map<string, Vehicle>()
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
      if (!run || run.pattern.route.line.mode === 'train') continue
      const p = run.pattern,
        end = matchedSegment(p, v.sequence, v.stopId)
      if (!end || v.time < dep(run, end - 1) - horizon || v.time > arr(run, end) + 1800) continue
      const segment = distances(p, end, v)
      if (!segment) continue
      const { left, right, length } = segment
      if (length < 100 || length > 3600) continue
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
        active.set(id, old)
        continue
      }
      const vehicle: Vehicle = {
        time: recorded,
        segment: end,
        end,
        unit: v.unit,
        slow: p.route.line.mode === 'bus' && [2, 3, 4].includes(v.congestion ?? 0),
        passage: continuous ? old.passage : undefined,
      }
      const i = left <= 42 ? end - 1 : right <= 42 ? end : undefined
      if (i != null) {
        const last = vehicle.passage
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
          vehicle.passage = { index: i, time: recorded }
        if (i === end) vehicle.end = end + 1
      } else if (left + right <= length * 1.15 + 15) {
        // Stay conservative on the first observation. Only infer progress
        // inside a short, unambiguous segment and never move the vehicle itself.
        const arrival = arr(run, end)
        const normal = arrival - dep(run, end - 1)
        if (normal >= 25 && normal <= 300) {
          const remaining = right / (left + right)
          const delay = Math.round(recorded + normal * remaining - arrival)
          vehicle.between = { remaining, delay }
        }
      }
      active.set(id, vehicle)
    }
    this.active = active
  }

  private slowdown(id: string, run: Run, vehicle: Vehicle, end: number, now: number) {
    const samples = this.segments.get(pair(run.pattern, end))
    if (!samples || samples.length < 2) return 0
    const normal = arr(run, end) - dep(run, end - 1)
    if (normal < 25 || normal > 480) return 0
    const delays = samples
      .filter(
        (s) =>
          s.key !== id &&
          (!vehicle.unit || vehicle.unit !== s.unit) &&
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
  // or notification clocks, even when a vehicle is running late.
  estimate(run: Run, i: number, now: number, calls?: Change[]): RoadEstimate | undefined {
    if (!this.active.size) return
    const id = runKey(run),
      vehicle = this.active.get(id)
    if (!vehicle || i < vehicle.end || vehicle.time > now || now - vehicle.time >= gpsLifetime) return

    // The board and the trip must agree even if queried out of stop order.
    // Rebuild on a new bulletin, a new observation, or expiry of a sample.
    let cached = this.projected.get(id)
    if (!cached || cached.now !== now || cached.calls !== calls) {
      cached = { now, calls, outlook: this.project(id, run, vehicle, now, calls) }
      this.projected.set(id, cached)
    }
    return cached.outlook[i - vehicle.end]
  }

  private project(id: string, run: Run, vehicle: Vehicle, now: number, calls?: Change[]) {
    const outlook: (RoadEstimate | undefined)[] = []
    const observed = vehicle.passage
    let delay =
      observed && now - observed.time < ageLimit && observed.index === vehicle.end - 1
        ? Math.max(0, observed.time - dep(run, observed.index))
        : 0
    if (vehicle.between) {
      // A late vehicle may recover time. Discard an earlier delay if the next
      // stop is now within reach on time. Avoid inferring a new delay solely
      // from a noisy fix early in the segment.
      const current = Math.max(0, vehicle.between.delay)
      delay = delay >= 60 || vehicle.time >= arr(run, vehicle.end) ? current : 0
    }
    if (delay > 1200) return outlook
    const first = vehicle.end,
      size = run.pattern.stops.length
    let slow = false
    for (let i = first; i < size; i++) {
      const current = calls?.[i]
      if (current?.skipped || current?.arrival != null || current?.departure != null) break
      const arrival = arr(run, i),
        departure = dep(run, i)
      if (i - first < 4 && arrival <= now + horizon) {
        const factor = i === first ? (vehicle.between?.remaining ?? 1) : 1
        const extra = Math.round(factor * this.slowdown(id, run, vehicle, i, now))
        if (extra >= 60 && run.pattern.route.line.mode === 'bus') slow = true
        delay += extra
      } else {
        // No new traffic evidence beyond the fourth stop or six minutes.
        // If a return to the timetable would go backwards, taper the
        // existing delay until the scheduled sequence can resume.
        if (i === first || dep(run, i - 1) + delay <= arrival) break
        delay -= Math.round(Math.max(0, arrival - dep(run, i - 1)) / 2)
        if (delay < 60) break
        slow = false
      }
      const dwell = Math.max(0, departure - arrival)
      const congested = slow || (i === first && vehicle.slow)
      const shifted = delay >= 60 ? delay : 0
      outlook.push(
        (shifted || congested) && arrival + delay >= now - 20
          ? { time: vehicle.time, delay: shifted, slow: congested }
          : undefined,
      )
      delay = Math.max(0, delay - dwell)
      if (delay < 60) slow = false
    }

    // Work back from the first fixed passage. Predictions never overtake a
    // fresh operator time. Account for dwell and the one-minute threshold
    // used by all clients on both sides of a stop.
    let next = first + outlook.length
    while (next < size && calls?.[next]?.skipped) next++
    let limit = next < size ? (calls?.[next]?.arrival ?? arr(run, next)) : Infinity
    for (let j = outlook.length - 1; j >= 0; j--) {
      const i = first + j
      const arrival = arr(run, i),
        departure = dep(run, i)
      const hint = outlook[j]
      if (hint?.delay) {
        const dwell = Math.max(0, departure - arrival)
        const leave = Math.min(hint.delay - dwell, limit - departure)
        const delayOut = leave >= 60 ? leave : 0
        const delayIn = Math.min(hint.delay, dwell + delayOut)
        if (delayIn < 60 || arrival + delayIn < now - 20) outlook[j] = undefined
        else {
          hint.delay = delayIn
          if (dwell > 0) hint.departureDelay = delayOut
        }
      }
      limit = arrival + (outlook[j]?.delay ?? 0)
    }
    return outlook
  }
}
