import { describe, expect, test } from 'bun:test'
import { coverageFor, relatedAreas, type Area } from '../client/transit/coverage'
import {
  areaInterval,
  journeyPhase,
  liveWindow,
  serviceInterval,
  pollAfter,
} from '../client/transit/live'

describe('Continuité pendant les gestes de carte', () => {
  const view: Area = { center: [4.355, 50.846], radius: 820, zoom: 15 }
  test('un pincement ou une petite translation ne relance pas le chargement', () => {
    const area = coverageFor(view)
    expect(area.radius).toBeGreaterThan(view.radius)
    for (const radius of [1080, 790, 570, 520, 840])
      expect(coverageFor({ ...view, radius }, area)).toBe(area)
    expect(coverageFor({ ...view, center: [4.356, 50.846] }, area)).toBe(area)
    expect(coverageFor({ ...view, radius: 2040 }, area)).not.toBe(area)
    expect(coverageFor({ ...view, center: [4.445, 50.412] }, area)).not.toBe(area)
  })
  test('le plan précédent reste visible uniquement sur une zone, une date et des filtres compatibles', () => {
    const a = { ...view, operator: 'stib' as const, mode: 'tram' as const, tracks: true }
    expect(relatedAreas(a, { ...a, radius: 2950 })).toBe(true)
    expect(relatedAreas(a, { ...a, operator: 'delijn' })).toBe(false)
    expect(relatedAreas(a, { ...a, mode: 'bus' })).toBe(false)
    expect(relatedAreas(a, { ...a, at: 1 })).toBe(false)
    expect(relatedAreas(a, { ...a, line: 'stib:82' })).toBe(false)
    expect(relatedAreas(a, { ...a, center: [3.71, 51.036] })).toBe(false)
    expect(relatedAreas(a, undefined)).toBe(false)
  })
  test('couverture bornée à quinze kilomètres sans nouvelle requête à chaque zoom éloigné', () => {
    const far = coverageFor({ ...view, radius: 35000 })
    expect(far.radius).toBe(15000)
    expect(coverageFor({ ...view, radius: 15000 }, far)).toBe(far)
    expect(coverageFor(view, far).radius).toBeLessThan(2000)
  })
  test('la fiche réduite garde le statut de la course, même sans point sur la carte', () => {
    const bus = { operator: 'stib', mode: 'bus' } as const
    const trip = { partial: false, playable: true, departure: 100, arrival: 200 }
    const current = { done: false, waiting: false, pendingDeparture: false }
    // A real-time position can keep a delayed bus in service past its timetable.
    expect(journeyPhase(bus, trip, current, 210).message).toBeUndefined()
    const done = { ...current, done: true }
    expect(journeyPhase(bus, trip, done, 210).message).toBe('Cette course est terminée.')
    expect(journeyPhase(bus, trip, undefined, 120).message).toBe('Course supprimée')
    expect(journeyPhase(bus, { ...trip, partial: true }, current, 94).later).toBe(true)
    const train = { operator: 'sncb', mode: 'train' } as const
    expect(journeyPhase(train, trip, done, 230).message).toContain('Arrivée estimée')
    expect(journeyPhase(train, trip, { ...current, pendingDeparture: true }, 120).message).toBe(
      'Départ à confirmer',
    )
  })
  test('la fréquence dépend du flux disponible et de la proximité du départ', () => {
    expect(liveWindow(0, 10000)).toBe(true)
    expect(liveWindow(11000, 10000)).toBe(true)
    expect(liveWindow(10000 + 86400, 10000)).toBe(false)
    expect(serviceInterval('tec', true)).toBe(5000)
    expect(serviceInterval('tec', false)).toBeGreaterThan(5000)
    expect(serviceInterval('sncb', true)).toBe(5000)
    expect(serviceInterval('sncb', false)).toBe(30000)
    expect(serviceInterval('delijn', true)).toBe(30000)
    expect(areaInterval(undefined, 1200, false)).toBe(5000)
    expect(areaInterval('tec', 15000, false)).toBe(10000)
    expect(areaInterval('stib', 1200, false)).toBe(15000)
    expect(areaInterval('tec', 1200, true)).toBe(0)
    expect(pollAfter(5000, 900, false)).toBe(4100)
    expect(pollAfter(5000, 6000, false)).toBe(1000)
    expect(pollAfter(5000, 500, true)).toBeGreaterThanOrEqual(10000)
  })
})
