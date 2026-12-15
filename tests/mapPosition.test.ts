import { describe, expect, test } from 'bun:test'
import { acceptFix, mapReading, watchLocation } from '../client/mapPosition'
import type { Fix } from '../shared/tracking'

const here: Fix = { coord: [4.442, 50.408], accuracy: 12, time: 100 }
function simulation() {
  let hidden = false,
    clock = 100,
    id = 0,
    timeout = 0
  const listeners = new Set<() => void>()
  const timers = new Map<number, { fn: () => void; after: number }>()
  const host = {
    document: {
      get hidden() {
        return hidden
      },
      addEventListener(_name: string, fn: () => void) {
        listeners.add(fn)
      },
      removeEventListener(_name: string, fn: () => void) {
        listeners.delete(fn)
      },
    },
    setTimeout(fn: () => void, after: number) {
      timers.set(++timeout, { fn, after })
      return timeout
    },
    clearTimeout(key: number) {
      timers.delete(key)
    },
  } as unknown as Parameters<typeof watchLocation>[3]
  const requests = new Map<number, { receive: PositionCallback; fail: PositionErrorCallback }>()
  const cleared = new Set<number>()
  const fixes: Fix[] = []
  const errors: number[] = []
  const stop = watchLocation(
    {
      watchPosition(receive, fail, options) {
        expect(options).toMatchObject({ maximumAge: 0, enableHighAccuracy: true })
        requests.set(++id, { receive, fail: fail! })
        return id
      },
      clearWatch(n) {
        cleared.add(n)
      },
    },
    (p) => fixes.push(p),
    (c) => errors.push(c),
    host,
    () => clock,
  )
  return {
    requests,
    timers,
    fixes,
    errors,
    cleared,
    listeners,
    stop,
    hide(value: boolean) {
      hidden = value
      for (const fn of listeners) fn()
    },
    sample(n: number, seconds = clock) {
      requests
        .get(n)!
        .receive({
          timestamp: seconds * 1000,
          coords: { longitude: 4.442, latitude: 50.408, accuracy: 12, speed: null },
        } as GeolocationPosition)
    },
    fail(n: number, code: number) {
      requests.get(n)!.fail({ code } as GeolocationPositionError)
    },
    advance(ms: number) {
      expect(timers.size).toBe(1)
      const timer = [...timers.values()][0]
      expect(timer.after).toBe(ms)
      clock += ms / 1000
      timer.fn()
    },
  }
}
describe('Position sur la carte', () => {
  test('rejette un retour dans le passé ou une brusque perte de précision', () => {
    expect(acceptFix(here, { ...here, time: 99 }, 101)).toBeFalse()
    expect(acceptFix(here, { ...here, time: 101, accuracy: 800 }, 101)).toBeFalse()
    expect(acceptFix(here, { ...here, time: 101, accuracy: 7 }, 101)).toBeTrue()
    expect(acceptFix(here, { ...here, time: 119, accuracy: 120 }, 119)).toBeTrue()
    expect(acceptFix(undefined, { ...here, coord: [NaN, 50] }, 101)).toBeFalse()
    expect(mapReading(here, 120)).toBe(here)
    expect(mapReading(here, 121)).toBeUndefined()
    expect(mapReading({ ...here, coord: [-73.99, 40.5] }, 100)).toBeUndefined()
  })
  test('redémarre un capteur silencieux et ignore la réponse tardive du précédent', () => {
    const sim = simulation()
    sim.sample(1)
    sim.advance(18000)
    expect(sim.cleared.has(1)).toBeTrue()
    sim.sample(1)
    sim.sample(2)
    expect(sim.fixes.map((f) => f.time)).toEqual([100, 118])
    sim.fail(2, 2)
    sim.advance(4000)
    sim.sample(3)
    expect(sim.fixes.at(-1)?.time).toBe(122)
    sim.stop()
    expect(sim.listeners.size + sim.timers.size).toBe(0)
    expect(sim.cleared.size).toBe(3)
  })
  test('libère la montre masquée, reprend au retour et respecte le refus', () => {
    const sim = simulation()
    sim.hide(true)
    expect(sim.cleared.has(1)).toBeTrue()
    expect(sim.timers.size).toBe(0)
    sim.sample(1)
    sim.hide(false)
    sim.sample(2)
    sim.fail(2, 1)
    sim.hide(true)
    sim.hide(false)
    expect(sim.requests.size).toBe(2)
    expect(sim.fixes).toHaveLength(1)
    expect(sim.errors).toEqual([1])
    expect(sim.timers.size).toBe(0)
    sim.stop()
  })
})
