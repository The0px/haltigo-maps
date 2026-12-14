import { expect, test } from 'bun:test'
import { departureAt, passageAt, passageWindow } from '../shared/passage'

function station(arrival: number, departure = arrival, skipped = false) {
  return { arrival, departure, skipped }
}
type Stop = ReturnType<typeof station>
const served = (s: Stop) => !s.skipped
const stops = (...times: number[]) => times.map((t) => station(t))
const times = (calls: Stop[]) => calls.map((_, i) => passageAt(calls, i, served))

test('répartit les arrêts à la même minute, y compris au terminus', () => {
  expect(times(stops(0, 0, 0, 60))).toEqual([0, 20, 40, 60])
  expect(times(stops(0, 60, 60))).toEqual([0, 30, 60])
  expect(times(stops(0, 0, 60, 60))).toEqual([0, 20, 40, 60])
  expect(times(stops(0, 0, 300))).toEqual([0, 30, 300])
  expect(times(stops(0, 60, 60, 60, 60))).toEqual([0, 15, 30, 45, 60])
  expect(times(stops(0, 0))).toEqual([0, 0])
})

test('ralentit puis marque chaque arrêt, sans retour en arrière ni modification des horaires', () => {
  const calls = stops(0, 0, 60, 60)
  let previous = 0
  for (let at = 0; at <= 60; at += 0.125) {
    const { prior, index, t } = passageWindow(calls, at, served)!
    const position = prior + (index - prior) * t
    expect(position).toBeGreaterThanOrEqual(previous)
    expect(position - previous).toBeLessThan(0.02)
    previous = position
  }
  for (const [i, t] of times(calls).entries()) {
    expect(passageWindow(calls, t, served)).toMatchObject({ index: i, t: 1 })
    expect(departureAt(calls, i, served)).toBe(t)
  }
  expect(calls).toEqual(stops(0, 0, 60, 60))
})

test('respecte le temps de stationnement annoncé et saute le quai fermé', () => {
  const calls = [station(0, 15), station(15, 15, true), station(15), station(75, 96), station(180)]
  expect(times(calls)).toEqual([0, 15, 45, 75, 180])
  expect(passageWindow(calls, 14, served)).toMatchObject({ index: 0, next: 2, t: 1, waiting: true })
  expect(passageWindow(calls, 16, served)?.index).toBe(2)
  expect(passageWindow(calls, 44, served)).toMatchObject({ index: 2, t: 1 })
  expect(passageWindow(calls, 74, served)!.t).toBeLessThan(1)
  for (const t of [75, 82, 96]) expect(passageWindow(calls, t, served)).toMatchObject({ index: 3, t: 1 })
  expect(passageWindow(calls, 96.01, served)?.index).toBe(4)
  expect(passageWindow(calls, 181, served)?.done).toBeTrue()
})
