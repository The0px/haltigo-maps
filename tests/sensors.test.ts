import { describe, expect, test } from 'bun:test'
import { motionSampler, watchMotion, type MotionReading } from '../client/rideSensors'

function sample(x: number, rotation = 0, gravity = false) {
  return {
    acceleration: gravity ? null : { x, y: 0, z: 0 },
    accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 + x },
    rotationRate: { alpha: 0, beta: rotation, gamma: 0 },
  }
}
function sensor() {
  const receive = motionSampler()
  let ms = 0,
    last: MotionReading | undefined
  function feed(seconds: number, amount: number, turn = 0, gravity = false) {
    for (let i = 0; i < seconds * 20; i++) {
      const data = receive(sample((i % 2 ? 1 : -1) * amount, turn, gravity), ms / 1000)
      if (data) last = data
      ms += 50
    }
    return last
  }
  return {
    feed,
    gap() {
      ms += 12000
    },
  }
}
describe('Capteurs de mouvement', () => {
  test('un départ et un arrêt nécessitent plusieurs fenêtres de mesures', () => {
    const s = sensor()
    expect(s.feed(1.2, 0.27)?.phase).toBe('uncertain')
    expect(s.feed(1, 0.27)?.phase).toBe('moving')
    expect(s.feed(2.2, 0.01)?.phase).not.toBe('quiet')
    expect(s.feed(2, 0.01)?.phase).toBe('quiet')
  })
  test('une secousse, des pas ou une rotation rapide ne font pas avancer la rame', () => {
    const s = sensor()
    expect(s.feed(4, 0.02)?.phase).toBe('quiet')
    s.feed(0.1, 4)
    expect(s.feed(1.2, 0.02)?.phase).not.toBe('moving')
    expect(s.feed(5, 1.8)?.phase).toBe('uncertain')
    expect(s.feed(4, 0.32, 65)?.phase).toBe('uncertain')
  })
  test('l’accélération avec gravité reste exploitable quelle que soit l’orientation', () => {
    const s = sensor()
    expect(s.feed(5, 0.02, 0, true)?.phase).toBe('quiet')
    expect(s.feed(4, 0.29, 0, true)?.phase).toBe('moving')
    const tilted = motionSampler()
    let last: MotionReading | undefined
    for (let i = 0; i < 100; i++) {
      const t = i / 100
      const value = tilted(
        {
          ...sample(0, 0, true),
          accelerationIncludingGravity: { x: 9.81 * Math.cos(t), y: 9.81 * Math.sin(t), z: 0 },
        },
        i * 0.05,
      )
      if (value) last = value
    }
    expect(last?.phase).toBe('quiet')
  })
  test('mesures absentes, non numériques, trop rares et reprise après interruption', () => {
    const receive = motionSampler()
    for (let t = 0; t < 500; t++) {
      if (
        receive({ acceleration: null, rotationRate: null, accelerationIncludingGravity: null }, t / 20)
      )
        throw Error('Mesure vide')
      if (receive({ ...sample(NaN), accelerationIncludingGravity: null }, t / 20))
        throw Error('Mesure non finie')
    }
    const s = sensor()
    const first = s.feed(5, 0.4)
    expect(first?.phase).toBe('moving')
    s.gap()
    const next = s.feed(1.2, 0.4)
    expect(next?.started).toBeGreaterThan(first!.time)
    expect(next?.phase).toBe('uncertain')
    for (let t = 0; t < 20; t++) expect(receive(sample(0.4), t)?.phase).not.toBe('moving')
  })
  test('les écouteurs et la minuterie disparaissent en veille, sans mesure ou à la sortie', () => {
    const doc = Object.assign(new EventTarget(), { hidden: false })
    let tick: (() => void) | undefined
    const host = Object.assign(new EventTarget(), {
      document: doc,
      setInterval(cb: () => void) {
        tick = cb
        return 1
      },
      clearInterval() {
        tick = undefined
      },
    })
    let t = 0
    const updates: string[] = []
    const stop = watchMotion(
      (status, reading) => updates.push(reading?.phase ?? status),
      host as unknown as Parameters<typeof watchMotion>[1],
      () => t,
    )
    const fire = () => {
      for (let i = 0; i < 120; i++) {
        host.dispatchEvent(Object.assign(new Event('devicemotion'), sample(0.3)))
        t += 0.05
      }
    }
    fire()
    expect(updates.at(-1)).toBe('moving')
    expect(updates.length).toBeLessThan(9)
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(tick).toBeUndefined()
    fire()
    expect(updates.at(-1)).toBe('hidden')
    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(updates.at(-1)).toBe('waiting')
    t += 7
    tick!()
    expect(updates.at(-1)).toBe('unavailable')
    expect(tick).toBeUndefined()
    stop()
    doc.dispatchEvent(new Event('visibilitychange'))
    fire()
    expect(updates.at(-1)).toBe('unavailable')
  })
})
