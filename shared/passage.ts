import { clamp } from './geo'

type TimedStop = { arrival: number; departure: number }
type Served<T> = (stop: T) => boolean

export function neighbour<T>(calls: readonly T[], i: number, step: 1 | -1, served: Served<T>) {
  for (i += step; i >= 0 && i < calls.length; i += step) if (served(calls[i])) return i
  return -1
}

const instant = (s: TimedStop) => s.arrival === s.departure

// Several operators publish minute-resolution times. Make each distinct
// platform accessible on the animation clock without changing stop times,
// actual dwells, skipped stops or either end of the service.
export function passageAt<T extends TimedStop>(calls: readonly T[], i: number, served: Served<T>) {
  const stop = calls[i]
  const at = stop.arrival
  if (!instant(stop) || !served(stop)) return at

  let first = i,
    last = i,
    left = 0,
    right = 0
  let before = neighbour(calls, i, -1, served)
  let after = neighbour(calls, i, 1, served)
  while (before >= 0 && calls[before].departure === at && instant(calls[first])) {
    first = before
    left++
    before = neighbour(calls, first, -1, served)
  }
  while (after >= 0 && calls[after].arrival === at && instant(calls[last])) {
    last = after
    right++
    after = neighbour(calls, last, 1, served)
  }
  if (!left && !right) return at
  // Two neighbouring groups can share the same gap (e.g. 0, 0, 60, 60).
  // Reserve one interval for each tied platform on the other side as well.
  function spacing(bound: number, step: 1 | -1, gap: number) {
    let count = left + right + 1
    while (instant(calls[bound])) {
      const next = neighbour(calls, bound, step, served)
      if (next < 0 || !instant(calls[next]) || calls[next].arrival !== calls[bound].arrival) break
      count++
      bound = next
    }
    return Math.min(30, gap / count)
  }
  if (after >= 0 && instant(calls[last]) && calls[after].arrival > at)
    return at + left * spacing(after, 1, calls[after].arrival - at)
  // Tied at the terminus. Borrow time from the incoming leg instead.
  if (before >= 0 && instant(calls[first]) && calls[before].departure < at)
    return at - right * spacing(before, -1, at - calls[before].departure)
  return at
}

export function departureAt<T extends TimedStop>(calls: readonly T[], i: number, served: Served<T>) {
  return instant(calls[i]) ? passageAt(calls, i, served) : calls[i].departure
}

export function legTimes<T extends TimedStop>(
  calls: readonly T[],
  origin: number,
  from: number,
  to: number,
  served: Served<T>,
) {
  const departure = departureAt(calls, from, served)
  const arrival = passageAt(calls, to, served)
  const allowance = clamp((arrival - departure) * 0.15, 0, 6)
  const leave = departure + (from !== origin && instant(calls[from]) ? allowance : 0)
  const reach = arrival - (instant(calls[to]) ? allowance : 0)
  return { leave, reach }
}

// Accelerate from rest, cruise, and brake to a complete stop at the platform.
export function legFraction(leave: number, reach: number, at: number) {
  const duration = reach - leave
  const ramp = Math.min(7, duration / 4)
  const elapsed = at - leave
  const remaining = reach - at
  const travelled =
    elapsed < ramp
      ? elapsed ** 2 / (2 * ramp)
      : remaining < ramp
        ? duration - ramp - remaining ** 2 / (2 * ramp)
        : elapsed - ramp / 2
  return travelled / (duration - ramp)
}

export function passageWindow<T extends TimedStop>(calls: readonly T[], now: number, served: Served<T>) {
  const origin = calls.findIndex(served)
  if (origin < 0) return
  const waiting = now < calls[origin].departure
  let prior = origin
  for (let index = origin + 1; index < calls.length; index++) {
    if (!served(calls[index])) continue
    // Avoid computing the motion profile of every past leg on each frame.
    if (calls[index].departure >= now || calls[prior].departure === calls[index].arrival) {
      const { leave, reach } = legTimes(calls, origin, prior, index, served)
      if (now <= leave) return { origin, prior, index: prior, next: index, t: 1, done: false, waiting }
      if (now < reach)
        return {
          origin,
          prior,
          index,
          next: index,
          t: legFraction(leave, reach, now),
          done: false,
          waiting,
        }
    }
    prior = index
  }
  return { origin, prior, index: prior, next: -1, t: 1, done: now > calls[prior].departure, waiting }
}
