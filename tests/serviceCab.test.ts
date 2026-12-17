import { describe, expect, test } from 'bun:test'
import type { Coord } from '../shared/types'
import { distance, move } from '../shared/geo'
import {
  serviceProgress,
  displayedCoord,
  movingAt,
  movingService,
  type Operator,
  type Mode,
  type TripResult,
} from '../shared/transit'
import { cabLayout, driverDesk, passengerCar } from '../client/cab/interior'
import { Batch } from '../client/city/batch'
import {
  serviceCourse,
  cabFix,
  cabPosition,
  replay,
  adjacentStop,
  cabDistance,
} from '../shared/serviceCourse'
import { tripSection, sectionGeometry } from '../shared/segment'
import { scanCourse, tunnelProfile } from '../shared/tunnelProfile'
import { passage } from '../shared/metro'
import { tt, ride } from './network'
import { metroService } from '../client/transit/metroService'
import { buildRails, underground } from '../client/map/railNetwork'
import { lookupTunnels } from '../shared/tunnels'
import { stock, type Fleet } from '../shared/fleet'
import { nativeArea, nativeDisplay } from '../server/transit/mobile'

function fixture(operator: Operator = 'stib', mode: Mode = 'metro', name = '1'): TripResult {
  const origin: Coord = [4.358, 50.846]
  const bend = move(origin, 70, 200)
  const path = [origin, move(origin, 70, 125), bend, move(bend, 157, 49), move(bend, 157, 400)]
  const offsets = [0, 2, 4]
  return {
    ref: 'a',
    line: { id: 'b', operator, mode, name, color: '#1388a3', title: '1' },
    alerts: [],
    day: '2026-12-15',
    destination: 'C',
    schematic: false,
    path,
    offsets,
    calls: offsets.map((point, i) => {
      const t = 1000 + i * 100
      return {
        stop: { operator, id: 'stop' + i, name: 'Stop ' + i, modes: [mode], coord: path[point] },
        arrival: t,
        departure: t + (i === 1 ? 10 : 0),
        scheduledArrival: t,
        scheduled: t,
        board: true,
        alight: true,
        status: 'planned',
      }
    }),
  }
}

