import { describe, expect, test } from 'bun:test'
import { androidProgress, activeRide, isAndroid, type NativeTrip } from '../client/android'
import { androidAvailable, androidJourney } from '../client/components/AndroidJourney'
import { stationEntrances, stationReference } from '../client/city/access'
import { walkingAccess } from '../client/routing'
import { nativeFoot } from '../shared/footGuidance'
import { connections } from '../shared/journey'
import { walkProgress } from '../shared/walking'
import type { Walk } from '../shared/types'
import { at, morning, ride, station, tt, waterloo } from './network'

const start = station('Palais').coord
const platform = station('Waterloo')
const doors = stationEntrances(platform.id)
const walk: Walk = {
  path: [start, doors[0]],
  distance: 620,
  duration: 540,
  steps: [
    { type: 'depart', coord: start, distance: 620, name: '' },
    { type: 'arrive', coord: doors[0], distance: 0, name: '' },
  ],
  streets: { roads: [1, 2], paths: [] },
}

describe('transfert local vers Android', () => {
  test('envoie uniquement la course, les étapes et la limite d’arrivée', () => {
    const deadline = at('10:15')
    const message = JSON.parse(androidJourney({ rides: [ride], before: walk, deadline }))
    expect(androidAvailable()).toBe(false)
    expect(message.type).toBe('journey.v1')
    expect(message.deadline).toBe(deadline)
    expect(message.rides).toEqual([
      {
        line: 'M2',
        date: ride.run.date,
        trip: ride.run.trip.id,
        from: ride.from.index,
        to: ride.to.index,
        start: ride.from.station.id,
        end: ride.to.station.id,
      },
    ])
    expect(Object.keys(message.before).sort()).toEqual(['cues', 'duration', 'path'])
    expect(message.before.cues[0].at).toBe(0)
    expect(message.before.cues[1].at).toBeGreaterThan(300)
    expect(message.after).toBeUndefined()
  })
  test('les pictogrammes de marche suivent la manœuvre dans toutes les langues', () => {
    const before = {
      ...walk,
      steps: [
        walk.steps[0],
        ...['left', 'slight right', 'uturn'].map((modifier) => ({
          ...walk.steps[0],
          type: 'turn',
          modifier,
        })),
        walk.steps[1],
      ],
    }
    for (const language of ['fr', 'nl', 'de', 'en'] as const) {
      expect(nativeFoot(before, language)?.cues.map((step) => step.direction)).toEqual([
        'start',
        'left',
        'slight right',
        'uturn',
        'end',
      ])
    }
  })
  test('accepte une marche sans rame et ignore une marche de zéro mètre', () => {
    const message = JSON.parse(androidJourney({ before: walk, after: { ...walk, distance: 0 } }))
    expect(message.rides).toEqual([])
    expect(message.before.path).toEqual(walk.path)
    expect(message.after).toBeUndefined()
  })
})

describe('retour du suivi Android vers la carte', () => {
  const trip: NativeTrip = {
    stage: 'RIDE',
    title: 'M2',
    detail: 'Prochain arrêt',
    source: 'TEC',
    label: 'TEC',
    progress: 385,
    index: ride.from.index + 1,
    current: ride.from.index + 1,
    measured: morning,
    eta: ride.to.arrival,
    ride: {
      trip: ride.run.trip.id,
      date: ride.run.date,
      from: ride.from.index,
      to: ride.to.index,
      key: ride.run.key,
      line: ride.run.line,
    },
  }
  test('reprend la même course et le bon quai avec la date réelle du relevé', () => {
    expect(isAndroid()).toBe(false)
    expect(activeRide(tt, trip)?.run.key).toBe(ride.run.key)
    const p = androidProgress(tt, ride, trip)!
    expect(p.current?.station).toEqual(ride.run.visits[ride.from.index + 1].station)
    expect(p.next?.index).toBe(ride.from.index + 2)
    expect(p.offset).toBe(tt.tracks[ride.run.trip.pattern].offsets[ride.from.index + 1])
    expect(p.measured).toBe(morning)
    expect(p.observed).toBe(true)
  })
  test('aucune estimation, correction ou position hors ligne ne confirme l’arrivée', () => {
    for (const source of ['USER', 'CLOCK', 'SENSOR', 'STALE'] as const) {
      const p = androidProgress(tt, ride, { ...trip, stage: 'ALIGHT', source, current: ride.to.index })
      expect(p?.observed).toBe(false)
      expect(p?.completed).toBe(true)
    }
    const p = androidProgress(tt, ride, { ...trip, current: ride.to.index, away: true })
    expect(p?.observed).toBe(false)
    expect(p?.completed).toBe(false)
    expect(androidProgress(tt, ride, { ...trip, stage: 'WALK' })).toBeUndefined()
    const other = { ...trip, ride: { ...trip.ride!, key: 'missing' } }
    expect(activeRide(tt, other)).toBeUndefined()
    expect(androidProgress(tt, ride, other)).toBeUndefined()
  })
  test('la marche envoie le choix des capteurs et les alertes, sans les données capteur', () => {
    const payload = JSON.parse(
      androidJourney(
        { before: walk, rides: [ride] },
        { aboard: false, voice: true, sensors: false, stops: false },
      ),
    )
    expect(payload).toMatchObject({ aboard: false, voice: true, sensors: false, stops: false })
    expect(payload.fix).toBeUndefined()
    expect(payload.before.streets).toBeUndefined()
  })
})

describe('accès souterrain et choix du M2', () => {
  test('entrée, autre porte et quai gardent le départ pendant la perte du signal', () => {
    const arrival = at('08:34')
    for (const point of [...doors, platform.coord]) {
      const fix = { coord: point, accuracy: 6, time: arrival }
      const reference = stationReference(platform, point)
      const good = walkProgress(walk, arrival, fix, reference)
      expect(good).toMatchObject({ source: 'gps', atStation: true })
      const access = walkingAccess(undefined, platform.id, start, good, 0)
      for (const next of [
        walkProgress(walk, arrival + 19, fix, reference),
        walkProgress(walk, arrival, { ...fix, accuracy: 150 }, reference),
        walkProgress(walk, arrival),
      ]) {
        const saved = walkingAccess(access, platform.id, start, next, Infinity)
        expect(saved).toMatchObject({ atStation: true, remaining: 0 })
        const [chosen] = connections(tt, arrival + 19, {
          ...waterloo,
          start: [{ station: platform, duration: saved?.remaining ?? 540, distance: 0 }],
        })
        expect(chosen.board).toBe(at('08:36'))
        expect(next.source).not.toBe('gps')
      }
    }
  })
  test('quitter la station ou changer de trajet libère la progression', () => {
    const held = { station: platform.id, origin: start, remaining: 0, atStation: true }
    const off = walkProgress(walk, morning, {
      coord: station('Fontaine').coord,
      accuracy: 6,
      time: morning,
    })
    expect(walkingAccess(held, platform.id, start, off, 150)).toBeUndefined()
    expect(walkingAccess(held, platform.id, start, undefined, 0)).toBeUndefined()
    expect(walkingAccess(held, 'x', start, walkProgress(walk, morning), 0)).toBeUndefined()
    expect(walkingAccess(held, platform.id, doors[1], walkProgress(walk, morning), 0)).toBeUndefined()
  })
})
