import { arr, dep, type Run } from './network'

export type Change = {
  arrival?: number
  departure?: number
  platform?: string
  alternative?: number
  skipped?: boolean
  noBoard?: boolean
  estimated?: boolean
}

// NO_DATA ends the operator prediction. Keep the published times in the
// router and use a separate, explicitly estimated clock for the live map.
// A delayed passage must not be followed by an earlier scheduled one.
export function displayPassages(run: Run, source: Change[]) {
  const size = run.pattern.stops.length
  const calls = source.slice()
  const anchors: number[] = []
  for (let i = 0; i < size; i++) {
    const c = calls[i]
    if (c?.skipped || c?.arrival == null || c.departure == null) continue
    // Contradictory reports occur even within a bulletin. Do not shift the
    // rest of the line to fit an impossible observation. Reject the larger
    // outlier, preferring an operator reading to an inferred one.
    while (anchors.length) {
      const j = anchors.at(-1)!
      const last = calls[j]
      if (last.departure! <= c.arrival) break
      const dropPrevious: boolean =
        !!last.estimated !== !!c.estimated
          ? !!last.estimated
          : Math.abs(last.departure! - dep(run, j)) > Math.abs(c.arrival - arr(run, i))
      const reject = dropPrevious ? j : i
      calls[reject] = {
        ...calls[reject],
        arrival: undefined,
        departure: undefined,
        estimated: undefined,
      }
      if (!dropPrevious) break
      anchors.pop()
    }
    if (calls[i].arrival != null) {
      if (c.departure < c.arrival) calls[i] = { ...c, departure: c.arrival, estimated: true }
      anchors.push(i)
    }
  }
  if (!anchors.length) return calls
  let left = -1
  for (const right of [...anchors, size]) {
    if (right > left + 1) {
      const start = left < 0 ? -Infinity : dep(run, left)
      const end = right === size ? Infinity : arr(run, right)
      let previousIndex = left
      let previous = left < 0 ? -Infinity : calls[left].departure!
      const limit = right === size ? Infinity : calls[right].arrival!
      const delay = left < 0 ? 0 : previous - start
      const until = end - start
      for (let i = left + 1; i < right; i++) {
        if (calls[i]?.skipped) continue
        const a = arr(run, i),
          d = dep(run, i)
        let arrival = a,
          departure = d
        if (left >= 0 && right < size && until > 0 && until <= 720) {
          const project = (t: number) =>
            Math.round(
              calls[left].departure! +
                (limit - calls[left].departure!) * Math.min(1, Math.max(0, (t - start) / until)),
            )
          arrival = project(a)
          departure = project(d)
        } else if (left >= 0 && delay > 0 && delay <= 1800 && a - start <= 360 && i - left <= 4) {
          // A scheduled layover can absorb all or part of the delay.
          arrival = a + Math.max(0, previous - dep(run, previousIndex))
          departure = Math.max(arrival, d)
        } else if (previous > a) {
          // Beyond the forecast, taper a long delay instead of making every
          // intervening stop occur at exactly the same instant.
          arrival = Math.max(a, previous + Math.round(Math.max(0, a - dep(run, previousIndex)) / 2))
          departure = Math.max(d, arrival)
        }
        // Outside the short forecast horizon, intervene only if reverting
        // to the timetable would move backwards through the stop sequence.
        if (limit < d && start === -Infinity) {
          arrival = Math.min(arrival, limit - (end - a))
          departure = Math.min(departure, limit - (end - d))
        }
        arrival = Math.min(limit, Math.max(previous, arrival))
        departure = Math.min(limit, Math.max(arrival, departure))
        if (arrival !== a || departure !== d)
          calls[i] = { ...calls[i], arrival, departure, estimated: true }
        previous = departure
        previousIndex = i
      }
    }
    left = right
  }
  return calls
}
