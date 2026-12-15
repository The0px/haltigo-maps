import { inBelgium } from '../shared/geo'
import type { Fix } from '../shared/tracking'
import { nowSeconds } from '../shared/time'

export function mapReading(fix: Fix | undefined, now: number) {
  return fix &&
    now - fix.time <= 20 &&
    now - fix.time >= -3 &&
    fix.accuracy > 0 &&
    fix.accuracy <= 2000 &&
    inBelgium(fix.coord)
    ? fix
    : undefined
}

export function acceptFix(last: Fix | undefined, next: Fix, now: number) {
  if (
    !Number.isFinite(next.time) ||
    next.time < now - 20 ||
    next.time > now + 3 ||
    !(next.accuracy > 0) ||
    !Number.isFinite(next.accuracy) ||
    !next.coord.every(Number.isFinite)
  )
    return false
  if (!last || !Number.isFinite(last.time) || last.time > now + 3) return true
  return (
    next.time >= last.time &&
    !(next.time - last.time <= 4 && next.accuracy > Math.max(30, last.accuracy * 1.8))
  )
}

export function fixFor(p: GeolocationPosition): Fix {
  return {
    coord: [p.coords.longitude, p.coords.latitude],
    accuracy: p.coords.accuracy,
    speed: p.coords.speed ?? undefined,
    time: Math.floor(p.timestamp / 1000),
  }
}

type Host = Pick<Window, 'document' | 'setTimeout' | 'clearTimeout'>
// Browsers can silently stop delivering callbacks after screen lock or a
// provider switch. Restart only a silent watch, never after a refusal.
export function watchLocation(
  provider: Pick<Geolocation, 'clearWatch' | 'watchPosition'>,
  receive: (fix: Fix) => void,
  unavailable: (code: number) => void,
  host: Host = window,
  clock = nowSeconds,
) {
  let watch: number | undefined
  let timer: number | undefined
  let generation = 0
  let closed = false
  let last: Fix | undefined
  function stop() {
    ++generation
    host.clearTimeout(timer)
    if (watch != null) provider.clearWatch(watch)
    watch = undefined
  }
  function schedule(ms: number) {
    host.clearTimeout(timer)
    timer = host.setTimeout(start, ms)
  }
  function start() {
    stop()
    if (host.document.hidden || closed) return
    const id = generation
    const fail = (code: number) => {
      if (id !== generation) return
      stop()
      unavailable(code)
      if (code === 1) closed = true
      else schedule(4000)
    }
    schedule(18000)
    try {
      const handle = provider.watchPosition(
        (pos) => {
          if (id !== generation) return
          const next = fixFor(pos)
          if (!acceptFix(last, next, clock())) return
          last = next
          schedule(18000)
          receive(next)
        },
        (e) => fail(e.code),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 16000 },
      )
      if (id === generation) watch = handle
      else provider.clearWatch(handle)
    } catch {
      fail(1)
    }
  }
  host.document.addEventListener('visibilitychange', start)
  start()
  return () => {
    closed = true
    stop()
    host.document.removeEventListener('visibilitychange', start)
  }
}
