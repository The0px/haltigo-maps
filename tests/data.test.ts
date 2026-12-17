import { test, expect, describe } from 'bun:test'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { createDecoder } from '../server/live'
import { icarPlace, photonPlace, walk, walkSeconds } from '../server/places'
import { stationOptions } from '../client/components/Planner'
import { cityStyle, vectorView } from '../client/map/style'
import { buildRails } from '../client/map/railNetwork'
import { concerns, concernsRide } from '../shared/alerts'
import { stepText } from '../shared/journey'
import { Timetable } from '../shared/metro'
import { tt, at, day, morning, network, station, visit, ride, position, feeds } from './network'

const decoder = createDecoder(network)
const header = { timestamp: { low: morning, high: 0 } }
const stop = visit('Leernes')
const routeId = Object.keys(network.routes).find((r) => network.routes[r] === 'M2')!
const trip = { routeId, tripId: ride.run.trip.id, startDate: '20261213' }
describe('Flux GTFS-RT', () => {
  test('le rang de la rame doit être confirmé par le quai, quel que soit le point de départ du comptage', () => {
    const [longitude, latitude] = position(stop)
    const target = (currentStopSequence?: number, stopId = stop.platform, currentStatus = 2) =>
      decoder.vehicles({
        header,
        entity: [
          {
            id: 'm',
            vehicle: {
              trip,
              position: { longitude, latitude },
              currentStopSequence,
              stopId,
              currentStatus,
            },
          },
        ],
      })[0].segmentEnd
    const seq = network.patterns[ride.run.trip.pattern].sequences[stop.index]
    expect(target(seq)).toBe(stop.index)
    expect(target(stop.index, stop.platform, 0)).toBe(stop.index)
    expect(target(seq, stop.platform, 1)).toBeUndefined()
    expect(target(999)).toBeUndefined()
    expect(target(seq, '')).toBeUndefined()
    expect(target(seq, visit('Waterloo').platform)).toBeUndefined()
    expect(target()).toBeUndefined()
  })
  test('lignes filtrées, champs numériques JSON et date du service', () => {
    const [longitude, latitude] = position(stop)
    const v = {
      trip,
      position: { longitude, latitude, bearing: 278, speed: 36 },
      timestamp: { low: stop.arrival, high: 0 },
      currentStatus: 1,
      stopId: stop.platform,
    }
    const parsed = decoder.vehicles({
      header,
      entity: [
        { id: 'm', vehicle: v },
        { id: 'bus', vehicle: { ...v, trip: { routeId: 'bus' } } },
        { id: 'vide', vehicle: { ...v, position: { latitude: 0, longitude: 0 } } },
      ],
    })
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toMatchObject({
      line: 'M2',
      time: stop.arrival,
      coord: [longitude, latitude],
      date: day,
      stop: stop.platform,
      bearing: 278,
      speed: 10,
    })
  })
  test('le point répété en tunnel perd son badge quand la course aurait dû progresser', () => {
    const decode = createDecoder(network)
    const v = visit('Leernes')
    const when = v.arrival + 40
    const [longitude, latitude] = tt.tracks[ride.run.trip.pattern].path.at(
      tt.tracks[ride.run.trip.pattern].offsets[v.index] - 160,
    )
    function read(timestamp: number, speed = 0, currentStatus = 0) {
      const feed = feeds(timestamp)
      feed.vehicles.items = decode.vehicles({
        header: { timestamp },
        entity: [
          {
            id: 'm',
            vehicle: {
              trip,
              position: { longitude, latitude, speed, bearing: 0 },
              timestamp,
              currentStatus,
              stopId: v.platform,
            },
          },
        ],
      })
      const t = new Timetable(network, feed, timestamp)
      return t.trains(timestamp, false).filter((train) => train.key === ride.run.key)
    }
    expect(read(when - 60)[0].observation).toBeDefined()
    expect(read(when - 25)[0].observation).toBeDefined()
    expect(read(when - 24)[0].observation).toBeUndefined()
    const estimated = read(when)
    expect(estimated).toHaveLength(1)
    expect(estimated[0].observation).toBeUndefined()
    expect(estimated[0].position).toEqual(tt.estimate(ride.run, when).position)
    expect(read(when + 2, 0, 1)[0].observation).toBeDefined()
    expect(read(when + 5, 12)[0].observation).toBeDefined()
    expect(read(when + 7)[0].observation?.unchangedSince).toBe(when + 7)
  })
  test('M2 · un écart de minutes écrit en secondes est corrigé uniquement à son quai et à sa date', () => {
    const seq = network.patterns[ride.run.trip.pattern].sequences[stop.index]
    const event = (seconds: number, delay: number, stopSequence = seq, startDate = trip.startDate) =>
      decoder.updates({
        header,
        entity: [
          {
            id: 'm',
            tripUpdate: {
              trip: { ...trip, startDate },
              stopTimeUpdate: [
                {
                  stopId: stop.platform,
                  stopSequence,
                  arrival: { time: stop.arrival + seconds, delay },
                  departure: { time: String(stop.departure + seconds), delay },
                },
              ],
            },
          },
        ],
      })[0].stops[0]
    expect(event(8, 480)).toMatchObject({ arrival: stop.arrival + 480, departure: stop.departure + 480 })
    expect(event(-2, -120).departure).toBe(stop.departure - 120)
    expect(event(480, 480).departure).toBe(stop.departure + 480)
    expect(event(12, 480).departure).toBe(stop.departure + 12)
    expect(event(8, 480, seq + 1).departure).toBe(stop.departure + 8)
    expect(event(8, 480, seq, '').departure).toBe(stop.departure + 8)
    expect(event(400, 24000).departure).toBe(stop.departure + 400)
  })
  test('une suppression prévaut sur les mises à jour en double', () => {
    const cancelled = { trip: { ...trip, scheduleRelationship: 3 } }
    const updates = decoder.updates({
      header,
      entity: [
        { id: 'old', tripUpdate: { trip, delay: 35 } },
        { id: 'cancel', tripUpdate: cancelled },
        { id: 'repeat', tripUpdate: { trip, delay: 45 } },
      ],
    })
    expect(updates).toHaveLength(1)
    expect(updates[0].cancelled).toBe(true)
    const live = feeds()
    live.updates.items = updates
    const t = new Timetable(network, live, morning)
    expect(t.day(day).find((v) => v.key === ride.run.key)?.cancelled).toBe(true)
    expect(concerns(t, morning).map((a) => a.id)).toContain(ride.run.key)
  })
  test('lecture d’un temps absolu et d’un arrêt non desservi', () => {
    const time = at('08:56')
    const [parsed] = decoder.updates({
      header,
      entity: [
        {
          id: 'm',
          tripUpdate: {
            trip,
            stopTimeUpdate: [
              { stopId: stop.platform, departure: { time: String(time) } },
              { stopId: ride.to.platform, scheduleRelationship: 1 },
            ],
          },
        },
      ],
    })
    expect(parsed.stops[0].departure).toBe(time)
    expect(parsed.stops[1].state).toBe(1)
  })
  test('déduplication des alertes, texte français, liens limités à LETEC', () => {
    const alert = {
      effect: 1,
      informedEntity: [{ trip }],
      activePeriod: [{ start: at('06:00'), end: at('12:00') }],
      headerText: {
        translation: [
          { language: 'nl', text: 'Test' },
          { language: 'fr', text: 'Course supprimée' },
        ],
      },
      url: { translation: [{ text: 'https://example.net/info' }] },
    }
    const alerts = decoder.alerts({
      header,
      entity: [
        { id: 'a', alert },
        { id: 'b', alert },
        { id: 'autre', alert: { informedEntity: [{ routeId: 'bus' }] } },
      ],
    })
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      title: 'Course supprimée',
      cancelled: true,
      lines: ['M2'],
      trips: [{ id: trip.tripId, date: day }],
    })
    expect(alerts[0].link).toBeUndefined()
  })
  test('alerte de quai sans route affectée explicitement', () => {
    const alerts = decoder.alerts({
      header,
      entity: [
        {
          id: 'test',
          alert: {
            informedEntity: [{ stopId: ride.from.platform }],
            url: { translation: [{ text: 'https://letec.be/Traffic/Detail/test' }] },
          },
        },
      ],
    })
    expect(concernsRide(alerts[0], ride)).toBe(true)
    expect(concernsRide({ ...alerts[0], stations: [station('Tirou').id] }, ride)).toBe(false)
    expect(concernsRide({ ...alerts[0], periods: [{ end: morning - 1 }] }, ride)).toBe(false)
    expect(alerts[0].lines).toEqual(['M2', 'M3', 'M4'])
    expect(alerts[0].stations).toEqual([ride.from.station.id])
    expect(alerts[0].link).toStartWith('https://letec.be/')
  })
})
describe('Carte, adresses et marche', () => {
  test('style vectoriel MapLibre valide et immeubles 3D', () => {
    const style = cityStyle()
    expect(validateStyleMin(style).map((x) => x.message)).toEqual([])
    const blocks = style.layers.find((v) => v.type === 'fill-extrusion')
    expect(blocks?.paint?.['fill-extrusion-opacity']).toBe(1)
    expect(24 - vectorView(2).zoomLevelsToOverscale).toBeLessThanOrEqual(14)
    expect(vectorView(3).pixelRatio).toBeLessThan(2)
    expect(vectorView(1).canvasContextAttributes.antialias).toBe(true)
  })
  test('les tronçons partagés ne sont tracés qu’une fois par ligne', () => {
    const rails = buildRails(tt).sections
    expect(rails.every((r) => new Set(r.lines).size === r.lines.length && r.coords.length > 1)).toBe(
      true,
    )
    expect(rails.some((r) => r.lines.join(',') === 'M2,M3,M4')).toBe(true)
  })
  test('priorité au nom exact et recherche sans accents', () => {
    const stations = Object.values(network.stations)
    expect(stationOptions(stations, 'fontaine', [station('Paradis').id])[0].name).toBe('Fontaine')
    expect(stationOptions(stations, 'Petria', [])[0].name).toBe('Pétria')
    expect(stationOptions(stations, 'leernes', [])[0].name).toBe('Leernes')
  })
  test('normalisation des numéros de maison et des points d’intérêt belges', () => {
    const geometry = { coordinates: position(ride.from) }
    expect(
      icarPlace({
        house: { name: '12', geometry },
        street: { name: 'Rue du Test' },
        zone: { name: 'Charleroi', ident: '6000' },
      })[0],
    ).toMatchObject({ name: 'Rue du Test 12', detail: '6000 Charleroi', source: 'icar' })
    expect(
      photonPlace({
        geometry,
        properties: { name: 'Place Verte', countrycode: 'BE', city: 'Charleroi', postcode: '6000' },
      })[0].name,
    ).toBe('Place Verte')
    expect(photonPlace({ geometry, properties: { countrycode: 'FR' } })).toEqual([])
  })
  test('instructions françaises et durée de marche arrondie prudemment', () => {
    expect(stepText({ type: 'turn', modifier: 'left', name: 'Rue du Parc' })).toBe(
      'Tourne à gauche sur Rue du Parc',
    )
    expect(stepText({ type: 'arrive', name: '' })).toBe('Tu es arrivé')
    expect(walkSeconds(307.4)).toBe(360)
  })
  test('rejet des coordonnées absentes ou hors périmètre avant appel externe', async () => {
    await expect(walk({ origin: [0, 0], points: [], mode: 'route' })).rejects.toThrow('invalides')
    await expect(walk({ origin: [3, 51], points: [position(stop)], mode: 'from' })).rejects.toThrow(
      '60 km',
    )
  })
})