const vehicles: [Operator, Mode, string, Fleet][] = [
  ['tec', 'bus', 'A1', 'tecBus'],
  ['sncb', 'bus', 'S', 'railBus'],
  ['stib', 'bus', '12', 'stibBus'],
  ['delijn', 'bus', '1', 'lijnBus'],
  ['tec', 'metro', 'M2', 'bn'],
  ['stib', 'metro', '5', 'brussels'],
  ['tec', 'tram', '1', 'urbos'],
  ['stib', 'tram', '10', 'tng'],
  ['delijn', 'tram', 'T1', 'albatros'],
  ['sncb', 'train', 'S1', 'desiro'],
  ['sncb', 'train', 'IC', 'intercity'],
]
describe('quais et horaires SNCB', () => {
  test('limite les estimations de présence aux quais voyageurs connus et à proximité de l’horaire', () => {
    const trip = fixture('sncb', 'train', 'IC')
    expect(movingService(trip, 950)).toBeUndefined()
    trip.calls[0].platform = '5'
    trip.calls[2].platform = '6'
    expect(movingService(trip, 819)).toBeUndefined()
    expect(movingService(trip, 820)?.terminal).toEqual({ event: 'departure', platform: '5' })
    expect(movingService(trip, 1290)?.terminal).toEqual({ event: 'arrival', platform: '6' })
    expect(movingService(trip, 1291)).toBeUndefined()
    trip.calls[0].board = false
    trip.calls[2].alight = false
    expect(movingService(trip, 960)).toBeUndefined()
    expect(movingService(trip, 1210)).toBeUndefined()
  })
  test('un bulletin antérieur au départ du train ne confirme pas le départ', () => {
    const trip = fixture('sncb', 'train', 'IC')
    trip.calls[0].platform = '5'
    trip.rail = { issued: 998, departures: [0] }
    const cab = serviceCourse(trip)!
    expect(serviceProgress(trip, 1015)).toMatchObject({ index: 0, atStop: true, pendingDeparture: true })
    expect(cabPosition(cab, trip, 1015)?.offset).toBe(0)
    expect(movingService(trip, 1015)?.terminal).toEqual({ event: 'pending', platform: '5' })
    expect(serviceProgress(trip, 1040)?.routeOffset).toBeGreaterThan(0)
    expect(serviceProgress(trip, 1100)).toMatchObject({ index: 1, atStop: true })
    trip.rail = { issued: 1008, departures: [1] }
    expect(serviceProgress(trip, 1015)?.pendingDeparture).toBeTrue()
    trip.rail.departures = [0]
    expect(serviceProgress(trip, 1015)?.pendingDeparture).toBeFalse()
    trip.rail = { issued: 700, departures: [] }
    expect(serviceProgress(trip, 1015)?.pendingDeparture).toBeFalse()
    trip.rail = undefined
    expect(serviceProgress(trip, 1015)?.routeOffset).toBeGreaterThan(0)
  })
})
describe('cabines belges', () => {
  for (const [operator, mode, line, family] of vehicles) {
    test(operator + ' ' + mode + ' ' + line + ' · ' + family, () => {
      const trip = fixture(operator, mode, line)
      const course = serviceCourse(trip)!
      expect(course.family).toBe(family)
      expect(course.vehicle).toBe(stock[family])
      for (const at of [950, 1000, 1047, 1100, 1105, 1110, 1150, 1199, 1200, 1210]) {
        const progress = serviceProgress(trip, at)!
        const cab = cabPosition(course, trip, at)!
        const native = nativeDisplay(trip, at, false)
        expect(native.family).toBe(family)
        expect(native.offset).toBeCloseTo(cab.offset, 4)
        expect([native.stopped, native.index, native.done, native.waiting]).toEqual([
          cab.atStop,
          cab.index,
          cab.done,
          cab.waiting,
        ])
        expect(native.tunnels).toBeUndefined()
        if (native.motion) {
          expect(native.motion.family).toBe(family)
          const web = movingService(trip, at)!
          expect(native.motion.time).toBe(web.time)
          expect(native.motion.source).toBe(web.source)
          expect(native.motion.coord).toEqual(web.coord)
          const local = nativeArea({ stops: [], vehicles: [web], traffic: [], tracks: [] })
          expect(local.vehicles[0]).toEqual(native.motion)
        }
        expect(progress.routeOffset).toBeCloseTo(cab.offset, 4)
        expect([cab.atStop, cab.index, cab.done, cab.waiting]).toEqual([
          progress.atStop,
          progress.index,
          progress.done,
          progress.waiting,
        ])
        expect(distance(course.position(cab.offset), progress.coord)).toBeLessThan(0.05)
      }
      expect(course.heading(-10)).toBeCloseTo(70, 0)
      expect(course.heading(750)).toBeCloseTo(157, 0)
      const { east, south } = cabDistance(course.position(0), course.position(1))
      expect(east).toBeGreaterThan(0)
      expect(south).toBeLessThan(0)
      for (const [w, h] of [
        [350, 692],
        [860, 340],
      ]) {
        const g = new Batch()
        driverDesk(g, cabLayout(w, h, w > h ? 52 : 78), course.vehicle)
        if (w > h) passengerCar(g, course.vehicle)
        const mesh = g.finish()
        const vertices = mesh.geometry.getAttribute('position').array
        expect(vertices.length).toBeGreaterThan(800)
        expect(vertices.every(Number.isFinite)).toBe(true)
        mesh.geometry.dispose()
      }
    })
  }
  test('la cabine perd un relevé périmé sans extrapoler un véhicule hors du tracé', () => {
    const trip = fixture()
    const course = serviceCourse(trip)!
    const at = 1033
    trip.vehicle = { time: at, source: 'gps', coord: course.position(197) }
    const fix = cabFix(course, trip, at)
    expect(cabPosition(course, trip, at, fix)).toMatchObject({
      atStop: true,
      source: 'gps',
      index: 1,
      offset: course.stops[1],
    })
    expect(cabPosition(course, trip, at + 38, fix)?.source).toBeUndefined()
    trip.vehicle = { time: at, source: 'network', coord: course.position(70) }
    expect(cabPosition(course, trip, at + 63, cabFix(course, trip, at))?.source).toBe('network')
    trip.vehicle.coord = move(course.position(20), 275, 900)
    expect(cabFix(course, trip, at)).toBeUndefined()
  })
  test('la fiche, le véhicule et la cabine suivent le même arrêt même avec du retard', () => {
    const trip = fixture('tec', 'bus', '18')
    const course = serviceCourse(trip)!
    const now = 1144
    trip.vehicle = { time: now, source: 'gps', coord: course.position(198) }
    const current = serviceProgress(trip, now)!
    expect(current).toMatchObject({ index: 1, atStop: true, source: 'gps', coord: trip.vehicle.coord })
    expect(movingService(trip, now, current)).toMatchObject({ index: 1, next: trip.calls[1].stop.name })
    expect(cabPosition(course, trip, now, cabFix(course, trip, now))).toMatchObject({
      index: 1,
      atStop: true,
    })
    expect(serviceProgress(trip, now + 37)).toMatchObject({ index: 2, source: 'planned', atStop: false })
    trip.calls[1].status = 'skipped'
    expect(serviceProgress(trip, now)).toMatchObject({ index: 2, atStop: false })
  })
  test('aucun passage fictif aux arrêts supprimés, aucune cabine si la course entière est supprimée', () => {
    const trip = fixture()
    trip.calls[1].status = 'skipped'
    const course = serviceCourse(trip)!
    expect(cabPosition(course, trip, 1100)).toMatchObject({ index: 2, atStop: false })
    expect(adjacentStop(trip, 1000, 1)).toBe(1200)
    expect(adjacentStop(trip, 1200, -1)).toBe(1000)
    for (const c of trip.calls) c.status = 'cancelled'
    expect(serviceCourse(trip)).toBeUndefined()
    expect(cabPosition(course, trip, 1111)).toBeUndefined()
  })
  test('une avance rapide marque aussi les arrêts sans durée indiquée et ignore le temps en arrière-plan', () => {
    const trip = fixture()
    trip.calls[1].departure = 1100
    const c = serviceCourse(trip)!
    const run = replay(c, trip, 1099, 60, 0)
    expect(run(65)).toBe(1100)
    expect(run(665)).toBe(1100)
    expect(run(900)).toBeGreaterThan(1100)
    expect(run(129000)).toBeLessThan(1120)
  })
  test('les index erronés de la géométrie ne provoquent pas de saut en cabine', () => {
    for (const offsets of [
      [0, 2],
      [0, 2, 5],
      [0, 4, 3],
    ]) {
      expect(serviceCourse({ ...fixture(), offsets })).toBeUndefined()
    }
  })
  test('seul le mode sur le même axe entre dans le tunnel', () => {
    const sample: ['metro', ...number[]] = ['metro', 435400, 5084650, 436500, 5084650]
    const below = lookupTunnels('metro', [sample])
    const above = lookupTunnels('bus', [sample])
    for (const heading of [83, 90, -90]) {
      expect(below([4.36, 50.84655], heading)).toBe(true)
      expect(above([4.36, 50.84655], heading)).toBe(false)
    }
    expect(below([4.36, 50.84655], -8)).toBe(false)
    expect(below([4.36, 50.85], 90)).toBe(false)
  })
})
test('le tunnel national distingue les quais souterrains de la surface sur les quatre réseaux', () => {
  const metro = lookupTunnels('metro')
  expect(metro([4.35249, 50.84982], 138)).toBe(true) // De Brouckère
  expect(metro([4.45062, 50.41717], 129)).toBe(true) // Waterloo
  expect(metro([4.4439, 50.4147], 85)).toBe(true) // Palais
  expect(metro([4.43716, 50.4154], 105)).toBe(false) // Piges
  const train = lookupTunnels('train')
  expect(train([4.33605, 50.8358], 13)).toBe(false) // Bruxelles-Midi
  expect(train([4.35681, 50.84542], 17)).toBe(true) // Bruxelles-Central
  expect(train([4.36164, 50.86047], 16)).toBe(false) // Bruxelles-Nord
  expect(lookupTunnels('tram')([4.42045, 51.21626], 3)).toBe(true) // Antwerpen Diamant
})
test('un coude de bus se négocie en suivant la chaussée et sans faire pivoter le regard sur place', () => {
  const trip = fixture('stib', 'bus', '89')
  const course = serviceCourse(trip)!
  for (let s = 185; s < 225; s += 0.5) {
    expect(distance(course.centerline(s), course.position(s))).toBeLessThan(2)
    expect(Math.abs(course.lookAhead(s + 0.5) - course.lookAhead(s))).toBeLessThan(9)
  }
  expect(course.lookAhead(201)).toBeGreaterThan(course.heading(201))
})
test('un aperçu d’itinéraire reste entre les arrêts choisis et un horaire s’ouvre au quai demandé', () => {
  const trip = fixture()
  const segment = serviceCourse(trip, { start: 1, end: 2 })!
  expect(segment).toMatchObject({ start: 1110, end: 1200, first: 1, last: 2 })
  expect(replay(segment, trip, 1000, 1, 0)(0)).toBe(1110)
  expect(serviceCourse(trip, { index: 1 })).toMatchObject({ start: 1110, end: 1200 })
  expect(serviceCourse(trip, { start: 1, end: 0 })).toBeUndefined()
  trip.calls[1].status = 'skipped'
  expect(serviceCourse(trip, { start: 1, end: 2 })).toBeUndefined()
})
test('fiche, carte et conduite partagent les mêmes heures et le même quai, même sur une boucle', () => {
  const trip = fixture('sncb', 'train', 'IC')
  trip.calls[2].stop = trip.calls[0].stop
  trip.path[4] = trip.path[0]
  const choice = { start: 1, end: 2 }
  const section = tripSection(trip, choice)
  const course = serviceCourse(trip, choice)!
  expect(section).toMatchObject({
    from: 1,
    to: 2,
    partial: true,
    limited: true,
    departure: 1110,
    arrival: 1200,
    playable: true,
  })
  expect(course.start).toBe(section.departure)
  expect(course.end).toBe(section.arrival)
  const clipped = sectionGeometry(trip, section.from, section.to)
  expect(clipped.path).toEqual(trip.path.slice(2))
  expect(clipped.stops).toEqual(trip.calls.slice(1).map((c) => c.stop))
  expect(clipped.anchors).toEqual([trip.path[2], trip.path[4]])
  expect(tripSection(trip, choice, true)).toMatchObject({
    from: 0,
    to: 2,
    partial: false,
    limited: true,
    departure: 1000,
    arrival: 1200,
  })
  expect(tripSection(trip, { index: 1 })).toEqual(section)
  expect(tripSection(trip)).toMatchObject({ limited: false, partial: false, departure: 1000 })
  expect(trip.calls).toHaveLength(3)
  expect(trip.offsets).toEqual([0, 2, 4])
})
test('un arrêt supprimé ne fait pas partir la vue du mauvais quai', () => {
  const trip = fixture('tec', 'bus')
  trip.calls[0].status = 'skipped'
  expect(tripSection(trip, { start: 0, end: 1 }).playable).toBe(false)
  expect(tripSection(trip, { index: 0 }).playable).toBe(false)
  expect(tripSection(trip)).toMatchObject({ first: 1, last: 2, departure: 1110, playable: true })
  expect(tripSection(trip, { start: 22, end: 28 })).toMatchObject({ playable: false, partial: false })
  expect(sectionGeometry(trip, 1, 2).anchors).toBeUndefined()
  trip.calls[1].status = 'cancelled'
  expect(tripSection(trip).playable).toBe(false)
})

