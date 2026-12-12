import { describe, expect, test } from 'bun:test'
import { journeyNotice, rideProgress, type Fix, type Progress } from '../shared/tracking'
import { type Visit } from '../shared/metro'
import { distance } from '../shared/geo'
import { at, position, ride, tt, vehicle, visit } from './network'

const leernes = visit('Leernes'),
  paradis = visit('Paradis'),
  fontaine = ride.to
const fix = (v: Visit, overrides: Partial<Fix> = {}): Fix => ({
  coord: position(v),
  time: v.arrival,
  accuracy: 6,
  ...overrides,
})
const gps = (v: Visit, previous?: Progress) =>
  rideProgress(tt, ride, v.arrival, fix(v), undefined, previous)
const { path, offsets } = tt.tracks[ride.run.trip.pattern]
describe('Arrêt par arrêt', () => {
  test('le trajet simulé respecte chaque arrêt, y compris la destination', () => {
    let prev: Progress | undefined
    for (const stop of ride.run.visits.slice(ride.from.index, ride.to.index + 1)) {
      const current = rideProgress(tt, ride, stop.departure, fix(leernes), vehicle(leernes), prev, true)
      expect(current.source).toBe('preview')
      expect(current.current?.station.id).toBe(stop.station.id)
      expect(current.remaining).toBe(ride.to.index - stop.index)
      expect(journeyNotice(ride, current, 'all')).toBeUndefined()
      prev = current
    }
    expect(prev?.completed).toBe(true)
  })
  test('Leernes puis Paradis puis Fontaine avec des mesures du téléphone', () => {
    const a = gps(leernes)
    expect(a.source).toBe('gps')
    expect(a.current?.station.name).toBe('Leernes')
    expect(a.next?.station.name).toBe('Paradis')
    expect(a.remaining).toBe(2)
    expect(a.completed).toBe(false)
    expect(journeyNotice(ride, a, 'arrival')).toBeUndefined()
    expect(journeyNotice(ride, a, 'all')?.body).toContain('Paradis')
    const b = gps(paradis, a)
    expect(b.remaining).toBe(1)
    expect(journeyNotice(ride, b, 'arrival')?.body).toContain('Prépare-toi')
    const c = gps(fontaine, b)
    expect(c.completed).toBe(true)
    expect(c.remaining).toBe(0)
    expect(c.next).toBeUndefined()
    expect(journeyNotice(ride, c, 'arrival')?.body).toContain('Descends ici')
    expect(journeyNotice(ride, c, 'arrival')?.key).toBe(journeyNotice(ride, c, 'all')?.key)
  })
  test('entre deux stations, ne pas annoncer un arrêt comme atteint', () => {
    const time = at('08:53')
    const coord = path.at((offsets[leernes.index] + offsets[paradis.index]) / 2)
    const p = rideProgress(tt, ride, time, { coord, time, accuracy: 10 })
    expect(p.current).toBeUndefined()
    expect(p.last.station.name).toBe('Leernes')
    expect(p.next?.station.name).toBe('Paradis')
    expect(p.toNext).toBeGreaterThan(300)
    expect(journeyNotice(ride, p, 'all')).toBeUndefined()
  })
  test('préalerte même si la mesure saute le quai de Paradis, avec une seule clé', () => {
    const time = paradis.arrival + 18
    const p = rideProgress(tt, ride, time, {
      coord: path.at(offsets[paradis.index] + 260),
      time,
      accuracy: 11,
    })
    expect(p.current).toBeUndefined()
    const notice = journeyNotice(ride, p, 'arrival')
    expect(notice?.body).toContain('Fontaine')
    expect(notice?.key).toBe(journeyNotice(ride, gps(paradis), 'all')?.key)
  })
  test('un retard observé ajuste l’arrivée estimée', () => {
    const time = leernes.arrival + 180
    const p = rideProgress(tt, ride, time, fix(leernes, { time }))
    expect(p.arrival).toBe(fontaine.arrival + 180)
    expect(p.completed).toBe(false)
  })
  test('halte supprimée, pas de fausse alerte', () => {
    const cancelled = { ...ride, run: { ...ride.run, cancelled: true } }
    const skipped = { ...ride, to: { ...fontaine, skipped: true } }
    const p = gps(fontaine)
    expect(journeyNotice(cancelled, p, 'all')).toBeUndefined()
    expect(journeyNotice(skipped, p, 'all')).toBeUndefined()
  })
})
describe('Fiabilité des mesures', () => {
  test('le GPS personnel prime sur une rame signalée ailleurs', () => {
    const report = { ...vehicle(paradis), time: leernes.arrival }
    const p = rideProgress(tt, ride, leernes.arrival, fix(leernes), report)
    expect(p.source).toBe('gps')
    expect(p.current).toBe(leernes)
  })
  test('signal faible en tunnel, relève avec la rame TEC sélectionnée uniquement', () => {
    const poor = fix(leernes, { accuracy: 250 })
    const p = rideProgress(tt, ride, leernes.arrival, poor, vehicle(leernes))
    expect(p.source).toBe('tec')
    expect(p.current).toBe(leernes)
    expect(journeyNotice(ride, p, 'all')?.title).toContain('Leernes')
    for (const change of [
      { trip: 'autre' },
      { date: '2026-12-12' },
      { line: 'M4' },
      { time: leernes.arrival - 71 },
    ]) {
      const q = rideProgress(tt, ride, leernes.arrival, poor, { ...vehicle(leernes), ...change })
      expect(q.observed).toBe(false)
      expect(journeyNotice(ride, q, 'all')).toBeUndefined()
    }
  })
  test('une position d’avant Waterloo ne signifie pas que le voyageur est hors du tracé', () => {
    const tirou = visit('Tirou')
    const p = rideProgress(tt, ride, tirou.arrival, undefined, vehicle(tirou))
    expect(p.source).toBe('waiting')
    expect(p.current).toBeUndefined()
    expect(journeyNotice(ride, p, 'all')).toBeUndefined()
  })
  test('une position TEC incompatible avec son arrêt est écartée', () => {
    const report = { ...vehicle(leernes), stop: visit('Dampremy').platform }
    const p = rideProgress(tt, ride, leernes.arrival, undefined, report)
    expect(p.source).toBe('conflict')
    expect(p.observed).toBe(false)
    expect(p.current).toBeUndefined()
    expect(journeyNotice(ride, p, 'all')).toBeUndefined()
  })
  test('perte de signal, dernière position puis horaire indicatif sans annonce', () => {
    const last = gps(leernes)
    const stale = rideProgress(tt, ride, leernes.arrival + 20, fix(leernes), undefined, last)
    expect(stale.source).toBe('lost')
    expect(stale.last).toBe(leernes)
    expect(stale.current).toBeUndefined()
    expect(stale.coord).toEqual(last.coord)
    const estimated = rideProgress(tt, ride, fontaine.arrival, fix(leernes), undefined, stale)
    expect(estimated.source).toBe('timetable')
    expect(journeyNotice(ride, estimated, 'all')).toBeUndefined()
  })
  test('aberration du GPS de plus d’un kilomètre en une seconde', () => {
    const prev = gps(leernes)
    const time = leernes.arrival + 1
    const p = rideProgress(tt, ride, time, fix(fontaine, { time }), undefined, prev)
    expect(p.current).toBe(leernes)
    expect(p.completed).toBe(false)
    expect(journeyNotice(ride, p, 'arrival')).toBeUndefined()
  })
  test('une mesure hors tracé reste visible sans se caler sur une station', () => {
    const poor = fix(leernes, { coord: [4.35, 50.51] })
    const p = rideProgress(tt, ride, leernes.arrival, poor)
    expect(p.source).toBe('outside')
    expect(p.current).toBeUndefined()
    expect(p.coord).toBe(poor.coord)
    expect(journeyNotice(ride, p, 'all')).toBeUndefined()
  })
  test('l’hystérésis évite de quitter prématurément le quai au premier petit décalage', () => {
    const prev = gps(leernes)
    const time = leernes.arrival + 3,
      coord = path.at(offsets[leernes.index] + 48)
    expect(distance(position(leernes), coord)).toBeGreaterThan(37)
    const p = rideProgress(tt, ride, time, fix(leernes, { time, coord }), undefined, prev)
    expect(p.current).toBe(leernes)
  })
})
