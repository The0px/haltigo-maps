import { describe, expect, test } from 'bun:test'
import { serviceCalendar } from '../server/import'
import { distance, inBelgium, track } from '../shared/geo'
import {
  clock,
  hhmm,
  isoDay,
  localTime,
  plusDay,
  preciseClock,
  startOfService,
  today,
} from '../shared/time'
import {
  connections,
  linePath,
  recentRides,
  requiresPreview,
  remainingJourney,
  refreshRide,
} from '../shared/journey'
import { fresh, passage, Timetable } from '../shared/metro'
import {
  tt,
  at,
  day,
  morning,
  network,
  station,
  access,
  waterloo,
  ride,
  visit,
  position,
  vehicle,
  feeds,
} from './network'

describe('Calendrier wallon', () => {
  test('exceptions du calendrier, ajout et suppression sur un dimanche', () => {
    const days = serviceCalendar(
      [{ service_id: 's', start_date: '20261212', end_date: '20261220', sunday: '1' }],
      [
        { service_id: 's', date: '20261213', exception_type: '2' },
        { service_id: 's', date: '20261214', exception_type: '1' },
        { service_id: 'bus', date: '20261215', exception_type: '1' },
      ],
      new Set(['s']),
    )
    expect(days).toEqual({ [day]: [], '2026-12-14': ['s'], '2026-12-20': ['s'] })
  })
  test('Bruxelles, passage à minuit et jours de changement d’heure', () => {
    expect(isoDay('20261213')).toBe(day)
    expect(clock(at('08:15'))).toBe('08:15')
    expect(preciseClock(at('08:15') + 5.9)).toBe('08:15:05')
    expect(today(startOfService(day) + hhmm('25:15:00'))).toBe(plusDay(day))
    expect(plusDay('2026-12-31')).toBe('2027-01-01')
    for (const d of ['2026-03-29', '2026-10-25']) {
      for (const h of ['00:00', '00:59', '01:15', '05:00', '23:59']) {
        const timestamp = localTime(d, h)
        expect(clock(timestamp)).toBe(h)
        expect(today(timestamp)).toBe(d)
      }
      expect(localTime(d, '00:00:45')).toBe(localTime(d, '00:00') + 45)
      expect(clock(startOfService(d) + hhmm('07:05'))).toBe('07:05')
    }
  })
  test('aperçu proposé hors service, jamais quand les métros roulent', () => {
    expect(tt.servicePreview(morning)).toBeNull()
    expect(tt.servicePreview(at('23:30'))).toBeGreaterThan(at('23:30'))
    expect(tt.servicePreview(localTime(tt.days.at(-1)!, '23:30'))).toBeNull()
  })
})
describe('Extrait LETEC livré avec le projet', () => {
  test('les seuls métros publiés et les deux quais de Tirou', () => {
    expect(tt.lines).toEqual(['M2', 'M3', 'M4'])
    expect(Object.values(network.stations)).toHaveLength(48)
    expect(Object.values(network.stations).filter((s) => s.name === 'Tirou')).toHaveLength(1)
    expect(
      Object.values(network.platforms).filter((p) => p.station === station('Tirou').id),
    ).toHaveLength(2)
    expect(network.trips).toHaveLength(5214)
    expect(tt.days.at(-1)).toBe('2027-02-14')
    expect(
      network.trips.every(
        (t) =>
          t.departures.length === network.patterns[t.pattern].stops.length &&
          t.departures.every((n, i, arr) => !i || n >= arr[i - 1]),
      ),
    ).toBe(true)
  })
  test('les tracés passent par chaque quai dans l’ordre réel', () => {
    for (const [index, p] of network.patterns.entries()) {
      const { offsets, path } = tt.tracks[index]
      expect(path.coords.every(inBelgium)).toBe(true)
      for (const [k, id] of p.stops.entries()) {
        if (k) expect(offsets[k]).toBeGreaterThan(offsets[k - 1])
        expect(distance(path.at(offsets[k]), network.platforms[id].coord)).toBeLessThan(12)
      }
    }
  })
  test('le trajet visualisé commence et finit au bon quai', () => {
    const displayed = track(linePath(tt, ride).coords)
    expect(distance(displayed.at(0), position(ride.from))).toBeLessThan(10)
    expect(distance(displayed.at(displayed.total), position(ride.to))).toBeLessThan(10)
    const offset = displayed.project(position(visit('Leernes'))).offset
    expect(distance(displayed.at(offset), position(visit('Leernes')))).toBeLessThan(10)
    expect(displayed.total).toBeGreaterThan(8000)
  })
  test('deux passages à la même minute restent distincts sur la carte', () => {
    const [a, b] = ride.run.visits
    expect(a.scheduled).toBe(b.scheduled)
    expect(tt.estimate(ride.run, passage(a, ride.run)).current?.station.name).toBe('Gare Centrale')
    expect(tt.estimate(ride.run, passage(b, ride.run)).current?.station.name).toBe('Sambre')
  })
})
describe('Itinéraires', () => {
  test('Waterloo → Fontaine en M2, tous les arrêts', () => {
    const journeys = connections(tt, morning, waterloo)
    expect(journeys.every((j) => j.rides.length === 1 && j.rides[0].run.line === 'M2')).toBe(true)
    expect(clock(journeys[0].board)).toBe('08:36')
    expect(clock(journeys[0].arrival)).toBe('08:55')
    expect(ride.run.visits.slice(ride.from.index, ride.to.index + 1).map((v) => v.station.name)).toEqual(
      [
        'Waterloo',
        'Palais',
        'Piges',
        'Dampremy',
        'Providence',
        'De Cartier',
        'Moulin',
        'Morgnies',
        'Leernes',
        'Paradis',
        'Fontaine',
      ],
    )
    expect(ride.to.index - ride.from.index).toBe(10)
  })
  test('Fontaine → Waterloo fonctionne dans le sens inverse', () => {
    const j = connections(tt, morning, { ...waterloo, start: waterloo.end, end: waterloo.start })[0]
    expect(clock(j.board)).toBe('08:24')
    expect(clock(j.arrival)).toBe('08:45')
    expect(j.rides[0].run.key).not.toBe(ride.run.key)
  })
  test('aucun M4 en imposant M2, même pour une origine desservie uniquement par M4', () => {
    const soleilmont = { ...waterloo, start: [access('Soleilmont')] }
    expect(connections(tt, morning, soleilmont)).toHaveLength(0)
    const journey = connections(tt, morning, { ...soleilmont, line: undefined })[0]
    expect(journey.rides.map((r) => r.run.line)).toEqual(['M4', 'M2'])
    expect(journey.rides[0].to.station.name).toBe('Waterloo')
    expect(journey.rides[1].from.departure - journey.rides[0].to.arrival).toBeGreaterThanOrEqual(150)
    expect(tt.closest(station('Soleilmont').coord, 'M2').every((s) => s.lines.includes('M2'))).toBe(true)
  })
  test('une correspondance reste rattachée au trajet choisi même après le départ du premier métro', () => {
    const route = connections(tt, morning, {
      ...waterloo,
      line: undefined,
      start: [access('Soleilmont')],
    })[0]
    const transfer = remainingJourney(route.rides[0], route)?.next
    expect(transfer?.from.station.name).toBe('Waterloo')
    expect(transfer?.run.line).toBe('M2')
    const live = feeds()
    live.updates.items.push({ date: day, trip: transfer!.run.trip.id, cancelled: true, stops: [] })
    expect(refreshRide(new Timetable(network, live, morning), transfer)?.run.cancelled).toBe(true)
    expect(remainingJourney(route.rides[1], route)?.next).toBeUndefined()
    expect(remainingJourney({ ...route.rides[0], to: route.rides[0].from }, route)).toBeUndefined()
  })
  test('la marche sur les deux côtés et la marge comptent dans les horaires', () => {
    const req = { ...waterloo, start: [access('Tirou', 360)], end: [access('Fontaine', 300)] }
    const j = connections(tt, morning, req)[0]
    expect([j.leave, j.board, j.arrival].map(clock)).toEqual(['08:24', '08:31', '09:00'])
    expect(clock(connections(tt, at('08:25'), req)[0].board)).toBe('09:01')
    expect(clock(connections(tt, at('08:25'), { ...req, margin: 0 })[0].board)).toBe('08:31')
  })
  test('récupération de la rame après être monté à Waterloo', () => {
    const recent = recentRides(tt, at('08:37'), waterloo.start, waterloo.end, 'M2')
    expect(recent[0].run.key).toBe(ride.run.key)
    expect(requiresPreview(ride, at('08:37'), false)).toBe(false)
    expect(requiresPreview(ride, morning, false)).toBe(true)
    expect(requiresPreview(ride, at('08:37'), true)).toBe(true)
    expect(recentRides(tt, at('08:50'), waterloo.start, waterloo.end, 'M2')).toHaveLength(0)
  })
})
describe('Temps réel', () => {
  test('l’observation remplace la position estimée une seule fois', () => {
    const v = visit('Leernes'),
      live = feeds(v.arrival)
    live.vehicles.items.push(vehicle(v))
    const t = new Timetable(network, live, v.arrival)
    const trains = t.trains(v.arrival, false).filter((x) => x.key === ride.run.key)
    expect(trains).toHaveLength(1)
    expect(trains[0].observation).toBeDefined()
    expect(trains[0].current?.station.name).toBe('Leernes')
    expect(trains[0].next?.station.name).toBe('Paradis')
    expect(t.trains(v.arrival, true).every((x) => !x.observation)).toBe(true)
    expect(fresh(live.vehicles, v.arrival + 126, 125)).toBe(false)
    expect(new Timetable(network, live, v.arrival + 126).observations).toHaveLength(0)
  })
  test('suppression via une alerte datée, sans modifier la desserte des autres jours', () => {
    const live = feeds()
    live.alerts.items.push({
      id: 'annulation',
      cancelled: true,
      title: 'Annulation',
      detail: '',
      lines: ['M2'],
      stations: [],
      trips: [{ date: day, id: ride.run.trip.id }],
      periods: [{ start: at('00:00'), end: at('23:59') }],
    })
    const t = new Timetable(network, live, morning)
    expect(t.day(day).find((r) => r.key === ride.run.key)?.cancelled).toBe(true)
    expect(t.atStation(ride.from.station.id, day, 'M2').some((d) => d.run.cancelled)).toBe(true)
    expect(clock(connections(t, morning, waterloo)[0].board)).toBe('09:06')
    expect(t.trains(at('08:45'), true).some((v) => v.key === ride.run.key)).toBe(false)
    expect(t.day(plusDay(day, 7)).some((v) => v.cancelled)).toBe(false)
  })
  test('retard propagé, arrêt sauté, retour aux horaires publiés en absence de donnée', () => {
    const live = feeds()
    const a = ride.from,
      b = visit('Piges'),
      c = visit('De Cartier')
    live.updates.items.push({
      date: day,
      trip: ride.run.trip.id,
      cancelled: false,
      stops: [
        { seq: ride.run.pattern.sequences[a.index], departure: a.scheduled + 120 },
        { stop: b.platform, state: 1 },
        { stop: c.platform, state: 2 },
      ],
    })
    const t = new Timetable(network, live, morning)
    const r = t.day(day).find((x) => x.key === ride.run.key)!
    expect(r.visits[a.index + 1].departure).toBe(visit('Palais').scheduled + 120)
    expect(r.visits[b.index].board).toBe(false)
    expect(r.visits[b.index].alight).toBe(false)
    expect(r.visits[c.index].updated).toBe(false)
    expect(r.visits[c.index].departure).toBe(c.scheduled)
    expect(connections(t, morning, { ...waterloo, end: [access('Piges')] })[0].board).toBe(at('09:06'))
  })
})
