import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { cutShape, hasAlignment, routeSegments } from '../shared/routeShape'
import { crossings, refineJourney } from '../client/transit/journeyWalks'
import { connectionKey, journeyChoice } from '../client/transit/live'
import { lookupNames } from '../server/transit/stations'
import { placeStops } from '../server/transit/shapeStops'
import { buildFeed, stopLabel } from '../server/transit/import'
import { Belgium, Schedule, station } from '../server/transit/network'
import {
  publicStops,
  searchNetwork,
  timetable,
  lineView,
  viewTrip,
  tripProgress,
  area,
} from '../server/transit/explore'
import { connections } from '../server/transit/router'
import { localFootGraph } from '../server/foot'
import type { Coord } from '../shared/types'
import { distinctVehicles } from '../server/live'
import { tecClient } from '../server/bmc'
import { TecQuota } from '../server/quota'
import { nativeDisplay } from '../server/transit/mobile'
import { RealtimeFeed, callTime, bridgeRailGaps } from '../server/transit/realtime'
import { networksFor, parseQuery } from '../server/transit/query'
import { alignPlatform, throughPlatform, trainGeometry } from '../server/transit/railway'
import { clock, nowSeconds, localTime, plusDay } from '../shared/time'
import { setLanguage } from '../shared/i18n'
import {
  stopTile,
  nextPassageTime,
  currentDeparture,
  forecastDelay,
  applyProgress,
  displayedCoord,
  courseOf,
  movingService,
  serviceProgress,
  type Operator,
  type TransitRequests,
} from '../shared/transit'
import { TransportStop, ServiceStatus, minuteDifference } from '../client/transit/common'
import {
  localStop,
  localStation,
  mergeStops,
  saveStop,
  savedDepartures,
} from '../client/transit/favorites'
import { transitCommand } from '../client/android'
import { boardingOptions, followingOnDevice, rideOffset } from '../client/transit/TransitTracking'
import { distance, bearing, turnAngle } from '../shared/geo'

test('S19 4030 · recale Marchienne entre le passage à Roux et l’arrivée à Charleroi sans inventer de relevé', () => {
  const seconds = (minutes: number) => minutes * 60
  const times: [number, number][] = [
    [13, 14],
    [17, 18],
    [22, 22],
  ].map(([a, d]) => [seconds(a), seconds(d)])
  const calls: Parameters<typeof bridgeRailGaps>[0] = [
    { arrival: seconds(32), departure: seconds(33) },
    {},
    { arrival: seconds(42), departure: seconds(42) },
  ]
  bridgeRailGaps(calls, 3, (i) => times[i])
  expect(calls[0].departure).toBe(seconds(33))
  expect(calls[1].estimated).toBeTrue()
  expect(calls[1].arrival).toBeGreaterThan(seconds(36))
  expect(calls[1].departure).toBeLessThan(seconds(38))
  expect(calls[2]).toEqual({ arrival: seconds(42), departure: seconds(42) })
  const open = [calls[0], {}, {}]
  bridgeRailGaps(open, 3, (i) => times[i])
  expect(open[2]).toMatchObject({ estimated: true, arrival: seconds(41) })
  const skipped = [calls[0], { skipped: true }, calls[2]]
  bridgeRailGaps(skipped, 3, (i) => times[i])
  expect(skipped[1]).toEqual({ skipped: true })
})
const root = mkdtempSync(join(tmpdir(), 'haltigo-transit-'))
const day = '2026-12-14'
const at = (hhmm: string) => localTime(day, hhmm)
const now = at('07:51')
const systems: Schedule[] = []
let net: Belgium
const spec: Record<Operator, string> = {
  tec: 'bus,3,A1,CHARLEROI Airport - Gare Centrale,FFCC00',
  sncb: 'rail,2,IC,Charleroi-Central -- Bruxelles-Midi,0068A6',
  stib: 'metro,1,6,GARE DU MIDI - ARTS-LOI,17459C',
  delijn: 'tram,0,T2,Gent Sint-Pietersstation - Korenmarkt,FFF000',
}
const stops: Record<Operator, string> = {
  tec: 'A,CHARLEROI Airport,4.459,50.460,,\nB,CHARLEROI Gare Centrale - Quai 02 (M),4.4380,50.406,,02 (M)',
  sncb: 'A,Charleroi-Central,4.4381,50.406,,\nB,Bruxelles-Midi,4.3367,50.8355,MIDI,2\nC,Bruxelles-Midi,4.3368,50.8355,MIDI,5',
  stib: '0012,Gare du Midi,4.337,50.8355,,\n0013,Porte de Hal,4.343,50.833,,\n0014,Arts-Loi,4.369,50.845,,',
  delijn: 'A,Gent Sint-Pietersstation perron 3,3.71,51.036,,3\nB,Korenmarkt,3.721,51.055,,',
}
const calls: Record<Operator, string> = {
  tec: 'first,1,A,08:00:00\nfirst,3,B,08:11:00',
  sncb: 'first,3,B,09:10:00\nlater,1,A,08:50:00\nfirst,1,A,08:20:00\nlater,3,B,09:40:00',
  stib: 'first,1,0012,09:18:00\nfirst,3,0013,09:20:00\nfirst,4,0014,09:30:00',
  delijn: 'first,1,A,25:10:00\nfirst,3,B,25:20:00',
}
function archive(id: Operator) {
  const route = spec[id].split(',')[0]
  const data: Record<string, string> = {
    routes: 'route_id,route_type,route_short_name,route_long_name,route_color\n' + spec[id],
    stops: 'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code\n' + stops[id],
    trips:
      'route_id,service_id,trip_id,trip_headsign,shape_id,trip_short_name\n' +
      route +
      ',work,first,,shape,123' +
      (id === 'sncb' ? '\nrail,work,later,,shape,456' : ''),
    stop_times: 'trip_id,stop_sequence,stop_id,departure_time\n' + calls[id],
    calendar:
      'service_id,start_date,end_date,monday,tuesday,wednesday,thursday,friday,saturday,sunday\nwork,20261214,20261216,1,1,0,0,0,0,0',
    calendar_dates: 'service_id,date,exception_type\nwork,20261215,2\nwork,20261216,1',
    translations:
      'table_name,field_name,field_value,language,translation\nstops,stop_name,Bruxelles-Midi,nl,Brussel-Zuid\nstops,stop_name,Bruxelles-Midi,de,Brüssel-Süd\nroutes,route_long_name,GARE DU MIDI - ARTS-LOI,nl,ZUIDSTATION - KUNST-WET',
  }
  if (id === 'stib')
    data.shapes =
      'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nshape,50.833,4.343,2\nother,50.9,4.35,1\nshape,50.845,4.369,4\nshape,50.8355,4.337,1\nshape,50.838,4.351,3'
  return data
}
function stream(data: Record<string, string>) {
  return (member: string) =>
    member in data
      ? (async function* () {
          const bytes = new TextEncoder().encode('\uFEFF' + data[member].replaceAll('\n', '\r\n'))
          for (let i = 0; i < bytes.length; i += 7) yield bytes.subarray(i, i + 7)
        })()
      : undefined
}
function feed(id: Operator) {
  return systems.find((s) => s.id === id)!
}
function rt(id: Operator, time = now) {
  return new RealtimeFeed(feed(id), undefined, () => time)
}
const path = (id: Operator) => join(root, id + '.sqlite')
beforeAll(async () => {
  for (const id of Object.keys(spec) as Operator[]) {
    const summary = await buildFeed(id, stream(archive(id)), now, path(id))
    expect(summary.lines).toBe(1)
    expect(summary.first).toBe(day)
    systems.push(new Schedule(id, path(id)))
  }
  net = new Belgium(systems)
})
afterAll(() => {
  for (const n of systems) n.close()
  rmSync(root, { recursive: true, force: true })
})

