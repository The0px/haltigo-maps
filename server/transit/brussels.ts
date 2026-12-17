import { normalize } from '../../shared/geo'
import { dep, scheduled, type Pattern, type Run } from './network'
import type { Names } from './schema'

// Permanent bay letters can be missing from the live feed. A temporary
// Z stop has a different location and cannot inherit the original's times.
export function point(key: string) {
  return key.replace(/[a-z]$/i, '').padStart(4, '0') + (/z$/i.test(key) ? 'Z' : '')
}
export function pointKey(p: Pattern, i: number) {
  return p.route.line.name + '/' + point(p.agency.book.platforms[p.stops[i]].id)
}

export type PassingTime = {
  expectedArrivalTime: string
  destination?: Names
  message?: Names & { en?: string }
}
type Waiting = { destination: string[]; arrival: number; noBoard: boolean }
const unavailable = new Set([
  'service termine',
  'einde dienst',
  'dienstschluss',
  'end of service',
  'temps theorique',
  'theoretische tijd',
  'theoretischezeit',
  'theoretical time',
])
const diversion = new Set(['ligne deviee', 'lijn omgeleid', 'umgeleitetelinie', 'line diverted'])
const noBoarding = new Set(['ne pas embarquer', 'niet instappen', 'nichteinsteigen', 'do not embark'])
type Slot = { id: string; time: number; names: string[] }
const margin = 240
export function serviceId(run: Run) {
  return [run.day.date, run.pattern.id, run.row].join('/')
}
function slotId(run: Run, index: number) {
  return serviceId(run) + '/' + index
}
function matches(s: Slot, w: Waiting) {
  return !w.destination.length || w.destination.some((d) => s.names.includes(d))
}

// WaitingTimes has no trip ID. Assign each reported passage at most once,
// in service order. A naive nearest-time query per run duplicates vehicles
// on short headways. Minimize total error among the largest valid match sets.
function orderedPairs(slots: Slot[], times: Waiting[]) {
  const result = new Map<string, Waiting>()
  if (!slots.length || !times.length) return result
  slots.sort((a, b) => a.time - b.time)
  times.sort((a, b) => a.arrival - b.arrival)
  const width = times.length + 1
  const best = new Int32Array((slots.length + 1) * width)
  const weight = margin * (times.length + 1)
  for (let i = 1; i <= slots.length; i++) {
    const slot = slots[i - 1]
    for (let j = 1; j <= times.length; j++) {
      const index = i * width + j
      const time = times[j - 1]
      const delta = Math.abs(time.arrival - slot.time)
      const score = delta < margin && matches(slot, time) ? best[index - width - 1] + weight - delta : 0
      best[index] = Math.max(best[index - width], best[index - 1], score)
    }
  }
  let i = slots.length,
    j = times.length
  while (i && j) {
    const index = i * width + j
    if (best[index] === best[index - width]) i--
    else if (best[index] === best[index - 1]) j--
    else result.set(slots[--i].id, times[--j])
  }
  return result
}

// Two directions or short turns may share a point and even a timestamp.
// Preserve order within a destination, not across unrelated services. A
// passage without a destination may only use a slot that is still free.
function pairPassages(slots: Slot[], times: Waiting[]) {
  const groups = new Map<string, Waiting[]>()
  for (const time of times) {
    const key = time.destination[0] ?? ''
    const group = groups.get(key) ?? []
    group.push(time)
    groups.set(key, group)
  }
  if (groups.size < 2) return orderedPairs(slots, times)
  const result = new Map<string, Waiting>()
  const groupsByDestination = [...groups.entries()].sort(([a], [b]) => Number(!a) - Number(!b))
  for (const [, group] of groupsByDestination) {
    const available = slots.filter((s) => !result.has(s.id) && group.some((t) => matches(s, t)))
    for (const [id, time] of orderedPairs(available, group)) result.set(id, time)
  }
  return result
}

type PassagePoint = { index: number; offset: number; speed?: number }

// Distances start over at every platform. Compare only readings assigned
// to the same dated service in two consecutive position bulletins. A new
// bus on the same road must never inherit the previous bus's speed.
export class BrusselsMotion {
  private current = new Map<string, PassagePoint>()
  private previous?: Map<string, PassagePoint>
  private elapsed = 0

