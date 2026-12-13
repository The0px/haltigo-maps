import { describe, expect, test } from 'bun:test'
import { renderLoop, renderScale, tramFrameRate } from '../client/render'
import { needsRecentering, safeArea } from '../client/map/viewport'

function screen(refresh = 120) {
  let time = 0,
    seq = 0
  const frames = new Map<number, FrameRequestCallback>()
  const timers = new Map<number, { at: number; fn: () => void }>()
  const document = { hidden: false }
  const host = {
    document,
    performance: { now: () => time },
    requestAnimationFrame(fn: FrameRequestCallback) {
      frames.set(++seq, fn)
      return seq
    },
    cancelAnimationFrame(id: number) {
      frames.delete(id)
    },
    setTimeout(fn: () => void, delay: number) {
      timers.set(++seq, { at: time + delay, fn })
      return seq
    },
    clearTimeout(id: number) {
      timers.delete(id)
    },
  } as unknown as Parameters<typeof renderLoop>[1]
  function step(n: number) {
    for (let i = 0; i < n; i++) {
      time += 1000 / refresh
      for (const [id, timer] of timers) {
        if (time < timer.at) continue
        timers.delete(id)
        timer.fn()
      }
      const pending = [...frames.values()]
      frames.clear()
      for (const paint of pending) paint(time)
    }
  }
  return { host, document, step, pending: () => frames.size + timers.size }
}

describe('Consommation du rendu 3D', () => {
  test('une cabine à 30 images/seconde reste plafonnée sur écran 60 ou 120 Hz', () => {
    for (const hz of [60, 120]) {
      const clock = screen(hz)
      let count = 0
      const loop = renderLoop(() => {
        count++
        return 30
      }, clock.host)
      loop.request()
      loop.request()
      expect(clock.pending()).toBe(1)
      clock.step(hz)
      expect(count).toBe(30)
      loop.cancel()
      expect(clock.pending()).toBe(0)
      clock.step(hz)
      expect(count).toBe(30)
    }
  })
  test('le rendu s’endort à quai et en arrière-plan, une interaction réveille un seul dessin', () => {
    const clock = screen()
    let count = 0
    const loop = renderLoop(() => {
      count++
      return count < 2 ? 24 : 0
    }, clock.host)
    loop.request()
    clock.step(1)
    expect(count).toBe(1)
    clock.document.hidden = true
    clock.step(120)
    loop.request()
    loop.flush()
    expect(clock.pending()).toBe(0)
    expect(count).toBe(1)
    clock.document.hidden = false
    loop.request()
    loop.flush()
    clock.step(120)
    expect(count).toBe(2)
    expect(clock.pending()).toBe(0)
  })
  test('une rame lente utilise moins de dessins et la résolution du calque reste bornée', () => {
    expect(tramFrameRate(0)).toBe(0)
    expect(tramFrameRate(1)).toBe(3)
    expect(tramFrameRate(8)).toBeGreaterThan(tramFrameRate(4))
    expect(tramFrameRate(1000)).toBe(24)
    expect(renderScale(390, 590, 4)).toBe(2)
    expect(renderScale(1280, 720, 1)).toBe(1)
    const w = 3840,
      h = 2160
    expect(renderScale(w, h, 3) ** 2 * w * h).toBeCloseTo(2300000, 1)
  })
  test('la caméra suit la rame sans déplacer le fond pour un changement minime', () => {
    const area = safeArea({ clientWidth: 390, clientHeight: 550 }, { screen: 'map', onboard: true })
    const center = { x: 195, y: 257 }
    const shifted = (x: number, y: number) =>
      needsRecentering({ x: center.x + x, y: center.y + y }, center, 390, 550, area)
    expect(shifted(18, 12)).toBe(false)
    expect(shifted(0, 0)).toBe(false)
    expect(shifted(-60, 20)).toBe(true)
    expect(shifted(0, -71)).toBe(true)
  })
})