describe('Horaires belges', () => {
  test('le TEC applique les secondes du retard, les autres réseaux gardent leurs heures absolues', () => {
    for (const operator of ['tec', 'sncb'] as const) {
      const current = at('07:58')
      const run = feed(operator).find('first', day)!
      const time = operator === 'tec' ? at('08:00') : at('08:20')
      const live = rt(operator, current)
      live.gtfs('updates', {
        header: { timestamp: current },
        entity: [
          {
            id: 'first',
            tripUpdate: {
              trip: { tripId: 'first', startDate: '20261214' },
              stopTimeUpdate: [
                { stopSequence: 1, stopId: 'A', departure: { time: time + 5, delay: 300 } },
              ],
            },
          },
        ],
      })
      expect(callTime(run, 0, true)).toMatchObject({
        scheduled: time,
        departure: time + (operator === 'tec' ? 300 : 5),
        status: 'updated',
      })
      expect(callTime(run, 0).departure).toBe(callTime(run, 0, true).departure)
      feed(operator).rt = undefined
    }
  })
  test('De Lijn et SNCB · un bulletin récent ne rajeunit pas une ancienne prévision de la même course', () => {
    for (const operator of ['delijn', 'sncb'] as const) {
      const db = feed(operator)
      const run = db.find('first', day)!
      const start = callTime(run, 0).scheduled
      let clock = start
      const live = new RealtimeFeed(db, undefined, () => clock)
      function update(timestamp: number, delay: number, scheduleRelationship = 0) {
        live.gtfs('updates', {
          header: { timestamp: clock },
          entity: [
            {
              id: 'first',
              tripUpdate: {
                trip: { tripId: 'first', startDate: '20261214', scheduleRelationship },
                timestamp,
                stopTimeUpdate: [{ stopSequence: 1, stopId: 'A', departure: { time: start + delay } }],
              },
            },
          ],
        })
        return callTime(run, 0, true)
      }
      try {
        expect(update(start, 150).departure).toBe(start + 150)
        clock += 30
        expect(update(start - 15, 0).departure).toBe(start + 150)
        expect(callTime(run, 0).departure).toBe(start + 150)
        expect(live.prediction(day, run.pattern, run.row)?.observed).toBe(start)
        clock += 30
        expect(update(clock, 20).departure).toBe(start + 20)
        clock += 30
        expect(update(start, 0, 3).status).toBe('cancelled')
        clock += 30
        expect(update(clock, 20).status).toBe('updated')
        clock += 300
        expect(update(start, 150).status).toBe('planned')
      } finally {
        db.rt = undefined
      }
    }
  })
  test('De Lijn · une lacune après un retard garde le bon ordre et ne change pas la correspondance', async () => {
    const data = archive('delijn')
    data.stops += '\nC,Volgende,3.722,51.060,,\nD,Overstap,3.725,51.065,,'
    data.stop_times =
      'trip_id,stop_sequence,stop_id,departure_time\nfirst,1,A,08:00:00\nfirst,2,B,08:02:00\nfirst,3,C,08:03:00\nfirst,4,D,08:04:00'
    const dest = join(root, 'delay-gaps.sqlite')
    await buildFeed('delijn', stream(data), now, dest)
    const db = new Schedule('delijn', dest)
    try {
      const run = db.find('first', day)!
      let t = at('08:01')
      const live = new RealtimeFeed(db, undefined, () => t)
      const update = {
        trip: { tripId: 'first', startDate: '20261214' },
        timestamp: t,
        stopTimeUpdate: [
          { stopSequence: 1, departure: { delay: 240 } },
          { stopSequence: 2, scheduleRelationship: 2 },
          { stopSequence: 3, scheduleRelationship: 1 },
          { stopSequence: 4, arrival: { delay: 180 } },
        ],
      }
      live.gtfs('updates', { header: { timestamp: t }, entity: [{ id: 'one', tripUpdate: update }] })
      const trip = viewTrip(run, 'nl', t)
      expect(trip.calls[1]).toMatchObject({
        status: 'planned',
        estimated: true,
        departure: at('08:05:30'),
        scheduled: at('08:02'),
      })
      expect(trip.calls[2].status).toBe('skipped')
      expect(trip.calls[3].arrival).toBe(at('08:07'))
      expect(callTime(run, 1).departure).toBe(at('08:02'))
      expect(serviceProgress(trip, t)?.waiting).toBeTrue()
      t += 301
      live.gtfs('updates', { header: { timestamp: t }, entity: [{ id: 'same', tripUpdate: update }] })
      expect(callTime(run, 0, true).status).toBe('planned')
      expect(callTime(run, 1, true).estimated).toBeUndefined()
      t++
      live.gtfs('updates', {
        header: { timestamp: t },
        entity: [
          {
            id: 'withdrawn',
            tripUpdate: { ...update, trip: { ...update.trip, scheduleRelationship: 3 } },
          },
        ],
      })
      expect(callTime(run, 1, true).status).toBe('cancelled')
    } finally {
      db.close()
    }
  })
  test('un quai éloigné du tracé conserve les courbes des autres tronçons et leurs indices', () => {
    const shape = placeStops(
      [
        [4.1, 50.4],
        [4.104, 50.403],
        [4.11, 50.4],
        [4.12, 50.4],
        [4.124, 50.403],
        [4.13, 50.4],
      ],
      [
        [4.1, 50.4],
        [4.11, 50.4],
        [4.115, 50.408],
        [4.12, 50.4],
        [4.13, 50.4],
      ],
    )!
    expect(shape.offsets).toEqual([0, 2, 3, 4, 6])
    expect(shape.gaps).toEqual([[2, 4]])
    expect(shape.path[3]).toEqual([4.115, 50.408])
    expect(cutShape(shape, 0, 2).schematic).toBeFalse()
    expect(cutShape(shape, 2, 4).schematic).toBeTrue()
    expect(routeSegments(shape, '#ff0').map((s) => s.dashed)).toEqual([false, true, false])
    expect(
      placeStops(
        [
          [4.1, 50.4],
          [4.12, 50.4],
        ],
        [
          [4, 50],
          [4.2, 50],
        ],
      ),
    ).toBeUndefined()
  })
  test('TEC · les deux branches de la même rue restent distinctes quand le quai indiqué change trop tôt', async () => {
    const data = archive('tec')
    const loop = [
      ['A', 4.21, 50.31],
      ['B', 4.219, 50.31],
      ['C', 4.229, 50.31],
      ['D', 4.229, 50.311],
      ['E', 4.219, 50.31007],
      ['F', 4.21, 50.31007],
    ] as const
    data.stops = [
      'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code',
      // The stop sign is a few metres closer to the return lane. Greedy
      // matching used to drop the entire shape at the following stop.
      ...loop.map(([id, x, y]) => [id, 'Point ' + id, x, id === 'B' ? 50.31005 : y, '', ''].join(',')),
    ].join('\n')
    data.stop_times = [
      'trip_id,stop_sequence,stop_id,departure_time',
      ...loop.map(([id], i) => ['first', i + 1, id, '08:0' + i + ':00'].join(',')),
    ].join('\n')
    data.shapes = [
      'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence',
      ...loop.map(([, x, y], i) => ['shape', y, x, i + 1].join(',')),
    ].join('\n')
    const dest = join(root, 'tec-loop.sqlite')
    await buildFeed('tec', stream(data), now, dest)
    const db = new Schedule('tec', dest)
    try {
      let clock = at('08:00:34')
      const live = new RealtimeFeed(db, undefined, () => clock)
      const run = db.find('first', day)!
      const shape = viewTrip(run, 'fr', clock)
      expect(shape.schematic).toBeFalse()
      expect(shape.path[shape.offsets[1]]).toEqual([4.219, 50.31])
      expect(shape.path[shape.offsets[4]]).toEqual([4.219, 50.31007])
      const read = (longitude: number, stopId: string, sequence: number, unit = 'bus') => {
        live.gtfs('positions', {
          header: { timestamp: clock },
          entity: [
            {
              id: 'one',
              vehicle: {
                trip: { tripId: 'first', startDate: '20261214' },
                vehicle: { id: unit },
                timestamp: clock,
                stopId,
                currentStopSequence: sequence,
                position: { longitude, latitude: 50.31005, bearing: 90, speed: 18 },
              },
            },
          ],
        })
        const trip = viewTrip(run, 'fr', clock)
        expect(trip.vehicle?.coord).toEqual([longitude, 50.31005])
        expect(trip.vehicle?.time).toBe(clock)
        expect(trip.vehicle).not.toHaveProperty('previous')
        return nativeDisplay(trip, clock, false)
      }
      const first = read(4.215, 'B', 2)
      expect(first.index).toBe(1)
      clock += 15
      const next = read(4.216, 'C', 3)
      expect(next.index).toBe(1)
      expect(next.offset! - first.offset!).toBeCloseTo(71, -1)
      clock += 15
      expect(read(4.217, 'C', 3).index).toBe(1)
      clock += 15
      expect(read(4.218, 'C', 3, 'replacement').index).toBe(5)
    } finally {
      db.close()
    }
  })
  test('TEC · demi-tour entre deux arrêts sur le même tronçon, y compris dans le suivi web', async () => {
    const data = archive('tec')
    data.stops =
      'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code\nA,Point A,4.21,50.31,,\nB,Point B,4.21,50.31007,,'
    data.shapes = [
      'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence',
      'shape,50.31,4.21,1',
      'shape,50.31,4.22,2',
      'shape,50.31,4.23,3',
      'shape,50.31,4.22,4',
      'shape,50.31007,4.2195,5',
      'shape,50.31007,4.21,6',
    ].join('\n')
    const dest = join(root, 'tec-hairpin.sqlite')
    await buildFeed('tec', stream(data), now, dest)
    const db = new Schedule('tec', dest)
    try {
      let clock = at('08:01:05')
      const network = new Belgium([db])
      const live = new RealtimeFeed(db, undefined, () => clock)
      const run = db.find('first', day)!
      const read = (longitude: number, latitude: number, bearing?: number) => {
        live.gtfs('positions', {
          header: { timestamp: clock },
          entity: [
            {
              id: 'one',
              vehicle: {
                trip: { tripId: 'first', startDate: '20261214' },
                vehicle: { id: 'bus' },
                timestamp: clock,
                stopId: 'B',
                currentStopSequence: 3,
                position: { longitude, latitude, bearing, speed: 18 },
              },
            },
          ],
        })
        return viewTrip(run, 'fr', clock)
      }
      const initial = read(4.215, 50.31, 90)
      expect(initial.vehicle).not.toHaveProperty('alignedOffset')
      clock += 15
      // The second position, still travelling east, is now 5 m north,
      // closer to the opposite carriageway over 2 km down the route.
      const current = read(4.216, 50.31005, 90)
      const change = tripProgress(current)
      const web = applyProgress(initial, JSON.parse(JSON.stringify(change)))!
      const mobile = nativeDisplay(current, clock, false)
      const local = area(network, { operator: 'tec', center: [4.216, 50.31], radius: 2000 }, 'fr', clock)
      expect(mobile.offset).toBeGreaterThan(420)
      expect(mobile.offset).toBeLessThan(430)
      for (const v of [movingService(web, clock), local.vehicles[0], mobile.motion]) {
        expect(v?.time).toBe(clock)
        expect(v?.coord).toEqual([4.216, 50.31005])
        expect(v!.trace!.origin! + v!.trace!.motion[1]).toBeCloseTo(mobile.offset!, 0)
      }
      expect(movingService(web, clock + 40)?.source).not.toBe('gps')
      expect(nativeDisplay(current, clock + 40, false).motion).toBeUndefined()
      expect(applyProgress(web, { ...change, vehicle: undefined })?.vehicle).toBeUndefined()
      clock += 15
      const stillEast = read(4.217, 50.31005, 90)
      expect(nativeDisplay(stillEast, clock, false).offset).toBeCloseTo(497, -1)
      clock += 15
      const returning = read(4.215, 50.31007, 270)
      expect(returning.vehicle).not.toHaveProperty('alignedOffset')
      expect(nativeDisplay(returning, clock, false).offset).toBeGreaterThan(2400)
      // On the shared section both directions have identical coordinates.
      // Neither missing nor contradictory bearings justify a second pass.
      clock = at('08:06:10')
      read(4.227, 50.31, 270)
      clock += 12
      const west = read(4.226, 50.31, 270)
      const fix = movingService(west, clock)
      const offset = nativeDisplay(west, clock, false).offset!
      expect(offset).toBeGreaterThan(1650)
      expect(fix!.trace!.motion[1]! + fix!.trace!.origin!).toBeCloseTo(offset, 0)
      clock += 12
      expect(read(4.225, 50.31).vehicle).not.toHaveProperty('alignedOffset')
      clock += 12
      expect(read(4.224, 50.31, 90).vehicle).not.toHaveProperty('alignedOffset')
      clock += 12
      expect(read(4.223, 50.31, 999).vehicle).not.toHaveProperty('alignedOffset')
    } finally {
      db.close()
    }
  })
  test('TEC · les retards de métro et de tram suivent la voie courbe, sans devenir un horaire ni un embouteillage', async () => {
    for (const mode of ['metro', 'tram'] as const) {
      const data = archive('tec')
      data.routes = data.routes.replace('bus,3,A1', 'bus,' + (mode === 'metro' ? '1,M3' : '0,T1'))
      data.stops =
        'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code\nA,Point A,4.44,50.41,,\nB,Point B,4.45,50.41,,'
      data.shapes =
        'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nshape,50.41,4.440,1\nshape,50.414,4.445,2\nshape,50.41,4.450,3'
      data.stop_times = data.stop_times.replace('08:11', '08:02')
      const dest = join(root, mode + '-forecast.sqlite')
      await buildFeed('tec', stream(data), now, dest)
      const db = new Schedule('tec', dest)
      try {
        let t = at('08:03')
        const live = new RealtimeFeed(db, undefined, () => t)
        const run = db.find('first', day)!
        const report = (stopId: string, latitude: number) =>
          live.gtfs('positions', {
            header: { timestamp: t },
            entity: [
              {
                id: 'tram',
                vehicle: {
                  timestamp: t,
                  trip: { tripId: 'first', startDate: '20261214' },
                  position: { longitude: 4.445, latitude },
                  stopId,
                  currentStopSequence: 3,
                  congestionLevel: 3,
                },
              },
            ],
          })
        report('B', 50.414)
        const trip = viewTrip(run, 'fr', t)
        expect(trip.line.mode).toBe(mode)
        expect(trip.calls[1].road).toEqual({ delay: 120, time: t, slow: false })
        expect(trip.calls[1].departure).toBe(at('08:02'))
        expect(callTime(run, 1).road).toBeUndefined()
        expect(serviceProgress(trip, t)?.source).toBe('gps')
        expect(forecastDelay(trip.calls[1], t + 36)).toBe(0)
        t += 15
        report('A', 50.414)
        expect(callTime(run, 1, true).road).toBeUndefined()
        t += 60
        report('B', 50.41)
        expect(callTime(run, 1, true).road).toBeUndefined()
      } finally {
        db.close()
      }
    }
  })
  test('STIB · les fins de service, les cases vides et les temps théoriques ne sont pas du direct', () => {
    const t = at('09:19')
    const db = feed('stib')
    const live = rt('stib', t)
    const run = db.find('first', day)!
    const clock = (seconds: number) => new Date((t + seconds) * 1000).toISOString()
    try {
      live.stib(
        'updates',
        {
          results: [
            {
              lineid: '6',
              pointid: '0012',
              passingtimes: JSON.stringify([
                { expectedArrivalTime: clock(-15), message: { fr: 'Service terminé' } },
                { expectedArrivalTime: clock(-15) },
              ]),
            },
            {
              lineid: '6',
              pointid: '0013',
              passingtimes: JSON.stringify([
                {
                  expectedArrivalTime: clock(85),
                  destination: { fr: 'Arts-Loi' },
                  message: { nl: 'Theoretische tijd' },
                },
                { expectedArrivalTime: clock(-7) },
                {
                  expectedArrivalTime: clock(-12),
                  destination: { fr: 'Arts-Loi' },
                  message: { fr: 'Ligne déviée' },
                },
              ]),
            },
            {
              lineid: '6',
              pointid: '0014',
              passingtimes: JSON.stringify([
                {
                  expectedArrivalTime: clock(665),
                  destination: { fr: 'Arts-Loi' },
                  message: { fr: 'Dernier passage' },
                },
              ]),
            },
          ],
        },
        t,
      )
      const board = viewTrip(run, 'fr', t)
      expect(board.calls.map((c) => c.status)).toEqual(['planned', 'planned', 'updated'])
      expect(board.calls[1].departure).toBe(at('09:20'))
      expect(callTime(run, 0).status).toBe('planned')
      expect(callTime(run, 1).status).toBe('planned')
      expect(board.calls[2].arrival).toBe(t + 665)
    } finally {
      rt('stib')
    }
  })
  test('STIB · « Ne pas embarquer » garde l’arrivée et exclut la montée dans les deux sens de recherche', () => {
    const t = at('09:17')
    const db = feed('stib')
    const live = rt('stib', t)
    const run = db.find('first', day)!
    const stop = 'stib:0013'
    try {
      live.stib(
        'updates',
        {
          results: [
            {
              lineid: '6',
              pointid: '0013',
              passingtimes: JSON.stringify([
                {
                  expectedArrivalTime: new Date(at('09:20:30') * 1000).toISOString(),
                  destination: { nl: 'Arts-Loi' },
                  message: { de: 'Nichteinsteigen' },
                },
              ]),
            },
          ],
        },
        t,
      )
      for (const display of [true, false])
        expect(callTime(run, 1, display)).toMatchObject({
          status: 'updated',
          arrival: at('09:20:30'),
          board: false,
          alight: true,
        })
      expect(
        timetable(net, net.stop(stop)!, { stop, at: t }, 'fr').departures.filter((d) => d.day === day),
      ).toHaveLength(0)
      for (const arriveBy of [false, true]) {
        const q = {
          ...request,
          at: arriveBy ? at('09:31') : t,
          arriveBy,
          operator: 'stib' as const,
          from: { stop },
          to: { stop: 'stib:0014' },
        }
        expect(
          connections(net, q, 'fr', t)
            .journeys.flatMap((j) => j.legs)
            .some((l) => l.start === 1 && l.day === day),
        ).toBeFalse()
      }
    } finally {
      rt('stib')
    }
  })
  test('STIB · seul le véhicule suivi demande un point toutes les 15 secondes si le quota le permet', async () => {
    let time = at('09:19')
    const quota = new TecQuota(':memory:', 'vps', () => time * 1000)
    const calls: string[] = []
    const source = tecClient(
      () => quota,
      'test',
      async (url) => {
        calls.push(new URL(url).pathname.split('/').filter(Boolean).at(-1)!)
        return new Response(null, { status: 304 })
      },
      () => time * 1000,
    )
    const db = feed('stib')
    const live = new RealtimeFeed(db, source, () => time)
    try {
      await live.refresh(true)
      time += 14
      await live.refresh(true)
      expect(calls).toHaveLength(3)
      time += 1
      await Promise.all([live.refresh(true), live.refresh(true)])
      expect(calls.slice(3)).toEqual(['VehiclePositions'])
      time += 15
      await live.refresh(false)
      time += 15
      await live.refresh(false)
      expect(calls.slice(4).sort()).toEqual(['VehiclePositions', 'WaitingTimes'])
      const limited = new RealtimeFeed(
        db,
        { ...source, status: () => ({ ...source.status(), updates: 60, positions: 15 }) },
        () => time,
      )
      await limited.refresh(true)
      const count = calls.length
      time += 15
      await limited.refresh(true)
      expect(calls).toHaveLength(count)
      expect(quota.status().used).toBe(count)
    } finally {
      rt('stib')
    }
  })
  test('STIB · deux passages rapprochés se partagent une seule observation vers la même destination', async () => {
    const data = archive('stib')
    data.trips += '\nmetro,work,second,,shape,456'
    data.stop_times += '\nsecond,1,0012,09:20:00\nsecond,3,0013,09:22:00\nsecond,4,0014,09:32:00'
    const dest = join(root, 'stib-near.sqlite')
    await buildFeed('stib', stream(data), now, dest)
    const db = new Schedule('stib', dest)
    try {
      const t = at('09:20:30')
      const live = new RealtimeFeed(db, undefined, () => t)
      const runs = ['first', 'second'].map((ref) => db.find(ref, day)!)
      live.stib(
        'updates',
        {
          results: [
            {
              lineid: '6',
              pointid: '0013',
              passingtimes: JSON.stringify([
                {
                  expectedArrivalTime: new Date(at('09:21:55') * 1000).toISOString(),
                  destination: { nl: 'Arts-Loi' },
                },
              ]),
            },
          ],
        },
        t,
      )
      live.stib(
        'positions',
        {
          results: [
            {
              lineid: '6',
              vehiclepositions: JSON.stringify([
                { pointId: '12', directionId: '14', distanceFromPoint: 125 },
              ]),
            },
          ],
        },
        t,
      )
      const trips = runs.map((run) => viewTrip(run, 'fr', t))
      expect(trips.map((trip) => trip.calls[1].status)).toEqual(['planned', 'updated'])
      expect(trips[0].vehicle).toBeUndefined()
      expect(trips[1].vehicle?.source).toBe('network')
      expect(viewTrip(runs[0], 'nl', t).vehicle).toBeUndefined()
      const network = new Belgium([db])
      const viewport = { center: db.nodes[0].stop.coord, radius: 4200 }
      // A real service and an adjacent timetable slot are not two buses.
      const direct = area(network, viewport, 'fr', t)
      expect(direct.vehicles.map((v) => v.source)).toEqual(['network'])
      expect(direct.vehicles[0].ref).toBe('second')
      expect(area(network, { ...viewport, at: t }, 'fr', t).vehicles).toHaveLength(2)
    } finally {
      db.close()
    }
  })
  test('STIB · deux destinations à la même seconde, un seul passage par destination', async () => {
    const data = archive('stib')
    data.trips += '\nmetro,work,back,Gare du Midi,,456\nmetro,work,later,Arts-Loi,,789'
    data.stop_times += '\nback,1,0014,09:10:00\nback,3,0013,09:19:00\nback,4,0012,09:22:00'
    data.stop_times += '\nlater,1,0012,09:19:00\nlater,3,0013,09:21:00\nlater,4,0014,09:31:00'
    const dest = join(root, 'stib-directions.sqlite')
    await buildFeed('stib', stream(data), now, dest)
    const db = new Schedule('stib', dest)
    try {
      const t = at('09:19')
      const live = new RealtimeFeed(db, undefined, () => t)
      const times = ['Arts-Loi', 'Gare du Midi', 'Arts-Loi'].map((fr) => ({
        expectedArrivalTime: new Date(at('09:20:10') * 1000).toISOString(),
        destination: { fr },
      }))
      live.stib(
        'updates',
        { results: [{ lineid: '6', pointid: '0013', passingtimes: JSON.stringify(times) }] },
        t,
      )
      const calls = ['back', 'first', 'later'].map((id) => callTime(db.find(id, day)!, 1))
      expect(calls.map((c) => c.status)).toEqual(['updated', 'updated', 'planned'])
      expect(calls.map((c) => c.arrival)).toEqual([at('09:20:10'), at('09:20:10'), at('09:21')])
    } finally {
      db.close()
    }
  })
  test('TEC · les passages restent dans l’ordre à la fin de la prévision et avant une nouvelle heure officielle', async () => {
    const data = archive('tec')
    const letters = Array.from('ABCDEFGHIJ')
    data.stops = [
      data.stops.split('\n')[0],
      ...letters.map((id, i) => `${id},Point ${id},${4.44 + i * 0.007},50.41,,`),
    ].join('\n')
    data.stop_times = [
      data.stop_times.split('\n')[0],
      ...letters.map((id, i) => `first,${i + 1},${id},08:0${i}:00`),
    ].join('\n')
    const dest = join(root, 'tec-horizon.sqlite')
    await buildFeed('tec', stream(data), now, dest)
    const db = new Schedule('tec', dest)
    try {
      let clock = at('08:03')
      const live = new RealtimeFeed(db, undefined, () => clock)
      const run = db.find('first', day)!
      const trip = { tripId: 'first', startDate: '20261214' }
      live.gtfs('positions', {
        header: { timestamp: clock },
        entity: [
          {
            id: 'reported',
            vehicle: {
              trip,
              timestamp: clock,
              position: { longitude: 4.4435, latitude: 50.41 },
              stopId: 'B',
              currentStopSequence: 2,
            },
          },
        ],
      })
      const check = () => {
        const calls = viewTrip(run, 'fr', clock).calls
        let last = 0
        for (const c of calls) {
          if (c.status === 'skipped') continue
          const a = c.arrival + forecastDelay(c, clock, true)
          const d = c.departure + forecastDelay(c, clock)
          expect(a).toBeGreaterThanOrEqual(last)
          expect(d).toBeGreaterThanOrEqual(a)
          last = d
        }
        return calls
      }
      // A late bus reaches the fourth projected stop after the fifth scheduled time.
      const initial = check()
      expect(initial[1].road?.delay).toBe(150)
      expect(initial[5].road?.time).toBe(clock)
      expect(initial.at(-1)!.road).toBeUndefined()
      expect(callTime(run, 5).departure).toBe(at('08:05'))
      // An authoritative update arriving before the next GPS point takes precedence.
      live.gtfs('updates', {
        header: { timestamp: clock },
        entity: [
          {
            id: 'update',
            tripUpdate: {
              trip,
              stopTimeUpdate: [
                { stopSequence: 4, stopId: 'D', scheduleRelationship: 1 },
                { stopSequence: 5, stopId: 'E', departure: { delay: 15 } },
              ],
            },
          },
        ],
      })
      const changed = check()
      expect(changed[3].road).toBeUndefined()
      expect(changed[4].status).toBe('updated')
      expect(changed[4].departure).toBe(at('08:04') + 15)
      expect(changed[4].road).toBeUndefined()
      clock += 36
      expect(check().some((c) => c.road)).toBeFalse()
      expect(initial.every((c) => forecastDelay(c, clock) === 0)).toBeTrue()
    } finally {
      db.close()
    }
  })

  test('trafic · deux bus observés dans le même sens, sans fausse heure officielle ni position inventée', async () => {
    const data = archive('tec')
    const start = at('08:00')
    const dest = join(root, 'windows-road.sqlite')
    data.stops =
      'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code\nA,Point A,4.44,50.41,,\nB,Point B,4.447,50.41,,\nC,Point C,4.450,50.41,,'
    data.trips = data.trips.split('\n')[0]
    data.stop_times = data.stop_times.split('\n')[0] + ',arrival_time'
    for (const [id, m] of [
      ['one', 0],
      ['two', 1],
      ['target', 4],
      ['other', 4],
      ['pause', 4],
      ['reverse', 4],
    ] as const) {
      data.trips += '\nbus,work,' + id + ',,,'
      const points = id === 'reverse' ? ['B', 'A', 'C'] : ['A', 'B', 'C']
      for (let i = 0; i < points.length; i++) {
        const arrival = m + i + (id === 'pause' && i === 2 ? 2 : 0)
        const departure = arrival + (id === 'pause' && i === 1 ? 2 : 0)
        data.stop_times += `\n${id},${i + 1},${points[i]},08:0${departure}:00,08:0${arrival}:00`
      }
    }
    await buildFeed('tec', stream(data), now, dest)
    const db = new Schedule('tec', dest)
    try {
      let current = start
      const live = new RealtimeFeed(db, undefined, () => current)
      function bus(ref: string, fraction = 0, unit = ref) {
        const backwards = ref === 'reverse'
        return {
          id: ref,
          vehicle: {
            trip: { tripId: ref, startDate: '20261214' },
            vehicle: { id: unit },
            stopId: backwards ? 'A' : 'B',
            currentStopSequence: 2,
            position: {
              longitude: 4.44 + (backwards ? 1 - fraction : fraction) * 0.007,
              latitude: 50.41,
            },
            timestamp: current,
          },
        }
      }
      const run = db.find('target', day)!
      const read = () => callTime(run, 1, true)
      // A reported slowdown can inform the passenger without inventing
      // minutes of delay. Neither the feed timestamp nor a mismatched
      // platform may stand in for a valid observation of this run.
      const bulletin = (code: number, measured = true, stopId = 'B') => {
        const item = bus('target', 0.15)
        const vehicle = {
          ...item.vehicle,
          stopId,
          timestamp: measured ? current : undefined,
          congestionLevel: code,
        }
        live.gtfs('positions', { header: { timestamp: current }, entity: [{ id: item.id, vehicle }] })
        return read().road
      }
      current = start - 50
      expect(bulletin(3, false)).toBeUndefined()
      current += 10
      expect(bulletin(3, true, 'X')).toBeUndefined()
      current += 10
      expect(bulletin(1)).toBeUndefined()
      current += 10
      const slow = bus('target', 0.18)
      live.gtfs('positions', {
        header: { timestamp: current },
        entity: [{ ...slow, vehicle: { ...slow.vehicle, congestionLevel: 3 } }],
      })
      expect(read().road).toEqual({ time: current, delay: 0, slow: true })
      expect(callTime(run, 1).road).toBeUndefined()
      for (let second = 0; second <= 210; second += 15) {
        current = start + second
        const entity = []
        if (second <= 135) entity.push(bus('one', second / 135))
        if (second >= 60) entity.push(bus('two', (second - 60) / 150))
        if (second === 150) entity.push(bus('target'))
        live.gtfs('positions', { header: { timestamp: current }, entity })
        if (second === 150) expect(read().road).toBeUndefined()
      }
      current = start + 240
      live.gtfs('positions', {
        header: { timestamp: current },
        entity: [bus('target'), bus('pause'), bus('other', 0, 'two'), bus('reverse')],
      })
      expect(read()).toMatchObject({
        road: { time: current, delay: 75, slow: true },
        status: 'planned',
        departure: start + 300,
      })
      expect(callTime(run, 1).road).toBeUndefined()
      const pause = db.find('pause', day)!
      const visit = callTime(pause, 1, true)
      expect(visit.road).toEqual({ time: current, delay: 75, departureDelay: 0, slow: true })
      expect(nextPassageTime(visit, current, false)).toBe(start + 375)
      expect(nextPassageTime(visit, current, true)).toBe(start + 420)
      expect(callTime(pause, 2, true).road).toBeUndefined()
      for (const id of ['other', 'reverse'])
        expect(callTime(db.find(id, day)!, 1, true).road).toBeUndefined()
      const trip = viewTrip(run, 'fr', current)
      expect(tripProgress(trip).calls[1].road).toEqual(read().road)
      expect(trip.vehicle).not.toHaveProperty('unit')
      expect(trip.vehicle?.time).toBe(current)
      live.gtfs('updates', {
        header: { timestamp: current },
        entity: [
          {
            id: 'target',
            tripUpdate: {
              trip: { tripId: 'target', startDate: '20261214' },
              stopTimeUpdate: [{ stopId: 'B', stopSequence: 2, departure: { delay: 20 } }],
            },
          },
        ],
      })
      expect(read().status).toBe('updated')
      expect(read().road).toBeUndefined()
      expect(callTime(run, 2, true).road).toBeUndefined()
      current += 1
      live.gtfs('updates', { header: { timestamp: current }, entity: [] })
      expect(read().road?.time).toBe(current - 1)
      current += 35
      expect(read().road).toBeUndefined()
      // A late bus is still on its way to B. The live board can show it
      // after its planned time, old clients and scheduled boards cannot.
      current = start + 426
      live.gtfs('positions', {
        header: { timestamp: current },
        entity: [bus('target', 0.4), bus('pause', 0.4)],
      })
      const network = new Belgium([db])
      const stop = 'tec:B'
      const board = (traffic?: boolean, at = current) =>
        timetable(network, network.stop(stop)!, { stop, at, traffic }, 'fr')
      const row = board(true).departures.find((d) => d.departure === start + 300)
      expect(row).toBeDefined()
      expect(row?.status).toBe('planned')
      // 60% of the segment remains, including 60% of the observed 75s slowdown.
      expect(row?.road?.delay).toBe(207)
      // A 2-minute scheduled pause absorbs only part of the predicted delay.
      const departing = board(true).departures.find((d) => d.ref === 'pause')!
      expect(forecastDelay(departing, current, true)).toBe(207)
      expect(forecastDelay(departing, current)).toBe(87)
      expect(nextPassageTime(departing, current, true)).toBe(current + 81)
      expect(nextPassageTime(departing, current, false)).toBe(current + 81)
      expect(forecastDelay(row!, current)).toBe(207)
      expect(nextPassageTime(row!, current, true)).toBe(current + 81)
      expect(currentDeparture(row!, current)).toBeTrue()
      expect(currentDeparture(row!, current + 36)).toBeFalse()
      expect(forecastDelay(row!, current - 1)).toBe(0)
      expect(forecastDelay({ ...row!, status: 'updated' }, current)).toBe(0)
      expect(nextPassageTime({ ...row!, status: 'skipped' }, current, false)).toBeUndefined()
      expect(board().departures.some((d) => d.departure === start + 300)).toBeFalse()
      expect(board(false).departures.some((d) => d.departure === start + 300)).toBeFalse()
      expect(board(true, start).departures.some((d) => d.road != null)).toBeFalse()
      current += 900
      live.gtfs('positions', { header: { timestamp: current }, entity: [bus('target')] })
      expect(read().road?.slow).not.toBeTrue()
    } finally {
      db.close()
    }
  })
  test('STIB v3 · 14 jours, identifiants renouvelés, déviation et quai provisoire', async () => {
    const dest = join(root, 'stib-changes.sqlite')
    const data = archive('stib')
    data.routes += '\nbus,3,18,Test 18,447788'
    data.stops =
      'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code\n' +
      '0012,Gare du Midi,4.337,50.8355,A,\n1040F,Porte de Hal,4.343,50.833,B,\n0014,Arts-Loi,4.369,50.845,C,'
    data.stop_times = data.stop_times.replace('0013', '1040F')
    await buildFeed('stib', stream(data), now, dest)
    const days = Array.from({ length: 14 }, (_, i) => '202701' + (18 + i))
    const ref = (date: string) => '133342845335284001' + date
    const temporary: [number, number] = [4.344, 50.8336]
    // A real export can reuse a station identifier for a different station.
    data.stops =
      data.stops.replace(',A,', ',X,').replace(',C,', ',A,').replace(',B,', ',C,') +
      '\n1040Z,Porte de Hal,4.344,50.8336,C,'
    data.routes = data.routes.replace('metro,1', 'changed,1').replace('bus,3', 'metro,3')
    delete data.calendar
    data.calendar_dates = [
      'service_id,date,exception_type',
      ...days.map((d) => 'work' + d + ',' + d + ',1'),
    ].join('\n')
    data.trips = [
      data.trips.split('\n')[0],
      ...days.map(
        (d, i) =>
          'changed,work' + d + ',' + ref(d) + ',Arts-Loi,' + (i === 0 ? 'detour' : 'shape') + ',',
      ),
    ].join('\n')
    data.stop_times = [
      data.stop_times.split('\n')[0],
      ...days.map((d, i) =>
        calls.stib.replaceAll('first', ref(d)).replace('0013', i === 0 ? '1040Z' : '1040F'),
      ),
    ].join('\n')
    data.shapes +=
      '\ndetour,50.8355,4.337,1\ndetour,50.8336,4.344,2\ndetour,50.834,4.352,3\ndetour,50.845,4.369,4'
    data.feed_info = 'feed_version\n3_20270118_060000'
    const summary = await buildFeed('stib', stream(data), now + 86400, dest)
    expect(summary).toMatchObject({ trips: 14, first: '2027-01-18', last: '2027-01-31' })
    const next = new Schedule('stib', dest)
    try {
      const t = localTime('2027-01-18', '09:19')
      const run = next.find(ref(days[0]), '2027-01-18')!
      expect(next.find(ref(days[0]), '2027-01-19')).toBeUndefined()
      expect(next.day('2027-02-01')).toBeUndefined()
      const v = viewTrip(run, 'fr', t)
      expect(v.calls.map((c) => c.stop.id)).toEqual(['stib:A', 'stib:B', 'stib:C'])
      expect(v.line.id).toBe('stib:metro')
      expect(next.byRoute.get('changed')?.line.id).toBe(v.line.id)
      expect(next.byRoute.get('metro')?.line.id).not.toBe(v.line.id)
      expect(v.calls[1].stop.coord).toEqual(temporary)
      const dayView = lineView(run.pattern.route, t, 'fr').variants[0]
      expect(dayView.ref).toBe(ref(days[0]))
      expect(dayView.path).toContainEqual([4.352, 50.834])
      expect(dayView.stops[1].coord).toEqual(temporary)
      const regular = next.find(ref(days[1]), '2027-01-19')!
      expect(viewTrip(regular, 'fr', t).calls[1].stop.coord).toEqual([4.343, 50.833])
      const live = new RealtimeFeed(next, undefined, () => t)
      const times = (pointid: string, delta: number) => ({
        lineid: '6',
        pointid,
        passingtimes: JSON.stringify([
          { expectedArrivalTime: new Date((t + delta) * 1000).toISOString() },
        ]),
      })
      live.stib('updates', { results: [times('1040', 60), times('1040Z', 180)] }, t)
      expect(viewTrip(run, 'fr', t).calls[1].arrival).toBe(t + 180)
    } finally {
      next.close()
    }
  })
  test('STIB · deux quais provisoires homonymes conservent les favoris du bus et du métro', async () => {
    const dest = join(root, 'stib-transfer.sqlite')
    const data = archive('stib')
    data.routes += '\nbus,3,18,Test 18,447788'
    data.stops =
      data.stops.replace('4.343,50.833,,', '4.343,50.833,M,') + '\n2013,Porte de Hal,4.344,50.833,B,'
    data.trips += '\nbus,work,local,,,'
    data.stop_times += '\nlocal,1,0012,09:22:00\nlocal,2,2013,09:25:00'
    await buildFeed('stib', stream(data), now, dest)
    // The nearest old point and the recycled parent would both select the wrong mode.
    data.stops = data.stops
      .replace('0013,Porte de Hal,4.343,50.833,M,', '0013Z,Porte de Hal,4.344,50.833,B,')
      .replace('2013,Porte de Hal,4.344,50.833,B,', '2013Z,Porte de Hal,4.343,50.833,M,')
    data.stop_times = data.stop_times.replace('0013', '0013Z').replace('2013', '2013Z')
    await buildFeed('stib', stream(data), now + 86400, dest)
    const next = new Schedule('stib', dest)
    try {
      expect(next.find('first', day)?.pattern.nodes[1].stop.id).toBe('stib:M')
      expect(next.find('local', day)?.pattern.nodes[1].stop.id).toBe('stib:B')
    } finally {
      next.close()
    }
  })
  test('STIB · un quai temporaire séparé ne prend pas le favori du quai permanent', async () => {
    const dest = join(root, 'stib-split.sqlite')
    const data = archive('stib')
    await buildFeed('stib', stream(data), now, dest)
    data.stops += '\n0013Z,Porte de Hal,4.344,50.833,temp,'
    data.trips += '\nmetro,work,detour,,,'
    data.stop_times += '\ndetour,1,0012,09:28:00\ndetour,2,0013Z,09:30:00'
    await buildFeed('stib', stream(data), now + 86400, dest)
    const next = new Schedule('stib', dest)
    try {
      expect(next.find('first', day)?.pattern.nodes[1].stop.id).toBe('stib:0013')
      expect(next.find('detour', day)?.pattern.nodes[1].stop.id).toBe('stib:station-temp')
    } finally {
      next.close()
    }
  })
  test('STIB · une nouvelle version répare un ancien index illisible', async () => {
    const dest = join(root, 'stib-damaged.sqlite')
    await Bun.write(dest, 'index incomplet')
    const result = await buildFeed('stib', stream(archive('stib')), now, dest)
    expect(result.trips).toBe(1)
    const fresh = new Schedule('stib', dest)
    try {
      expect(fresh.find('first', day)?.pattern.nodes[0].stop.name).toBe('Gare du Midi')
    } finally {
      fresh.close()
    }
  })
  test('STIB · la dernière course déviée garde son trajet à l’approche de minuit', async () => {
    const dest = join(root, 'stib-midnight.sqlite')
    const data = archive('stib')
    delete data.calendar
    data.calendar_dates = 'service_id,date,exception_type\nworks,20270118,1\nregular,20270119,1'
    data.trips =
      data.trips.split('\n')[0] + '\nmetro,works,detour,Arts-Loi,,\nmetro,regular,normal,Arts-Loi,shape,'
    data.stop_times = [
      data.stop_times.split('\n')[0],
      'detour,1,0012,23:59:00',
      'detour,2,0014,24:09:00',
      'normal,1,0012,00:01:00',
      'normal,2,0013,00:04:00',
      'normal,3,0014,00:11:00',
    ].join('\n')
    await buildFeed('stib', stream(data), now, dest)
    const next = new Schedule('stib', dest)
    try {
      const line = next.byRoute.get('metro')!
      const before = lineView(line, localTime('2027-01-18', '23:58'), 'fr').variants[0]
      expect(before.ref).toBe('detour')
      expect(before.stops.map((s) => s.name)).toEqual(['Gare du Midi', 'Arts-Loi'])
      const after = lineView(line, localTime('2027-01-19', '00:02'), 'fr').variants[0]
      expect(after.ref).toBe('normal')
    } finally {
      next.close()
    }
  })
  test('le plan récupère une zone publique puis uniquement un arrêt du réseau choisi', () => {
    const tile = stopTile([4.3367, 50.8355])
    expect(tile).toEqual(stopTile([4.343, 50.838]))
    const input = { action: 'stops', language: 'nl', tile }
    expect(networksFor(parseQuery(input, now), now)).toEqual([])
    const stops = publicStops(net, { tile }, 'nl')
    expect(stops.find((s) => s.operator === 'sncb')?.name).toBe('Brussel-Zuid')
    expect(stops.some((s) => s.operator === 'stib')).toBeTrue()
    const rail = publicStops(net, { tile, mode: 'train' }, 'de')
    expect(rail.map((s) => s.name)).toEqual(['Brüssel-Süd'])
    const stop = rail[0].id
    expect(publicStops(net, { stop }, 'fr')[0]?.name).toBe('Bruxelles-Midi')
    expect(publicStops(net, { stop, operator: 'stib' }, 'fr')).toEqual([])
    expect(publicStops(net, { stop: 'unknown' }, 'fr')).toEqual([])
    expect(networksFor(parseQuery({ action: 'stops', language: 'fr', stop }, now), now)).toEqual([])
    for (const extra of [
      { tile: [4.3367, 50.8355] },
      { tile: [-1, 1900] },
      { tile: [80] },
      { tile: [80, 1000, 3] },
      { query: 'Bruxelles' },
      { stop },
      { coord: [4.343, 50.838] },
    ]) {
      expect(() => parseQuery({ ...input, ...extra }, now)).toThrow()
    }
  })
  test('groupe les quais, les traductions et les arrêts publiés, sans confondre les identifiants', () => {
    expect(stopLabel('CHARLEROI Gare Centrale - Quai 04 (M)')).toBe('CHARLEROI Gare Centrale')
    expect(stopLabel('Gent Sint-Pietersstation perron 3')).toBe('Gent Sint-Pietersstation')
    expect(feed('sncb').nodes.length).toBe(2)
    expect(searchNetwork(net, { query: 'Brussel Zuid' }, 'fr').stops[0].name).toBe('Bruxelles-Midi')
    expect(searchNetwork(net, { query: 'Bruxelles-Midi' }, 'de').stops[0].name).toBe('Brüssel-Süd')
    expect(searchNetwork(net, { query: 'Bruxelles-Midi', mode: 'bus' }, 'de').stops).toHaveLength(0)
    expect(searchNetwork(net, { query: 'A1' }, 'fr').lines[0].operator).toBe('tec')
    expect(searchNetwork(net, { query: '6' }, 'nl').lines[0].title).toBe('ZUIDSTATION - KUNST-WET')
    expect(searchNetwork(net, { query: 'T2', mode: 'tram' }, 'nl').lines[0].operator).toBe('delijn')
    expect(net.stops.get('sncb:A')!.agency).not.toBe(net.stops.get('tec:A')!.agency)
  })
  test('trouve les villes par leur nom usuel sans renommer les arrêts', () => {
    expect(lookupNames({ name: 'Liège-Guillemins', names: {} })).toContain('luttich guillemins')
    expect(lookupNames({ name: 'Gent Sint-Pietersstation', names: {} })).toContain(
      'gand sint pietersstation',
    )
    expect(lookupNames({ name: 'Louvain-la-Neuve', names: {} })).not.toContain('leuven la neuve')
    expect(searchNetwork(net, { query: 'Gare du Midi', operator: 'sncb' }, 'nl').stops[0].name).toBe(
      'Brussel-Zuid',
    )
  })
  test('réunit les numéros SNCB d’un seul service et relaie le direct de la seconde référence', async () => {
    const data = archive('sncb')
    data.trips += '\nrail,work,first:1,,shape,789\nrail,work,later:1,,shape,217'
    data.stop_times +=
      '\nfirst:1,1,A,08:20:00\nfirst:1,3,B,09:10:00\nlater:1,1,A,08:50:00\nlater:1,3,B,09:41:00'
    const dest = join(root, 'numbers.sqlite')
    await buildFeed('sncb', stream(data), now, dest)
    const s = new Schedule('sncb', dest)
    try {
      const rail = new Belgium([s])
      const live = new RealtimeFeed(s, undefined, () => now)
      const board = () =>
        timetable(rail, rail.stop('sncb:A')!, { stop: 'sncb:A', at: now }, 'fr').departures.filter(
          (v) => v.day === day,
        )
      const listed = board()
      expect(listed).toHaveLength(3)
      expect(listed[0]).toMatchObject({ number: '123', otherNumber: '789' })
      expect(
        listed
          .slice(1)
          .map((v) => v.number)
          .sort(),
      ).toEqual(['217', '456'])
      expect(viewTrip(s.find('first:1', day)!, 'fr', now)).toMatchObject({
        number: '789',
        otherNumber: '123',
      })
      live.gtfs('updates', {
        header: { timestamp: now },
        entity: [
          {
            id: 'alt',
            tripUpdate: {
              trip: { tripId: 'first:1', startDate: '20261214' },
              stopTimeUpdate: [{ stopSequence: 1, stopId: 'A', departure: { delay: 120 } }],
            },
          },
        ],
      })
      expect(board()[0]).toMatchObject({ status: 'updated', departure: at('08:22') })
      live.gtfs('updates', {
        header: { timestamp: now + 5 },
        entity: [
          {
            id: 'cancel',
            tripUpdate: { trip: { tripId: 'first:1', startDate: '20261214', scheduleRelationship: 3 } },
          },
        ],
      })
      expect(board()[0].status).toBe('cancelled')
    } finally {
      s.close()
    }
  })
  test('TEC · les deux sens de Tirou partagent le tableau et gardent leurs quais et favoris', async () => {
    const data = archive('tec')
    data.routes += '\nmetro,1,M2,Anderlues - Gare Centrale,009C71'
    data.stops +=
      '\ngs:tec:CMtirou1,CHARLEROI Tirou,4.445228,50.405819,tec:s-charleroitirou,' +
      '\ngs:tec:CMtirou2,CHARLEROI Tirou (M),4.445602,50.406269,tec:s-charleroitiroum,' +
      '\ngs:tec:CMautre1,CHARLEROI Tirou,4.445180,50.405819,other,' +
      '\ngs:tec:CMsambre1,CHARLEROI Sambre,4.4407,50.4048,sambre,' +
      '\ngs:tec:CMparc1,CHARLEROI Parc,4.4476,50.4079,parc,'
    data.trips += '\nmetro,work,west,Gare Centrale,,\nmetro,work,east,Anderlues,,\nmetro,work,other,,,'
    data.stop_times +=
      '\nwest,1,gs:tec:CMtirou1,08:02:00\nwest,2,gs:tec:CMsambre1,08:03:00' +
      '\neast,1,gs:tec:CMtirou2,08:04:00\neast,2,gs:tec:CMparc1,08:05:00' +
      '\nother,1,gs:tec:CMautre1,08:08:00\nother,2,gs:tec:CMparc1,08:10:00'
    const dest = join(root, 'tirou.sqlite')
    await buildFeed('tec', stream(data), now, dest)
    const s = new Schedule('tec', dest)
    try {
      const b = new Belgium([s])
      const ids = ['tec:tec:s-charleroitirou', 'tec:tec:s-charleroitiroum']
      const node = b.stop(ids[0])!
      expect(b.stop(ids[1])).toBe(node)
      expect(b.stop('tec:other')).not.toBe(node)
      expect(searchNetwork(b, { query: 'Tirou' }, 'fr').stops).toHaveLength(2)
      for (const stop of ids) {
        const times = timetable(b, b.stop(stop)!, { stop, at: at('08:00') }, 'fr')
        expect(times.stop.id).toBe(stop)
        expect(times.departures.map((v) => v.ref)).toEqual(['west', 'east'])
      }
      expect(viewTrip(s.find('west', day)!, 'fr').calls[0].stop.coord).toEqual([4.445228, 50.405819])
      expect(viewTrip(s.find('east', day)!, 'fr').calls[0].stop.coord).toEqual([4.445602, 50.406269])
    } finally {
      s.close()
    }
  })
  test('rassemble les quais d’une même gare De Lijn et conserve les lieux de montée exacts', async () => {
    const data = archive('delijn')
    data.stops =
      'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code\nA,Gent Sint-Pietersstation perron 3,3.71,51.036,delijn:s-gentperron3,3\nB,Korenmarkt,3.721,51.055,,\nC,Gent Sint-Pietersstation perron 12,3.712,51.036,delijn:s-gentperron12,12\nD,Gent Sint-Pietersstation perron 7,3.78,51.036,delijn:s-gentperron7,7'
    data.routes += '\nbus,3,77,Gent Zuid,FFFF00'
    data.trips += '\nbus,work,later,,,\nbus,work,distant,,,'
    data.stop_times +=
      '\nlater,1,C,25:11:00\nlater,3,B,25:30:00\ndistant,1,D,25:11:00\ndistant,3,B,25:40:00'
    const dest = join(root, 'bays.sqlite')
    await buildFeed('delijn', stream(data), now, dest)
    const s = new Schedule('delijn', dest)
    try {
      const b = new Belgium([s])
      const results = searchNetwork(b, { query: 'Gand' }, 'fr').stops
      expect(results).toHaveLength(2)
      const alias = 'delijn:delijn:s-gentperron12'
      const n = b.stop(alias)!
      expect(n).toBe(b.stop('delijn:delijn:s-gentperron3')!)
      expect(n.stop.modes).toEqual(['tram', 'bus'])
      const times = timetable(b, n, { stop: alias, at: at('08:00') }, 'nl')
      expect(times.departures.map((v) => v.platform)).toEqual(['3', '12'])
      expect(times.stop.id).toBe(alias)
      const trip = viewTrip(s.find('later', day)!, 'nl')
      expect(trip.calls[0].stop.coord).toEqual([3.712, 51.036])
      expect(trip.calls[0].stop.coord).not.toEqual(n.stop.coord)
      expect(trip.calls[0].stop.id).toBe(results[0].id)
    } finally {
      s.close()
    }
  })
  test('privilégie la ligne choisie parmi les arrêts homonymes sans masquer les autres accès', () => {
    const line = searchNetwork(net, { query: 'A1' }, 'fr').lines[0]
    const normal = searchNetwork(net, { query: 'Charleroi', stopsOnly: true }, 'fr')
    const preferred = searchNetwork(
      net,
      { query: 'Charleroi', preferredLine: line.id, stopsOnly: true },
      'fr',
    )
    expect(normal.stops[0].operator).toBe('sncb')
    expect(preferred.stops[0].operator).toBe('tec')
    expect(preferred.stops.map((s) => s.id).sort()).toEqual(normal.stops.map((s) => s.id).sort())
    expect(preferred.lines).toHaveLength(0)
    expect(searchNetwork(net, { query: 'Charleroi', preferredLine: 'absent' }, 'fr').stops).toEqual(
      normal.stops,
    )
    expect(
      searchNetwork(net, { query: 'Bruxelles-Midi', preferredLine: line.id }, 'fr').stops[0].operator,
    ).toBe('sncb')
  })
  test('reconnaît le mode demandé sans masquer les arrêts portant ce nom', () => {
    for (const query of ['Arts-Loi métro', 'metro Arts-Loi', 'U-Bahn Arts-Loi']) {
      const first = searchNetwork(net, { query }, 'fr').stops[0]
      expect(first?.operator).toBe('stib')
      expect(first?.name).toBe('Arts-Loi')
    }
    expect(searchNetwork(net, { query: 'Korenmarkt tram' }, 'nl').stops[0]?.operator).toBe('delijn')
    expect(searchNetwork(net, { query: 'tram Airport', mode: 'bus' }, 'fr').stops).toHaveLength(0)
  })
  test('garde la marche entre deux quais regroupés dans les deux sens du calcul', async () => {
    const data = archive('delijn')
    data.stops =
      'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code\nA,Gent Zuid,3.737,51.041,,\nB,Gent Sint-Pietersstation perron 3,3.71,51.036,delijn:s-gentperron3,3\nC,Gent Sint-Pietersstation perron 12,3.712,51.036,delijn:s-gentperron12,12\nD,Korenmarkt,3.721,51.055,,'
    data.routes += '\nbus,3,77,Gent Zuid,FFFF00'
    data.trips += '\nbus,work,early,,,\nbus,work,later,,,'
    data.stop_times =
      'trip_id,stop_sequence,stop_id,departure_time\nfirst,1,A,08:00:00\nfirst,2,B,08:10:00\nearly,1,C,08:12:00\nearly,2,D,08:22:00\nlater,1,C,08:16:00\nlater,2,D,08:26:00'
    const dest = join(root, 'platform-transfer.sqlite')
    await buildFeed('delijn', stream(data), now, dest)
    const s = new Schedule('delijn', dest)
    try {
      const b = new Belgium([s])
      for (const arriveBy of [false, true]) {
        const j = connections(
          b,
          {
            ...request,
            arriveBy,
            at: arriveBy ? at('08:27') : now,
            from: { stop: 'delijn:A' },
            to: { stop: 'delijn:D' },
          },
          'nl',
          now,
        ).journeys[0]
        expect(j.legs[1].ref).toBe('later')
        expect(j.legs[1].walk).toBeGreaterThan(120)
        expect(j.legs[1].from.stop.coord).toEqual([3.712, 51.036])
        expect(j.legs[0].to.stop.coord).toEqual([3.71, 51.036])
      }
    } finally {
      s.close()
    }
  })
  test('dessine les voies publiées du métro, limite le trafic aux lignes choisies et réutilise le tracé', () => {
    const options = {
      operator: 'stib' as const,
      mode: 'metro' as const,
      center: [4.343, 50.833] as [number, number],
      radius: 2300,
    }
    const first = area(net, { ...options, tracks: true }, 'fr', at('09:21'))
    expect(first.tracks?.length).toBeGreaterThan(0)
    expect(first.tracks?.every((v) => v.path.length > 1 && v.color === '#17459C')).toBeTrue()
    const next = area(net, { ...options, tracks: false }, 'fr', at('09:22'))
    expect(next.tracks).toBeUndefined()
    expect(next.vehicles[0]?.line.name).toBe('6')
    expect(next.traffic.map((v) => v.operator)).toEqual(['stib'])
  })
  test('retrouve un favori historique dans la carte belge sans écraser ses horaires conservés', () => {
    const stop = {
      id: 'tec:s-charleroiwaterloom',
      name: 'Waterloo',
      coord: [4.45, 50.41] as [number, number],
      city: 'Charleroi',
      lines: ['M2'],
    }
    const stations = { [stop.id]: stop }
    const record = localStop(stop)
    const saved = { ...record, saved: { at: now, departures: [] } }
    const train = station(feed('sncb').nodes[0], 'fr')
    const all = mergeStops([train, saved], [stop.id, 'unknown'], stations)
    expect(all).toEqual([train, saved])
    expect(localStation(all[1], stations)).toBe(stop)
    expect(localStation(train, stations)).toBeUndefined()
    expect(mergeStops([], [stop.id], stations)).toEqual([record])
  })
  test('évite une chicane entre les voies parallèles sans aplatir un virage ou un rebroussement', () => {
    const original: [number, number][] = [
      [4.44082, 50.40387],
      [4.43896, 50.40406],
      [4.43844, 50.4042],
      [4.43818, 50.40432],
      [4.43655, 50.40451],
    ]
    const path = original.slice()
    alignPlatform(path, 0, 2, 4)
    expect(path[0]).toEqual(original[0])
    expect(path[4]).toEqual(original[4])
    for (let i = 1; i <= 3; i++) {
      expect(distance(path[i], original[i])).toBeLessThan(14)
      expect(
        Math.abs(turnAngle(bearing(path[i - 1], path[i]), bearing(path[i], path[i + 1]))),
      ).toBeLessThan(0.1)
    }
    for (const end of [[4.43818, 50.4057], original[0]] as [number, number][]) {
      const curve = [...original.slice(0, 4), end]
      const before = curve.slice()
      alignPlatform(curve, 0, 2, 4)
      expect(curve).toEqual(before)
    }
  })
  test('rectifie une courte antenne commune et garde les rebroussements aux terminus', () => {
    const station: [number, number] = [4.43865, 50.40432]
    const junction: [number, number] = [4.43844, 50.4042]
    const points: [number, number][] = [[4.44082, 50.40387], [4.43896, 50.40406], junction, station]
    expect(throughPlatform(points, 0, [station, junction, [4.43818, 50.40432]], station)).toBe(1)
    expect(throughPlatform(points, 0, [station, junction, points[1], points[0]], station)).toBe(0)
    expect(throughPlatform(points, 0, [station, junction, [4.43818, 50.40432]], [4.45, 50.404])).toBe(0)
  })
  test('conserve le dernier horaire complet si une mise à jour est invalide', async () => {
    await expect(
      buildFeed(
        'tec',
        stream({ ...archive('tec'), stop_times: 'trip_id,stop_id\nfirst' }),
        now + 1,
        path('tec'),
      ),
    ).rejects.toThrow()
    const saved = new Schedule('tec', path('tec'))
    expect(saved.book.source.published).toBe(now)
    saved.close()
  })
  test('applique les jours ajoutés, retirés et les trajets après minuit', () => {
    const n = feed('delijn').nodes[0]
    const board = timetable(net, n, { stop: n.stop.id, at: localTime(plusDay(day), '00:15') }, 'nl')
    expect(board.departures[0].departure).toBe(localTime(plusDay(day), '01:10'))
    expect(board.departures[0].day).toBe(day)
    expect(n.agency.find('first', plusDay(day))).toBeUndefined()
    expect(n.agency.find('first', plusDay(day, 2))).toBeDefined()
  })
  test('respecte les séquences discontinues et les points de forme en désordre', () => {
    const p = lineView(feed('stib').routes[0], now, 'nl').variants[0]
    expect(p.path).toEqual([
      [4.337, 50.8355],
      [4.343, 50.833],
      [4.351, 50.838],
      [4.369, 50.845],
    ])
    expect(p.schematic).toBeFalse()
    const t = viewTrip(feed('stib').find('first', day)!, 'fr', now)
    expect(serviceProgress(t, now)?.waiting).toBeTrue()
    const before = t.calls[0].departure - 15
    const moving = {
      ...t,
      vehicle: { coord: t.path[1], time: before, source: 'network' as const, segmentEnd: 1 },
    }
    expect(serviceProgress(moving, before)).toMatchObject({
      waiting: false,
      source: 'network',
      index: 1,
    })
    expect(serviceProgress(t, at('09:20'))?.index).toBe(1)
    expect(serviceProgress(t, at('09:20'))?.atStop).toBeTrue()
    expect(serviceProgress(t, at('09:24'))?.coord[0]).toBeGreaterThan(4.343)
    expect(serviceProgress(t, at('09:31'))?.done).toBeTrue()
  })
  test('actualise le quai sans recharger la carte ni conserver une position disparue', () => {
    const base = viewTrip(feed('sncb').find('first', day)!, 'fr', now)
    const old = { ...base, vehicle: { source: 'gps' as const, time: now, coord: base.path[0] } }
    const change = tripProgress(base)
    change.calls[0].platform = '8'
    change.calls[0].plannedPlatform = '5'
    expect('path' in change).toBeFalse()
    const next = applyProgress(old, JSON.parse(JSON.stringify(change)))!
    expect(next.path).toBe(base.path)
    expect(next.calls[0].stop).toBe(base.calls[0].stop)
    expect(next.calls[0].platform).toBe('8')
    expect(next.vehicle).toBeUndefined()
    expect(applyProgress(old, { ...change, day: plusDay(day) })).toBeUndefined()
    expect(applyProgress(old, { ...change, platformKey: 'different-track' })).toBeUndefined()
    change.calls[1].stop.id = 'another'
    expect(applyProgress(old, change)).toBeUndefined()
  })
  test('anime les estimations entre les mises à jour et respecte les arrêts non desservis', () => {
    const trip = viewTrip(feed('stib').find('first', day)!, 'fr', now)
    const start = at('09:19')
    const vehicle = movingService(trip, start)!
    expect(vehicle.source).toBe('planned')
    expect(displayedCoord(vehicle, start + 10)![0]).toBeGreaterThan(vehicle.coord[0])
    expect(displayedCoord(vehicle, start + 46)).toBeUndefined()
    trip.calls[1].status = 'skipped'
    const progress = serviceProgress(trip, start)!
    expect(progress.index).toBe(2)
    expect(progress.coord[0]).toBeLessThan(vehicle.coord[0])
    expect(progress.atStop).toBeFalse()
    trip.calls[0].status = 'skipped'
    expect(movingService(trip, start)).toBeUndefined()
    trip.calls[0].status = 'planned'
    trip.vehicle = { time: start, source: 'gps', coord: vehicle.coord }
    const gps = movingService(trip, start)!
    expect(gps.samples).toBeUndefined()
    expect(displayedCoord(gps, start + 10)).toEqual(gps.coord)
    expect(displayedCoord(gps, start + 36)).toBeUndefined()
    expect(movingService(trip, start + 36)!.source).toBe('planned')
  })
  test('limite le suivi Android à la course et aux deux arrêts choisis', () => {
    const trip = viewTrip(feed('stib').find('first', day)!, 'fr', now)
    const { from, to } = boardingOptions(trip, at('09:17'), { start: 0, end: 1 })
    const message = transitCommand(
      trip,
      from,
      to,
      { voice: true, sensors: false, alertMode: 'all' },
      false,
    )
    expect(message).toEqual({
      type: 'transit.v1',
      ref: 'first',
      operator: 'stib',
      day,
      from: 0,
      to: 1,
      start: 'stib:0012',
      end: 'stib:0013',
      voice: true,
      sensors: false,
      stops: true,
      aboard: false,
    })
    const ride = {
      operator: 'stib' as const,
      from,
      to,
      trip: 'first',
      date: day,
      key: 'first',
      line: '6',
    }
    const state = {
      ride,
      stage: 'RIDE' as const,
      source: 'PHONE' as const,
      label: '',
      title: '',
      detail: '',
      progress: 12,
    }
    expect(followingOnDevice(trip, state)).toEqual(ride)
    const atStop = (index: number) => courseOf(trip.path).lengths[trip.offsets[index]]
    const aboard = { ...state, source: 'CLOCK' as const, progress: 500 }
    expect(rideOffset(trip, aboard, at('09:17'))).toBeCloseTo((atStop(from) + atStop(to)) / 2)
    expect(rideOffset(trip, { ...aboard, current: to }, at('09:17'))).toBe(atStop(to))
    for (const invalid of [
      { away: true },
      { stage: 'WAIT' },
      { stage: 'DONE' },
      { source: 'WAIT' },
      { source: 'STALE' },
      { source: 'PEERS' },
      { progress: 1100 },
      { ride: { ...ride, date: plusDay(day) } },
    ] as const)
      expect(rideOffset(trip, { ...aboard, ...invalid }, at('09:17'))).toBeUndefined()
    expect(followingOnDevice(trip, { ...state, ride: { ...ride, date: plusDay(day) } })).toBeUndefined()
    expect(followingOnDevice(trip, { ...state, ride: { ...ride, operator: 'tec' } })).toBeUndefined()
    expect(boardingOptions(trip, at('11:00'), {}).from).toBe(-1)
    trip.calls[1].alight = false
    expect(boardingOptions(trip, at('09:16'), { start: 0, end: 1 }).to).toBe(2)
  })
  test('suit les voies Infrabel, sans saut vers une autre branche à Bruxelles', () => {
    const stops: [[number, number], [number, number], [number, number]] = [
      [4.3367, 50.8355],
      [4.3572, 50.8455],
      [4.3607, 50.8524],
    ]
    const { path, offsets, schematic } = trainGeometry(stops)
    expect(schematic).toBeFalse()
    expect(path.length).toBeGreaterThan(5)
    expect(offsets.length).toBe(stops.length)
    for (const [i, s] of stops.entries()) expect(distance(s, path[offsets[i]])).toBeLessThan(160)
    const length = path.reduce((d, p, i) => (i ? d + distance(p, path[i - 1]) : 0), 0)
    expect(length).toBeLessThan(3500)
    expect(trainGeometry([stops[0], [5.67, 51.81]]).schematic).toBeTrue()
  })
  test('un tronçon hors réseau ne transforme pas les voies belges en pointillés', () => {
    const route = trainGeometry([
      [6.1342, 49.5992],
      [6.131, 49.6],
      [4.3367, 50.8355],
      [4.3572, 50.8455],
      [4.3607, 50.8524],
      [5.67, 51.81],
    ])
    const stops = route.offsets
    expect(route.gaps).toEqual([
      [0, stops[2]],
      [stops[4], stops[5]],
    ])
    expect(hasAlignment(route)).toBeTrue()
    const belgian = cutShape(route, stops[2], stops[4])
    expect(belgian.schematic).toBeFalse()
    expect(hasAlignment(cutShape(route, 0, stops[2]))).toBeFalse()
    const view = cutShape(route, stops[1], stops[4])
    expect(view.gaps).toEqual([[0, stops[2] - stops[1]]])
    const parts = routeSegments(route, '#000')
    expect(parts.map((part) => part.dashed)).toEqual([true, false, true])
    expect(parts[1].path).toEqual(belgian.path)
    expect(parts[0].path.at(-1)).toEqual(parts[1].path[0])
    expect(parts[1].path.at(-1)).toEqual(parts[2].path[0])
    expect(routeSegments(belgian, '#000')).toEqual([
      { path: belgian.path, color: '#000', dashed: false },
    ])
  })
})