test('le plan et la cabine partagent la même détection de tunnel et ignorent les traversées brèves', () => {
  const trip = fixture('stib', 'metro')
  const course = serviceCourse(trip)!
  const survey = tunnelProfile(trip, course)
  expect(tunnelProfile({ ...trip })).toBe(survey)
  expect(tunnelProfile({ ...trip, schematic: true }, course).inside(120)).toBeFalse()
  expect(lookupTunnels('metro')).toBe(lookupTunnels('metro'))
  const check = scanCourse(
    { ...course, centerline: (s) => [s, 0], heading: () => 90 },
    ([s]) =>
      (s >= 21 && s < 30) || (s >= 81 && s < 126) || (s >= 132 && s < 213) || (s >= 246 && s < 300),
  )
  expect(check.inside(25)).toBeFalse()
  expect(check.inside(80)).toBeFalse()
  expect(check.inside(81)).toBeTrue()
  expect(check.inside(128)).toBeTrue()
  expect(check.inside(213)).toBeFalse()
  expect(check.section(213)).toBeUndefined()
  const window = check.section(125)!
  expect(check.section(250)).toBe(window)
  expect(window.tunnels).toEqual([
    [81, 213],
    [246, 300],
  ])
  for (let s = 0; s < course.path.total; s += 1.24) {
    expect(!!check.section(s)).toBe(check.inside(s))
  }
})

