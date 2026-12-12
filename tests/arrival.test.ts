import { describe, expect, test } from 'bun:test'
import { connections, destinationArrival, recentRides, remainingJourney } from '../shared/journey'
import { Timetable } from '../shared/metro'
import { arrivalMinute, clock, hhmm, localTime, plusDay, today } from '../shared/time'
import type { Update } from '../shared/types'
import { access, at, day, feeds, morning, network, ride, tt, waterloo } from './network'

const midnight = at('00:00')
const byNine = { ...waterloo, arriveBy: at('09:00') }
const walking = { ...byNine, start: [access('Waterloo', 360)], end: [access('Fontaine', 300)] }

describe('Arriver à destination à l’heure', () => {
  test('dernier départ possible, puis alternatives de plus en plus tôt sur la même ligne', () => {
    const choices = connections(tt, midnight, byNine)
    expect(choices.slice(0, 3).map((j) => clock(j.leave))).toEqual(['08:36', '08:06', '07:36'])
    expect(choices[0].arrival).toBe(at('08:55'))
    expect(choices.every((j) => j.arrival <= byNine.arriveBy && j.rides[0].run.line === 'M2')).toBe(true)
    expect(connections(tt, midnight, { ...waterloo, arriveBy: at('08:55') })[0].leave).toBe(at('08:36'))
    expect(connections(tt, midnight, { ...waterloo, arriveBy: at('08:55') - 1 })[0].leave).toBe(
      at('08:06'),
    )
  })
  test('marche aux deux extrémités, marge avant de monter et départ encore accessible', () => {
    const [j] = connections(tt, midnight, walking)
    expect([j.leave, j.board, j.arrival].map(clock)).toEqual(['08:29', '08:36', '09:00'])
    expect(connections(tt, j.leave, walking)[0].id).toBe(j.id)
    expect(connections(tt, j.leave + 1, walking)).toHaveLength(0)
    expect(connections(tt, j.leave + 1, { ...walking, margin: 0 })[0].leave).toBe(at('08:30'))
    const longer = { ...walking, end: [access('Fontaine', 301)] }
    expect(connections(tt, midnight, longer)[0].board).toBe(at('08:06'))
  })
  test('si plusieurs stations donnent la même rame, on peut partir plus tard à pied', () => {
    const start = [access('Waterloo'), access('Piges', 60)]
    const [j] = connections(tt, morning, { ...byNine, start })
    expect(j.start.station.name).toBe('Piges')
    expect(j.leave).toBe(at('08:37'))
    expect(j.arrival).toBe(at('08:55'))
  })
  test('correspondance faisable et respect de la ligne imposée', () => {
    const request = { ...byNine, start: [access('Soleilmont')] }
    expect(connections(tt, morning, request)).toHaveLength(0)
    const [j] = connections(tt, morning, { ...request, line: undefined })
    expect(j.rides.map((r) => r.run.line)).toEqual(['M4', 'M2'])
    expect(j.rides[1].from.departure - j.rides[0].to.arrival).toBeGreaterThanOrEqual(150)
    expect([j.leave, j.arrival].map(clock)).toEqual(['08:23', '08:55'])
  })
  test('pas de trajet la veille, déjà manqué, ou après une échéance passée', () => {
    expect(connections(tt, midnight - 86400, { ...waterloo, arriveBy: at('04:45') })).toHaveLength(0)
    expect(connections(tt, at('08:37'), byNine)).toHaveLength(0)
    expect(connections(tt, at('09:01'), byNine)).toHaveLength(0)
  })
  test('date précise au-delà des prochains jours', () => {
    const date = plusDay(day, 7)
    const choices = connections(tt, morning, { ...waterloo, arriveBy: localTime(date, '09:00') })
    expect(choices[0].leave).toBe(localTime(date, '08:36'))
    expect(choices.every((j) => today(j.arrival) === date)).toBe(true)
  })
  test('une course ou la marche finale peut commencer la veille et finir le jour demandé', () => {
    const tomorrow = plusDay(day)
    for (const [board, walk] of [
      ['23:50', 0],
      ['23:40', 600],
    ] as const) {
      const trip = ride.run.trip
      const shift = hhmm(board) - trip.departures[ride.from.index]
      const lateTrip = {
        ...trip,
        departures: trip.departures.map((n) => n + shift),
        arrivals: trip.arrivals?.map((n) => n + shift),
      }
      const late = new Timetable({ ...network, trips: [lateTrip] }, undefined, morning)
      const arriveBy = localTime(tomorrow, '00:09')
      const request = { ...waterloo, end: [access('Fontaine', walk)], arriveBy }
      const [j] = connections(late, morning, request)
      expect(j.leave).toBe(at(board))
      expect(j.arrival).toBe(arriveBy)
      expect(connections(late, morning, { ...request, arriveBy: arriveBy - 1 })).toHaveLength(0)
    }
  })
  test('juste après le départ, une rame déjà empruntée peut être suivie si elle arrive à temps', () => {
    const aboard = (by: number) => recentRides(tt, at('08:37'), waterloo.start, waterloo.end, 'M2', by)
    expect(aboard(at('08:55'))[0].run.key).toBe(ride.run.key)
    expect(aboard(at('08:54'))).toHaveLength(0)
    expect(aboard(localTime(plusDay(day), '09:00'))).toHaveLength(0)
  })
  test('pendant le suivi, la marche finale reste comptée même sans tracé détaillé', () => {
    const [j] = connections(tt, morning, walking)
    const target = remainingJourney(j.rides[0], j)?.target
    expect(target).toEqual({ by: byNine.arriveBy, walkSeconds: 300 })
    expect(destinationArrival(target!, j.rides[0].to.arrival)).toBe(target!.by)
    expect(arrivalMinute(destinationArrival(target!, j.rides[0].to.arrival + 1)!)).toBe(at('09:01'))
    const normal = connections(tt, morning, waterloo)[0]
    expect(remainingJourney(normal.rides[0], normal)?.target).toBeUndefined()
  })
  test('le suivi retire la prévision si la correspondance est compromise', () => {
    const [j] = connections(tt, morning, {
      ...walking,
      start: [access('Soleilmont')],
      line: undefined,
    })
    const { target, next } = remainingJourney(j.rides[0], j)!
    expect(destinationArrival(target!, j.rides[0].to.arrival, next)).toBe(j.arrival)
    expect(destinationArrival(target!, next!.from.departure - 149, next)).toBeUndefined()
    const cancelled = { ...next!, run: { ...next!.run, cancelled: true } }
    expect(destinationArrival(target!, j.rides[0].to.arrival, cancelled)).toBeUndefined()
    expect(remainingJourney(j.rides[1], j)?.target).toEqual(target)
  })
  test('les retards, suppressions et arrêts sautés changent la dernière option', () => {
    const now = at('08:00')
    function latest(update: Partial<Update>) {
      const live = feeds(now)
      live.updates.items.push({
        trip: ride.run.trip.id,
        date: day,
        cancelled: false,
        stops: [],
        ...update,
      })
      return connections(new Timetable(network, live, now), now, byNine)[0]
    }
    expect(latest({ delay: 300 }).arrival).toBe(byNine.arriveBy)
    expect(latest({ delay: 301 }).board).toBe(at('08:06'))
    expect(latest({ cancelled: true }).board).toBe(at('08:06'))
    expect(latest({ stops: [{ stop: ride.to.platform, state: 1 }] }).board).toBe(at('08:06'))
  })
})