const request: TransitRequests['plan'][0] = {
  from: { stop: 'tec:A' },
  to: { stop: 'stib:0014' },
  speed: 1.32,
  at: now,
  margin: 60,
  arriveBy: false,
}
describe('Correspondances et suivi', () => {
  test('M2 imposé · marche depuis un autre quartier et sortie de Fontaine avant l’heure limite', async () => {
    const data = archive('tec')
    data.routes = data.routes.replace(spec.tec, 'bus,1,M2,Waterloo - Fontaine,008542')
    data.stops =
      'stop_id,stop_name,stop_lon,stop_lat,parent_station,platform_code\nA,CHARLEROI Waterloo,4.45066,50.4172,tec:s-charleroiwaterloom,\nB,FONTAINE Fontaine,4.3263,50.40698,tec:s-fontainelevequefontainem,'
    data.stop_times =
      'trip_id,stop_sequence,stop_id,departure_time\nfirst,1,A,08:00:00\nfirst,2,B,08:19:00'
    const dest = join(root, 'access.sqlite')
    await buildFeed('tec', stream(data), now, dest)
    const s = new Schedule('tec', dest)
    try {
      const graph = await localFootGraph()
      expect(graph).toBeDefined()
      const b = new Belgium([s])
      const early = at('06:30')
      const origin: Coord = [4.4786033, 50.4234499] // Gilly
      const end: Coord = [4.3373977, 50.4051319] // Paradis
      const line = s.routes[0].line.id
      for (const arriveBy of [false, true]) {
        const q = {
          ...request,
          from: { coord: origin },
          to: { coord: end },
          line,
          arriveBy,
          at: arriveBy ? at('09:00') : early,
        }
        const j = connections(b, q, 'fr', early, graph).journeys[0]
        expect(j.legs.map((l) => l.line.name)).toEqual(['M2'])
        const leg = j.legs[0]
        expect(leg.from.stop).toMatchObject({ name: 'CHARLEROI Waterloo', short: 'Waterloo' })
        expect(leg.to.stop.short).toBe('Fontaine')
        expect(leg.metres).toBeGreaterThan(1450)
        expect(leg.access).toBeDefined()
        expect(j.access).toBeDefined()
        expect(leg.access).not.toEqual(leg.from.stop.coord)
        expect(j.access).not.toEqual(leg.to.stop.coord)
        expect(j.departure).toBe(at('08:00') - leg.walk - q.margin)
        expect(j.arrival).toBe(at('08:19') + j.walk)
        const links = crossings(j, origin, end)
        expect(links.map((l) => [l.from, l.to])).toEqual([
          [origin, leg.access!],
          [j.access!, end],
        ])
        for (const link of links) {
          const walk = graph!.search({ origin: link.from, points: [link.to], mode: 'route' })
          expect(walk && !Array.isArray(walk) && walk.duration).toBe(link.index ? j.walk : leg.walk)
        }
        const tooLate = { ...q, at: arriveBy ? j.arrival - 1 : j.departure + 1 }
        expect(connections(b, tooLate, 'fr', early, graph).journeys).toHaveLength(0)
        expect(
          connections(b, { ...q, line: line + '-other' }, 'fr', early, graph).journeys,
        ).toHaveLength(0)
      }
    } finally {
      s.close()
    }
  })
  test('une ligne directe propose les autres départs sans changer inutilement de rame', async () => {
    const data = archive('stib')
    for (const [id, time] of [
      ['second', '09:38'],
      ['third', '09:58'],
    ]) {
      data.trips += '\nmetro,work,' + id + ',,shape,'
      const t = at(time)
      for (const [i, offset] of [0, 2, 12].entries()) {
        data.stop_times += '\n' + [id, i + 1, '00' + (12 + i), clock(t + offset * 60) + ':00'].join(',')
      }
    }
    const dest = join(root, 'direct.sqlite')
    await buildFeed('stib', stream(data), now, dest)
    const s = new Schedule('stib', dest)
    try {
      const network = new Belgium([s])
      for (const arriveBy of [false, true]) {
        const q = {
          ...request,
          from: { stop: 'stib:0012' },
          line: s.routes[0].line.id,
          arriveBy,
          at: arriveBy ? at('10:11') : now,
        }
        const options = connections(network, q, 'fr', now).journeys
        expect(options.map((v) => v.legs.length)).toEqual([1, 1, 1])
        expect(options.map((v) => clock(v.departure)).sort()).toEqual(['09:18', '09:38', '09:58'])
      }
    } finally {
      s.close()
    }
  })
  test('enchaîne bus, IC et métro en tenant compte des deux transferts dans les deux sens', () => {
    for (const arriveBy of [false, true]) {
      const j = connections(net, { ...request, arriveBy, at: arriveBy ? at('09:31') : now }, 'fr', now)
        .journeys[0]
      expect(j.legs.map((l) => l.line.mode)).toEqual(['bus', 'train', 'metro'])
      expect(j.legs.map((l) => l.line.operator)).toEqual(['tec', 'sncb', 'stib'])
      expect(j.legs.map((l) => l.walk > 0)).toEqual([false, true, true])
      expect(j.departure).toBe(at('08:00'))
      expect(j.arrival).toBe(at('09:30'))
      expect(j.legs[1].number).toBe('123')
    }
    expect(connections(net, { ...request, operator: 'sncb' }, 'fr', now).journeys).toHaveLength(0)
    expect(connections(net, { ...request, margin: 600 }, 'fr', now).journeys).toHaveLength(0)
  })
  test('compte la dernière marche avant de proposer une arrivée et refuse les départs déjà passés', () => {
    const plan: TransitRequests['plan'][0] = {
      ...request,
      to: { coord: [4.371, 50.845] },
      arriveBy: true,
      at: at('09:31'),
    }
    expect(connections(net, plan, 'fr', now).journeys).toHaveLength(0)
    const choice = connections(net, { ...plan, at: at('09:40') }, 'fr', now).journeys[0]
    expect(choice.arrival).toBe(at('09:30') + choice.walk)
    expect(choice.walk).toBeGreaterThan(60)
    const links = crossings(choice, undefined, [4.371, 50.845])
    expect(links.at(-1)?.index).toBe(choice.legs.length)
    const foot = { distance: 1180, duration: 860, path: [], steps: [] }
    const calculated = refineJourney(
      choice,
      new Map([
        [choice.legs.length, foot],
        [1, foot],
      ]),
      60,
    )
    expect(calculated.journey.arrival).toBe(at('09:30') + 860)
    expect(calculated.journey.legs[1].metres).toBe(1180)
    expect(calculated.atRisk).toBeTrue()
    expect(calculated.journey.legs[1].from.departure).toBe(choice.legs[1].from.departure)
    expect(calculated.journey.arrival).toBeGreaterThan(at('09:40'))
    expect(connections(net, { ...plan, at: at('09:40') }, 'fr', at('08:01')).journeys).toHaveLength(0)
  })
  test('respecte le mode et la ligne imposés', () => {
    const direct = { ...request, from: { stop: 'sncb:A' }, to: { stop: 'sncb:MIDI' }, line: 'sncb:rail' }
    const found = connections(net, direct, 'nl', now).journeys
    expect(found.length).toBe(2)
    expect(found[0].legs[0].destination).toBe('Brussel-Zuid')
    expect(found[0].legs[0].line.title).toBe('Charleroi-Central – Brussel-Zuid')
    expect(connections(net, { ...direct, mode: 'bus' }, 'nl', now).journeys).toHaveLength(0)
  })
  test('ne confond pas une suppression d’un autre jour avec le retard et le changement de voie actuels', () => {
    let t = now
    const agency = feed('sncb')
    const live = new RealtimeFeed(agency, undefined, () => t)
    const run = agency.find('first', day)!
    live.gtfs('updates', {
      header: { timestamp: now },
      entity: [
        {
          id: 'today',
          tripUpdate: {
            trip: { tripId: 'first', startDate: '20261214' },
            stopTimeUpdate: [{ stopSequence: 3, stopId: 'C', arrival: { delay: 120 } }],
          },
        },
        {
          id: 'later',
          tripUpdate: { trip: { tripId: 'first', startDate: '20261216', scheduleRelationship: 3 } },
        },
      ],
    })
    const mapped = viewTrip(run, 'fr', now)
    expect(mapped.platformKey).toBeTruthy()
    expect(mapped.calls[1].platform).toBe('5')
    expect(mapped.rail).toEqual({ issued: now, departures: [] })
    const changed = callTime(run, 1)
    expect(changed).toMatchObject({
      platform: '5',
      plannedPlatform: '2',
      status: 'updated',
      arrival: at('09:12'),
    })
    const plan = { ...request, from: { stop: 'sncb:A' }, to: { stop: 'sncb:MIDI' }, line: 'sncb:rail' }
    const res = connections(net, plan, 'fr', now)
    expect(res.journeys[0].arrival).toBe(at('09:12'))
    expect(res.journeys[0].legs[0].to.platform).toBe('5')
    expect(res.journeys[0].legs[0].updatedAt).toBe(now)
    const key = connectionKey(res.journeys[0])
    expect(journeyChoice({ ...res, journeys: [...res.journeys].reverse() }, key)).toMatchObject({
      index: 1,
      changed: false,
    })
    expect(journeyChoice({ ...res, journeys: res.journeys.slice(1) }, key)).toMatchObject({
      index: 0,
      changed: true,
    })
    expect(journeyChoice({ ...res, journeys: [] }, key).journey).toBeUndefined()
    expect(callTime(agency.find('first', plusDay(day, 2))!, 1).status).toBe('cancelled')
    live.gtfs('updates', { header: { timestamp: now - 5 }, entity: [] })
    expect(callTime(run, 1).status).toBe('updated')
    t += 310
    expect(callTime(run, 1).status).toBe('planned')
    expect(callTime(run, 1).platform).toBe('2')
    const stale = connections(net, plan, 'fr', t)
    expect(stale.journeys[0].legs[0].updatedAt).toBeUndefined()
    expect(connectionKey(stale.journeys[0])).toBe(key)
    expect(stale.journeys[0].arrival).toBe(at('09:10'))
    rt('sncb')
  })
  test('conserve un retard de train comme estimation sans inventer un départ pendant une coupure', () => {
    const agency = feed('sncb')
    const stamp = at('08:23')
    let t = stamp
    const live = new RealtimeFeed(agency, undefined, () => t)
    const run = agency.find('first', day)!
    const station = net.stop('sncb:A')!
    const send = (delay: number) =>
      live.gtfs('updates', {
        header: { timestamp: t },
        entity: [
          {
            id: '4162',
            tripUpdate: {
              trip: { tripId: 'first', startDate: '20261214' },
              stopTimeUpdate: [
                { stopId: 'A', stopSequence: 1, departure: { delay } },
                { stopId: 'C', stopSequence: 3, arrival: { delay } },
              ],
            },
          },
        ],
      })
    send(900)
    expect(viewTrip(run, 'fr', t).calls[0].status).toBe('updated')
    t += 311
    const old = viewTrip(run, 'fr', t)
    expect(old.time).toBeUndefined()
    expect(old.calls[0]).toMatchObject({ status: 'planned', estimated: true, departure: at('08:35') })
    expect(timetable(net, station, { stop: 'sncb:A', at: t }, 'fr').departures[0]).toMatchObject({
      status: 'planned',
      estimated: true,
      departure: at('08:35'),
    })
    expect(old.calls[1].platform).toBe('2')
    expect(serviceProgress(old, t)).toMatchObject({ index: 0, waiting: true, source: 'planned' })
    expect(callTime(run, 0).departure).toBe(at('08:20'))
    t += 5
    live.gtfs('updates', { header: { timestamp: t }, entity: [] })
    expect(viewTrip(run, 'fr', t).calls[0].estimated).toBeTrue()
    t += 3
    send(0)
    expect(viewTrip(run, 'fr', t).calls[0]).toMatchObject({ departure: at('08:20'), status: 'updated' })
    t += 3
    live.gtfs('updates', { header: { timestamp: t }, entity: [] })
    expect(viewTrip(run, 'fr', t).calls[0].estimated).toBeUndefined()
    t += 1
    send(900)
    t += 601
    expect(viewTrip(run, 'fr', t).calls[0].departure).toBe(at('08:20'))
    rt('sncb')
  })
  test('rattache une annulation annoncée par le TEC au seul voyage concerné', () => {
    let t = now
    const a = feed('tec'),
      live = new RealtimeFeed(a, undefined, () => t)
    const next = plusDay(day, 2)
    const cancel = {
      effect: 1,
      informedEntity: [
        { routeId: 'bus', trip: { tripId: 'first', startDate: '20261214', scheduleRelationship: 3 } },
      ],
      headerText: { translation: [{ text: 'Annulations', language: 'fr' }] },
    }
    const only = {
      from: { stop: 'tec:A' },
      to: { stop: 'tec:B' },
      operator: 'tec' as const,
      speed: 1.32,
      at: now,
      margin: 60,
      arriveBy: false,
    }
    expect(connections(net, only, 'fr', now).journeys.length).toBeGreaterThan(0)
    live.gtfs('alerts', { header: { timestamp: t }, entity: [{ id: 'one', alert: cancel }] })
    const n = net.stops.get('tec:A')!
    const board = timetable(net, n, { stop: n.stop.id, at: now }, 'fr')
    expect(board.departures[0].status).toBe('cancelled')
    expect(board.alerts).toHaveLength(0)
    expect(serviceProgress(viewTrip(a.find('first', day)!, 'fr', now), now)).toBeUndefined()
    expect(callTime(a.find('first', next)!, 0).status).toBe('planned')
    expect(connections(net, only, 'fr', now).journeys).toHaveLength(0)
    t += 1801
    expect(callTime(a.find('first', day)!, 0).status).toBe('planned')
    live.gtfs('alerts', {
      header: { timestamp: t },
      entity: [{ id: 'out', alert: { ...cancel, activePeriod: [{ start: t + 100, end: t + 400 }] } }],
    })
    expect(callTime(a.find('first', day)!, 0).status).toBe('planned')
    rt('tec')
  })
  test('les départs supprimés restent lisibles sur le tableau mais ne sont jamais proposés', () => {
    const live = rt('sncb')
    live.gtfs('updates', {
      header: { timestamp: now },
      entity: [
        {
          id: 'cancel',
          tripUpdate: { trip: { tripId: 'first', startDate: '20261214', scheduleRelationship: 3 } },
        },
      ],
    })
    const n = net.stops.get('sncb:A')!
    const t = timetable(net, n, { stop: n.stop.id, at: now }, 'fr')
    expect(t.departures[0].status).toBe('cancelled')
    expect(t.departures[0].board).toBeFalse()
    expect(connections(net, request, 'fr', now).journeys).toHaveLength(0)
    expect(serviceProgress(viewTrip(n.agency.find('first', day)!, 'fr', now), now)).toBeUndefined()
    rt('sncb')
  })
  test('STIB · la vitesse entre deux quais suit la même course et cesse dès l’arrêt signalé', () => {
    let time = at('09:19:47')
    const db = feed('stib')
    const live = new RealtimeFeed(db, undefined, () => time)
    const run = db.find('first', day)!
    function sample(pointId: string, distanceFromPoint: number) {
      live.stib(
        'positions',
        {
          results: [
            {
              lineid: '6',
              vehiclepositions: JSON.stringify([{ pointId, distanceFromPoint, directionId: '14' }]),
            },
          ],
        },
        time,
      )
      return nativeDisplay(viewTrip(run, 'fr', time), time, false)
    }
    try {
      const previous = sample('12', 445)
      expect(previous.motion?.source).toBe('network')
      time += 22
      const next = sample('13', 45)
      expect(next.motion?.source).toBe('network')
      expect(next.motion?.time).toBe(time)
      expect(next.motion?.trace?.coast?.speed).toBeCloseTo((next.offset! - previous.offset!) / 22, 1)
      expect(nativeDisplay(viewTrip(run, 'fr', time), time, false).motion?.trace).toEqual(
        next.motion?.trace,
      )
      time += 10
      expect(sample('13', 45).motion?.trace?.coast).toBeUndefined()
      time += 60
      expect(sample('13', 410).motion?.trace?.coast).toBeUndefined()
    } finally {
      rt('stib')
    }
  })
  test('STIB · deux rames de la même ligne ne permutent pas aux changements de bulletin', () => {
    let time = at('09:20')
    const db = feed('stib')
    const live = new RealtimeFeed(db, undefined, () => time)
    const run = db.find('first', day)!
    function positions(...reports: [string, number][]) {
      const vehiclepositions = reports.map(([pointId, distanceFromPoint]) => ({
        pointId,
        directionId: '14',
        distanceFromPoint,
      }))
      live.stib(
        'positions',
        { results: [{ lineid: '6', vehiclepositions: JSON.stringify(vehiclepositions) }] },
        time,
      )
      return viewTrip(run, 'fr', time).vehicle
    }
    try {
      const original = positions(['13', 210])
      expect(original?.segmentEnd).toBe(2)
      time += 8
      // A new waiting time can appear between position bulletins. Keep
      // the original reading and timestamp until the next position.
      const revised = at('09:22:20')
      live.stib(
        'updates',
        {
          results: [
            {
              lineid: '6',
              pointid: '0013',
              passingtimes: JSON.stringify([
                {
                  expectedArrivalTime: new Date(revised * 1000).toISOString(),
                  destination: { fr: 'Arts-Loi' },
                },
              ]),
            },
          ],
        },
        time,
      )
      const delayed = viewTrip(run, 'nl', time)
      expect(delayed.calls[1].departure).toBe(revised)
      expect(delayed.vehicle).toEqual(original)
      time += 4
      live.stib('updates', { results: [] }, time)
      time += 12
      // The following train fits the timetable more closely, but is
      // behind the platform this train already passed.
      const current = positions(['12', 490], ['13', 380])
      expect(current?.segmentEnd).toBe(2)
      expect(current?.speed).toBeCloseTo(170 / 24)
      time += 24
      expect(positions(['12', 490])).toBeUndefined()
      // Reacquire after a fresh bulletin. A gap does not imply a speed.
      time += 30
      const resumed = positions(['13', 573])
      expect(resumed?.source).toBe('network')
      expect(resumed?.speed).toBeUndefined()
      time += 3
      // An exceptional leap ahead must not steal a more distant train.
      expect(positions(['13', 740])).toBeUndefined()
    } finally {
      rt('stib')
    }
  })
  test('STIB · un même point transmis deux fois après le quai ne renvoie pas la rame en station', () => {
    let time = at('09:18')
    const db = feed('stib')
    const live = new RealtimeFeed(db, undefined, () => time)
    const run = db.find('first', day)!
    function snapshot(distanceFromPoint: number) {
      live.stib(
        'positions',
        {
          results: [
            {
              lineid: '6',
              vehiclepositions: JSON.stringify([
                { pointId: '12', directionId: '14', distanceFromPoint },
              ]),
            },
          ],
        },
        time,
      )
      return nativeDisplay(viewTrip(run, 'fr', time), time, false)
    }
    try {
      expect(snapshot(0)).toMatchObject({ index: 0, stopped: true })
      time += 12
      const moved = snapshot(9)
      expect(moved).toMatchObject({ index: 1, stopped: false, motion: { source: 'network' } })
      time += 12
      const still = snapshot(9)
      expect(still).toMatchObject({ index: 1, stopped: false, motion: { source: 'network' } })
      expect(still.offset).toBeCloseTo(moved.offset!, 1)
      expect(still.motion?.trace?.coast).toBeUndefined()
    } finally {
      rt('stib')
    }
  })
  test('les données de la STIB distinguent un point sur le réseau et une mesure GPS', () => {
    const t = at('09:19')
    const live = rt('stib', t)
    const run = feed('stib').find('first', day)!
    live.stib(
      'positions',
      {
        results: [
          {
            lineid: '6',
            vehiclepositions: JSON.stringify([
              { pointId: '12', directionId: '14', distanceFromPoint: 125 },
            ]),
          },
        ],
      },
      t,
    )
    live.stib(
      'updates',
      {
        results: [
          {
            lineid: '6',
            pointid: '0013',
            passingtimes: JSON.stringify([
              {
                expectedArrivalTime: new Date(at('09:21') * 1000).toISOString(),
                destination: { fr: 'Arts-Loi' },
              },
            ]),
          },
        ],
      },
      t,
    )
    const trip = viewTrip(run, 'fr', t)
    const inbound = connections(
      net,
      { ...request, at: t, operator: 'stib', from: { stop: 'stib:0013' }, to: { stop: 'stib:0014' } },
      'fr',
      t,
    ).journeys[0]
    expect(inbound.departure).toBe(at('09:21'))
    expect(inbound.legs[0].updatedAt).toBe(t)
    expect(inbound.legs[0].vehicle?.source).toBe('network')
    expect(inbound.legs[0].vehicle?.coord).toEqual(trip.vehicle?.coord)
    expect(trip.vehicle?.source).toBe('network')
    expect(trip.calls[1].arrival).toBe(at('09:21'))
    expect(serviceProgress(trip, t)?.source).toBe('network')
    expect(serviceProgress(trip, t + 101)?.source).not.toBe('network')
    rt('stib')
  })
  test('repère les bus TEC en retard entre deux arrêts même sans arrêt dans la zone', async () => {
    const data = archive('tec')
    const list = Array.from({ length: 42 }, (_, i) => 'run' + i)
    data.trips += '\n' + list.map((id) => 'bus,work,' + id + ',,shape,123').join('\n')
    data.stop_times += '\n' + list.map((id) => calls.tec.replaceAll('first', id)).join('\n')
    data.shapes =
      'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nshape,50.460,4.459,1\nshape,50.435,4.445,2\nshape,50.406,4.4380,3'
    const db = join(root, 'late.sqlite')
    await buildFeed('tec', stream(data), now, db)
    const schedule = new Schedule('tec', db)
    try {
      const t = at('08:16')
      let clock = t
      const region = new Belgium([schedule])
      const live = new RealtimeFeed(schedule, undefined, () => clock)
      const input = { center: [4.445, 50.435] as [number, number], radius: 500 }
      const report = (id: string, stamp = t, lon = 4.445) => ({
        id,
        vehicle: {
          trip: { tripId: id, startDate: '20261214' },
          position: { latitude: 50.435, longitude: lon, speed: 36 },
          timestamp: stamp,
        },
      })
      const entity = list.map((id) => report(id))
      live.gtfs('positions', {
        header: { timestamp: t },
        entity: [...entity, report('run1', t - 3, 4.4)],
      })
      const found = area(region, input, 'fr', t)
      expect(found.stops).toHaveLength(0)
      expect(found.vehicles).toHaveLength(42)
      expect(found.vehicles.every((v) => v.source === 'gps' && v.time === t)).toBeTrue()
      expect(found.vehicles[0].trace?.coast?.speed).toBe(10)
      expect(area(region, { ...input, at: t }, 'fr', t).vehicles).toHaveLength(0)
      expect(area(region, { ...input, mode: 'train' }, 'fr', t).vehicles).toHaveLength(0)
      expect(area(region, { ...input, operator: 'stib' }, 'fr', t).vehicles).toHaveLength(0)
      clock += 5
      live.gtfs('positions', {
        header: { timestamp: clock },
        entity: [report('run1', t - 4, 4.46), report('run2', clock)],
      })
      expect(live.vehicle('run1', day)?.time).toBe(t)
      expect(live.vehicle('run2', day)?.speed).toBe(0)
      expect(live.vehicle('run2', '2026-12-16')).toBeUndefined()
      live.gtfs('updates', {
        header: { timestamp: clock },
        entity: [
          {
            id: 'cancel',
            tripUpdate: { trip: { tripId: 'run1', startDate: '20261214', scheduleRelationship: 3 } },
          },
        ],
      })
      expect(area(region, input, 'fr', clock).vehicles.map((v) => v.ref)).toEqual(['run2'])
      clock += 36
      expect(live.vehicle('run1', day)).toBeUndefined()
      expect(live.vehicle('run2', day)).toBeUndefined()
      expect(area(region, input, 'fr', clock).vehicles).toHaveLength(0)
    } finally {
      schedule.close()
    }
  })
  test('conserve l’horodatage du véhicule TEC et retire le point en cas de perte du signal', () => {
    const t = at('08:06')
    const live = rt('tec', t)
    live.gtfs('positions', {
      header: { timestamp: t },
      entity: [
        {
          id: 'fresh',
          vehicle: {
            trip: { tripId: 'first' },
            position: { latitude: 50.435, longitude: 4.445 },
            timestamp: t - 10,
          },
        },
      ],
    })
    const trip = viewTrip(feed('tec').find('first', day)!, 'fr', t)
    expect(serviceProgress(trip, t)).toMatchObject({ coord: [4.445, 50.435], source: 'gps' })
    expect(serviceProgress(trip, t + 95)?.source).toBe('planned')
    const res = area(net, { operator: 'tec', center: [4.445, 50.435], radius: 5000 }, 'fr', t)
    expect(res.vehicles[0]).toMatchObject({ source: 'gps', time: t - 10 })
    rt('tec')
  })
  test('Sambre · ne met pas sur la carte TEC en direct les passages du seul horaire', () => {
    const t = at('08:06')
    rt('tec', t)
    const input = { operator: 'tec' as const, center: [4.445, 50.435] as [number, number], radius: 5000 }
    const run = feed('tec').find('first', day)!
    expect(area(net, input, 'fr', t).vehicles).toHaveLength(0)
    expect(area(net, { ...input, at: t }, 'fr', t).vehicles[0]?.source).toBe('planned')
    const trip = viewTrip(run, 'fr', t)
    expect(nativeDisplay(trip, t, false).motion).toBeUndefined()
    expect(trip.calls).toHaveLength(2)
    rt('tec')
  })
  test('Place Albert 1er · une réaffectation ne dédouble pas le 3, deux vrais bus restent distincts', () => {
    const report = (id: string, fleet: string, timestamp: number) => ({
      id,
      vehicle: {
        timestamp,
        trip: { tripId: id },
        vehicle: { id: fleet },
        position: { latitude: 50.41, longitude: 4.47 },
      },
    })
    const pairs = [
      report('a', '23', 10),
      report('b', '23', 15),
      report('c', '24', 15),
      report('d', '0', 14),
      report('e', '0', 14),
    ]
    for (const entity of [pairs, pairs.slice().reverse()])
      expect(
        distinctVehicles({ header: { timestamp: 16 }, entity })
          .map((v) => v.id)
          .sort(),
      ).toEqual(['b', 'c', 'd', 'e'])
  })
  test('Une position isolée à plusieurs kilomètres ne téléporte pas un véhicule', () => {
    const t = at('08:06')
    let clock = t
    const live = new RealtimeFeed(feed('tec'), undefined, () => clock)
    const fix = (age: number, longitude: number) => {
      clock = t + age
      live.gtfs('positions', {
        header: { timestamp: clock },
        entity: [
          {
            id: 'one',
            vehicle: {
              trip: { tripId: 'first', startDate: '20261214' },
              timestamp: clock,
              position: { latitude: 50.435, longitude },
            },
          },
        ],
      })
      return live.vehicle('first', '2026-12-14')
    }
    expect(fix(0, 4.445)?.time).toBe(t)
    expect(fix(5, 4.55)?.time).toBe(t)
    expect(fix(8, 4.446)?.time).toBe(t + 8)
    expect(fix(11, 4.55)?.time).toBe(t + 8)
    expect(fix(15, 4.5501)?.time).toBe(t + 15)
    rt('tec')
  })
  test('Pont Neuf · un point identique réhorodaté expire, un arrêt confirmé ou un point déplacé le réactive', () => {
    const t = at('08:06')
    let clock = t
    const live = new RealtimeFeed(feed('tec'), undefined, () => clock)
    const input = { operator: 'tec' as const, center: [4.445, 50.435] as [number, number], radius: 5000 }
    const receive = (age: number, status: number, longitude = 4.445) => {
      clock = t + age
      live.gtfs('positions', {
        header: { timestamp: clock },
        entity: [
          {
            id: 'bus',
            vehicle: {
              trip: { tripId: 'first', startDate: '20261214' },
              timestamp: clock,
              currentStatus: status,
              position: { latitude: 50.435, longitude, bearing: 0, speed: 0 },
            },
          },
        ],
      })
      return area(net, input, 'fr', clock).vehicles[0]
    }
    expect(receive(0, 2)?.source).toBe('gps')
    const waiting = receive(22, 2)
    expect(waiting?.time).toBe(t + 22)
    expect(displayedCoord(waiting, t + 36)).toBeUndefined()
    expect(receive(36, 2)).toBeUndefined()
    expect(receive(67, 2)).toBeUndefined()
    expect(receive(78, 2, 4.4451)?.source).toBe('gps')
    expect(receive(118, 1, 4.4451)?.source).toBe('gps')
    expect(receive(180, 1, 4.4451)?.source).toBe('gps')
    rt('tec')
  })
  test('restreint les perturbations au réseau, à la ligne et aux gares concernés', () => {
    const live = rt('sncb')
    live.gtfs('alerts', {
      header: { timestamp: now },
      entity: [
        {
          id: 'specific',
          alert: {
            informedEntity: [{ agencyId: 'nmbssncb' }],
            headerText: {
              translation: [
                { language: 'fr', text: 'Bruxelles-Midi : travaux' },
                { language: 'nl', text: 'Brussel-Zuid : werken' },
              ],
            },
          },
        },
        {
          id: 'all',
          alert: {
            informedEntity: [{ agencyId: 'nmbssncb' }],
            headerText: { translation: [{ language: 'fr', text: 'Grève nationale' }] },
          },
        },
      ],
    })
    const a = feed('sncb')
    expect(live.status('fr', a.routes, a.nodes[0]).alerts).toEqual([
      { title: 'Grève nationale', detail: '', network: true },
    ])
    expect(live.status('nl', a.routes, a.nodes[1]).alerts[0].title).toBe('Brussel-Zuid : werken')
    const around = (i: number) =>
      area(net, { operator: 'sncb', center: a.nodes[i].stop.coord, radius: 500 }, 'fr', now).traffic[0]
    expect(around(0).alerts.map((v) => v.title)).toEqual(['Grève nationale'])
    expect(around(1).alerts.map((v) => v.title)).toContain('Bruxelles-Midi : travaux')
    rt('sncb')
  })
})
describe('Requêtes publiques', () => {
  test('aucune requête au fournisseur pour une recherche ou une date éloignée', () => {
    expect(networksFor({ action: 'search', query: 'Midi', language: 'nl' }, now)).toEqual([])
    expect(
      networksFor({ action: 'board', stop: 'tec:A', at: now + 86400, language: 'fr' }, now),
    ).toEqual([])
    expect(networksFor({ action: 'board', stop: 'stib:0012', at: now, language: 'de' }, now)).toEqual([
      'stib',
    ])
    expect(
      networksFor(
        { action: 'area', mode: 'train', center: [4.33, 50.84], radius: 2000, language: 'fr' },
        now,
      ),
    ).toEqual(['sncb'])
  })
  test('vérifie la langue, les bornes, le filtre et les dates côté serveur', () => {
    const q = { action: 'plan', language: 'de', ...request }
    expect(parseQuery(q, now)).toMatchObject(request)
    expect(parseQuery({ ...q, language: 'en' }, now)).toMatchObject({ ...request, language: 'en' })
    for (const invalid of [
      { operator: 'other' },
      { language: 'es' },
      { from: { coord: [-45, 80] } },
      { margin: -1 },
      { at: now + 400 * 86400 },
      { speed: 0 },
      { arriveBy: 1 },
      { action: 'unknown' },
      { line: 'a'.repeat(500) },
    ])
      expect(() => parseQuery({ ...q, ...invalid }, now)).toThrow()
    expect(() =>
      parseQuery({ action: 'area', center: [4.32, 50.83], radius: 50000, language: 'fr' }, nowSeconds()),
    ).toThrow()
  })
  test('conserve uniquement les horaires publiés des favoris, au maximum un jour', () => {
    const board = timetable(net, net.stops.get('sncb:A')!, { at: now, stop: 'sncb:A' }, 'fr')
    const item = board.departures[0]
    const saved = saveStop(
      board.stop,
      {
        ...board,
        departures: [
          { ...item, status: 'updated', departure: item.scheduled + 420, platform: '5' },
          { ...item, status: 'cancelled' },
          { ...item, status: 'skipped' },
        ],
      },
      now,
    )
    const offline = savedDepartures(saved, now)!
    expect(offline.departures).toEqual([
      { line: item.line, destination: item.destination, number: item.number, time: item.scheduled },
    ])
    expect(savedDepartures(saved, item.scheduled + 1)).toBeUndefined()
    expect(
      savedDepartures({ ...saved, saved: { at: now - 86401, departures: offline.departures } }, now),
    ).toBeUndefined()
    expect(
      savedDepartures(saveStop({ ...board.stop, id: 'different' }, board, now), now),
    ).toBeUndefined()
  })
  test('n’affiche pas deux fois la même minute pour un léger décalage', () => {
    const base = callTime(feed('sncb').find('first', day)!, 0)
    expect(minuteDifference({ ...base, scheduled: now + 8, departure: now + 55 })).toBe(0)
    expect(minuteDifference({ ...base, scheduled: now + 59, departure: now + 60 })).toBe(1)
  })
  test('les voyageurs voient les mêmes informations en français, néerlandais et allemand', () => {
    const n = net.stops.get('sncb:MIDI')!
    try {
      for (const [lang, code, place] of [
        ['fr', 'SNCB', 'Bruxelles-Midi'],
        ['nl', 'NMBS', 'Brussel-Zuid'],
        ['de', 'SNCB', 'Brüssel-Süd'],
      ] as const) {
        setLanguage(lang)
        const markup = renderToStaticMarkup(
          createElement(TransportStop, { stop: station(n, lang), choose: () => {} }),
        )
        expect(markup).toContain(place)
        expect(markup).toContain(code)
        const status = renderToStaticMarkup(
          createElement(ServiceStatus, {
            time: { ...callTime(feed('sncb').find('first', day)!, 1), platform: '7' },
            train: true,
          }),
        )
        expect(status).toContain({ fr: 'Voie', nl: 'Spoor', de: 'Gleis' }[lang] + ' 7')
      }
    } finally {
      setLanguage('fr')
    }
  })
})