test('un passage souterrain à Bruxelles-Central ne plonge pas le bus en surface dans le noir', () => {
  const point: Coord = [4.35718, 50.84568]
  const direction = 37
  const railway = lookupTunnels('train')
  expect(railway(point, direction)).toBeTrue()
  expect(lookupTunnels('bus')(point, direction)).toBeFalse()
  expect(railway(point, direction + 90)).toBeFalse()
})

test('le trajet TEC national retrouve les quais détaillés de Charleroi seulement pour le bon parcours', () => {
  const { run } = ride
  const rails = buildRails(tt)
  const base = fixture('tec', 'metro', run.line)
  const trip: TripResult = {
    ...base,
    ref: run.trip.id,
    day: run.date,
    calls: run.visits.map((v, i) => ({
      ...base.calls[0],
      arrival: v.arrival,
      departure: v.departure,
      scheduled: v.departure,
      scheduledArrival: v.arrival,
      stop: {
        ...base.calls[0].stop,
        id: String(i),
        name: v.station.name,
        coord: tt.data.platforms[v.platform].coord,
      },
    })),
  }
  const local = metroService(trip, tt, rails)!
  expect(local.run).toBe(run)
  const mapped = { ...trip, path: local.rail.path.coords, offsets: local.offsets }
  const start = run.visits[0].departure
  const atSambre = start + 30
  const handheld = nativeDisplay(mapped, atSambre, true)
  expect(handheld).toMatchObject({ family: 'bn', stopped: true, index: 1 })
  expect(handheld.tunnels?.length).toBeGreaterThan(0)
  expect(handheld.motion).toBeUndefined()
  // The guided M2 keeps a private clock through the Waterloo–Palais tunnel.
  // It must hit the same platform at the same time as the timetable.
  const boarding = run.visits.findIndex((v) => v.station.name === 'Waterloo')
  const departure = run.visits[boarding].departure
  const destination = passage(run.visits[boarding + 1], run)
  const guide = nativeDisplay(mapped, departure, true)
  expect(guide.motion).toBeUndefined()
  expect(guide.family).toBe('bn')
  const clock = guide.rideClock!
  expect(clock.length).toBeGreaterThan(4)
  expect(clock.at(-2)).toBeLessThanOrEqual(150)
  let reached = false
  for (let i = 0; i < clock.length; i += 2) {
    const at = departure + clock[i]
    if (i) {
      expect(clock[i]).toBeGreaterThan(clock[i - 2])
      expect(clock[i + 1]).toBeGreaterThanOrEqual(clock[i - 1])
    }
    expect(Math.abs(clock[i + 1] - serviceProgress(mapped, at)!.routeOffset!)).toBeLessThan(0.06)
    if (at === destination) {
      expect(Math.abs(clock[i + 1] - local.rail.offsets[boarding + 1])).toBeLessThan(0.06)
      reached = true
    }
  }
  expect(reached).toBeTrue()
  const observed = nativeDisplay(
    {
      ...mapped,
      vehicle: {
        time: departure,
        day: mapped.day,
        coord: mapped.path[mapped.offsets[boarding]],
        source: 'gps',
      },
    },
    departure,
    false,
  )
  expect(observed.motion?.source).toBe('gps')
  expect(observed.rideClock).toBeUndefined()
  expect(nativeDisplay(mapped, start - 60, false).rideClock).toBeUndefined()
  expect(nativeDisplay(mapped, run.visits.at(-1)!.departure + 61, false).rideClock).toBeUndefined()
  expect(adjacentStop(mapped, start, 1)).toBe(atSambre)
  expect(adjacentStop(mapped, atSambre, 1)).toBe(start + 60)
  expect(adjacentStop(mapped, atSambre, -1)).toBe(start)
  expect(serviceCourse(mapped, { start: 0, end: 1 })?.end).toBe(atSambre)
  const vehicle = movingService(mapped, start)!
  for (const dt of [26, 30, 34]) {
    expect(movingAt(vehicle, start + dt)).toBeFalse()
    expect(distance(displayedCoord(vehicle, start + dt)!, mapped.path[local.offsets[1]])).toBeLessThan(
      0.25,
    )
    expect(serviceProgress(mapped, start + dt)).toMatchObject({ atStop: true, index: 1 })
  }
  expect(movingAt(vehicle, start + 36)).toBeTrue()
  expect(mapped.calls[1].arrival).toBe(start)
  for (const [i, v] of run.visits.entries()) {
    const s = serviceProgress(mapped, passage(v, run))!.routeOffset!
    expect(s).toBeCloseTo(local.rail.offsets[i], 1)
    expect(handheld.tunnels!.some(([a, b]) => s >= a && s <= b)).toBe(underground(local.rail, s))
    if (v.station.name === 'Palais' || v.station.name === 'Waterloo')
      expect(underground(local.rail, s)).toBeTrue()
    if (v.station.name === 'Piges') expect(underground(local.rail, s)).toBeFalse()
  }
  expect(metroService({ ...trip, ref: 'autre' }, tt, rails)).toBeUndefined()
  expect(metroService({ ...trip, calls: trip.calls.slice(1) }, tt, rails)).toBeUndefined()
  const changed = structuredClone(trip)
  changed.calls[1].stop.coord = move(trip.calls[1].stop.coord, 60, 55)
  expect(metroService(changed, tt, rails)).toBeUndefined()
})

test('un tunnel reste visible sur le tronçon connu sans déborder sur une portion indicative', () => {
  const trip = fixture('sncb', 'train', 'IC')
  trip.schematic = true
  trip.gaps = [[0, 2]]
  const course = serviceCourse(trip)!
  expect(course.aligned(16)).toBeFalse()
  expect(course.aligned(230)).toBeTrue()
  const profile = scanCourse(course, () => true, course.aligned)
  expect(profile.inside(78)).toBeFalse()
  expect(profile.section(78)).toBeUndefined()
  expect(profile.inside(270)).toBeTrue()
  expect(profile.section(270)?.tunnels?.[0][0]).toBeCloseTo(course.stops[1], -1)
  expect(sectionGeometry(trip, 0, 1).schematic).toBeTrue()
  expect(sectionGeometry(trip, 1, 2).schematic).toBeFalse()
})