  advance(seconds: number) {
    // One missed bulletin still helps disambiguate a following vehicle.
    this.previous = seconds > 0 && seconds <= 65 ? this.current : undefined
    this.current = new Map()
    this.elapsed = seconds
  }
  get(run: Run) {
    return this.current.get(serviceId(run))
  }
  accepts(run: Run, index: number, offset: number) {
    const key = serviceId(run)
    const same = this.current.get(key)
    // An updated waiting time is not a new position.
    if (same) return same.index === index && same.offset === offset
    const prior = this.previous?.get(key)
    if (!prior) return true
    // Use along-route metres so a curve, a reversal or resetting the
    // platform counter does not look like a different vehicle. Allow for
    // a small disagreement between the stop marker and the track.
    const delta = offset - prior.offset
    const ceiling = run.pattern.route.line.mode === 'metro' ? 30 : 26
    return delta >= -25 && delta <= ceiling * this.elapsed + 25
  }
  record(run: Run, index: number, offset: number, fromStop: number) {
    const key = serviceId(run)
    const reading: PassagePoint = { index, offset }
    const prior = this.previous?.get(key)
    // Beyond a normal 30 s cycle the readings can span a long halt.
    if (
      prior &&
      this.elapsed >= 2 &&
      this.elapsed <= 35 &&
      fromStop > 0.5 &&
      index >= prior.index &&
      index <= prior.index + 1
    ) {
      const speed = (offset - prior.offset) / this.elapsed
      if (speed >= 0.6 && speed <= 26) reading.speed = speed
    }
    this.current.set(key, reading)
    return reading
  }
}

export class BrusselsTimes {
  private points = new Map<string, { times: Waiting[]; pairs?: Map<string, Waiting> }>()
  clear() {
    this.points.clear()
  }
  add(key: string, entry: PassingTime, issued: number) {
    const { destination, message } = entry
    const arrival = Math.round(Date.parse(entry.expectedArrivalTime) / 1000)
    if (!Number.isFinite(arrival) || Math.abs(arrival - issued) >= 3600) return
    const notes = message
      ? Object.values(message)
          .filter((s): s is string => typeof s === 'string')
          .map(normalize)
      : []
    if (notes.some((v) => unavailable.has(v))) return
    const noBoard = notes.some((v) => noBoarding.has(v))
    const group = this.points.get(key) ?? { times: [] }
    if (group.times.length >= 32) return
    const names = [
      ...new Set(
        [destination?.fr, destination?.nl]
          .filter((s): s is string => typeof s === 'string')
          .map((s) => normalize(s))
          .filter(Boolean),
      ),
    ]
    // The operator fills unused slots with the bulletin time, including
    // the second slot after the last departure. An empty clock in the
    // past is not evidence that a vehicle is at the stop. During a
    // diversion this placeholder can also carry a destination.
    if (arrival <= issued && (!names.length || notes.some((v) => diversion.has(v)))) return
    const duplicate = group.times.find(
      (w) =>
        w.arrival === arrival &&
        (!names.length || !w.destination.length || w.destination.some((name) => names.includes(name))),
    )
    if (duplicate) {
      duplicate.noBoard ||= noBoard
      duplicate.destination = [...new Set([...duplicate.destination, ...names])]
      return
    }
    group.times.push({ arrival, destination: names, noBoard })
    this.points.set(key, group)
  }
  expected(run: Run, i: number, issued: number) {
    const p = run.pattern
    if (Math.abs(dep(run, i) - issued) > 3600) return
    const key = pointKey(p, i)
    const group = this.points.get(key)
    if (!group) return
    if (!group.pairs) {
      const seconds = group.times.map((s) => s.arrival)
      const first = Math.max(issued - 3600, Math.min(...seconds) - margin),
        last = Math.min(issued + 3600, Math.max(...seconds) + margin)
      if (first > last) return
      const days = p.agency.window(first, last)
      const slots: Slot[] = []
      for (const { pattern, index } of p.nodes[i].services) {
        if (pattern.route.line.name !== p.route.line.name || pointKey(pattern, index) !== key) continue
        const names = [normalize(pattern.head), ...pattern.nodes.at(-1)!.names]
        const data = pattern.data
        for (const day of days) {
          for (let row = 0; row < data.length; row += pattern.width) {
            const time = day.start + data[row + 2 + 2 * index]
            if (time < first || time > last || !scheduled(pattern, day, row)) continue
            slots.push({ id: slotId({ day, pattern, row }, index), time, names })
          }
        }
      }
      group.pairs = pairPassages(slots, group.times)
    }
    return group.pairs.get(slotId(run, i))
  }
}
