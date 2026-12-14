import { describe, expect, test } from 'bun:test'
import type { Map as GlMap } from 'maplibre-gl'
import { flatFrame, watchViewport } from '../client/map/basemapHealth'

function monitor() {
  const timers = new Map<number, () => void>()
  const events = new Map<string, () => void>()
  let next = 0
  const state = {
    loading: false,
    paused: false,
    ready: true,
    flat: false,
    errors: 0,
    passes: 0,
    samples: 0,
    draws: 0,
  }
  const emit = (event: string) => events.get(event)?.()
  const map = {
    on: (k: string, fn: () => void) => events.set(k, fn),
    off: (k: string) => events.delete(k),
    isMoving: () => false,
    areTilesLoaded: () => state.ready,
    triggerRepaint() {
      state.draws++
      emit('render')
    },
  } as unknown as GlMap
  const health = watchViewport(
    map,
    {
      standard: true,
      paused: () => state.paused,
      loading: (v) => (state.loading = v),
      confirmed: () => state.passes++,
      failed: () => state.errors++,
    },
    {
      setTimeout(callback) {
        if (typeof callback !== 'function') throw new Error('Bad callback')
        timers.set(++next, () => callback())
        return next
      },
      clearTimeout(id) {
        if (id != null) timers.delete(id)
      },
    },
    () => {
      state.samples++
      return state.flat
    },
  )
  const tick = () => {
    for (const [id, cb] of [...timers]) {
      timers.delete(id)
      cb()
    }
  }
  return { emit, tick, state, health, events, timers }
}
describe('Fond de carte après un déplacement', () => {
  test('reconnaît un fond uni même si la ligne est tracée, sans confondre une image effacée', () => {
    const p = new Uint8ClampedArray(400)
    expect(flatFrame(p)).toBeUndefined()
    for (let i = 0; i < 100; i++) p.set([243 + (i % 2), 239, 239, 255], i * 4)
    for (let i = 0; i < 5; i++) p.set([0, 154, 90, 255], i * 4)
    expect(flatFrame(p)).toBe(true)
    for (let i = 5; i < 25; i++) p.set([148, 181, 101, 255], i * 4)
    expect(flatFrame(p)).toBe(false)
  })
  test('deux images vides après un premier succès déclenchent un seul secours', () => {
    const { emit, tick, state, events, timers } = monitor()
    emit('idle')
    tick()
    expect(state.passes).toBe(1)
    for (let i = 0; i < 500; i++) {
      emit('idle')
      emit('render')
    }
    expect(state.samples).toBe(1)
    state.flat = true
    emit('moveend')
    tick()
    expect(state.errors).toBe(0)
    tick()
    tick()
    expect(state.errors).toBe(1)
    expect(events.size + timers.size).toBe(0)
  })
  test('une tuile en retard ou une nouvelle vue annule le diagnostic', () => {
    const { emit, tick, state, health, timers } = monitor()
    state.ready = false
    emit('resize')
    tick()
    expect(state.samples).toBe(0)
    state.ready = state.flat = true
    emit('idle')
    tick()
    emit('moveend')
    tick()
    state.flat = false
    tick()
    expect(state.errors).toBe(0)
    expect(state.passes).toBe(1)
    health.problem()
    health.close()
    expect(timers.size).toBe(0)
  })
  test('signale un fond lent après un changement de ville et n’attend pas une tuile bloquée pour toujours', () => {
    const { state, emit, tick, timers } = monitor()
    emit('idle')
    tick()
    state.ready = false
    emit('moveend')
    tick()
    expect(state.loading).toBe(true)
    state.ready = true
    emit('idle')
    tick()
    expect(state.loading).toBe(false)
    expect(state.passes).toBe(2)
    state.ready = false
    state.flat = true
    emit('moveend')
    tick()
    tick()
    expect(state.errors).toBe(0)
    tick()
    expect(state.errors).toBe(1)
    expect(state.loading).toBe(false)
    expect(timers.size).toBe(0)
  })
  test('ne capture aucune image pendant le guidage ou en arrière-plan', () => {
    const { emit, tick, state, health } = monitor()
    health.problem()
    state.paused = true
    tick()
    emit('idle')
    tick()
    expect(state.draws).toBe(0)
    state.paused = false
    health.moved()
    tick()
    expect(state.passes).toBe(1)
  })
})
