import { describe, expect, test } from 'bun:test'
import { InstancedMesh, Texture } from 'three'
import { track, move, distance, turnAngle } from '../shared/geo'
import {
  movingService,
  movingAt,
  displayedCoord,
  traceOf,
  serviceProgress,
  type MovingService,
  type TripResult,
} from '../shared/transit'
import { cabFix, cabPosition, serviceCourse } from '../shared/serviceCourse'
import type { Coord } from '../shared/types'
import { fleetFor, stock, footprint, type Fleet } from '../shared/fleet'
import { solveConsist, locateService } from '../client/map/convoy'
import { panels } from '../client/map/panels'
import { gangwayGeometry, curveGangway } from '../client/map/gangway'
import { maximumBend, proportions, seam } from '../client/map/dimensions'
import { groupVehicles, type Slot } from '../client/map/spacing'
import { beginCorrection, correctedOffset, FleetMotion } from '../client/map/vehicleCorrection'
import { FleetModels } from '../client/map/fleetModels'

const families = Object.keys(stock) as Fleet[]
const start: Coord = [4.444, 50.412]
const corner = move(start, 0, 180)
const end = move(corner, 90, 180)
const path = track([start, corner, end])
const pose = { path, coord: corner, heading: 45, offset: path.lengths[1] }

describe('Véhicules belges', () => {
  test('une correction suit les virages, même au-delà de 310 m ou en revenant au quai', () => {
    const road = track([start, corner, move(corner, 90, 800)])
    function observation(time: number, offset: number, speed = 0): MovingService {
      const coord = road.at(offset)
      return {
        ref: 'a1',
        day: '2026-12-15',
        line: {
          id: 'tec:A1',
          operator: 'tec',
          mode: 'bus',
          name: 'A1',
          title: 'Airport',
          color: '#ffca00',
        },
        destination: 'Airport',
        index: 0,
        coord,
        time,
        source: 'gps',
        when: 1080,
        next: 'Airport',
        trace: {
          origin: 0,
          points: [start, corner, road.at(road.total)].flatMap((p) =>
            p.map((c, i) => Math.round((c - coord[i]) * 1e6)),
          ),
          motion: [0, offset],
          coast: speed ? { speed, limit: 300 } : undefined,
        },
      }
    }
    const motion = new FleetMotion()
    const first = observation(1000, 30)
    const second = observation(1020, 525)
    motion.update([first], 1000, true)
    motion.update([second], 1020, true)
    expect(motion.pose(second, 1020)?.offset).toBeCloseTo(30)
    const until = motion.until
    let prior = 30
    for (let i = 1; i <= 840; i++) {
      const at = 1020 + i / 60
      const pose = motion.pose(second, at)!
      expect(pose.offset).toBeGreaterThanOrEqual(prior - 1e-8)
      expect(pose.offset - prior).toBeLessThan(1)
      expect(distance(motion.position(second, at)!, road.at(pose.offset))).toBeLessThan(0.3)
      prior = pose.offset
      if (i === 180) motion.update([second], at, true)
    }
    expect(motion.until).toBe(until)
    expect(prior).toBe(525)
    const third = observation(1034, 330)
    motion.update([third], 1034, true)
    expect(motion.pose(third, 1034)?.offset).toBeCloseTo(525)
    const interrupted = motion.pose(third, 1038)!.offset
    expect(interrupted).toBeGreaterThan(330)
    expect(interrupted).toBeLessThan(525)
    const fourth = observation(1038, 390)
    motion.update([fourth], 1038, true)
    expect(motion.pose(fourth, 1038)?.offset).toBeCloseTo(interrupted)
    expect(motion.pose(fourth, 1052)?.offset).toBe(390)
    expect(motion.position(fourth, 1074)).toBeUndefined()
    motion.update([observation(1054, 500)], 1054, false)
    expect(motion.until).toBe(0)
    // The correction does not change a measurement or its arrival clock.
    expect(second.time).toBe(1020)
    expect(second.trace!.motion).toEqual([0, 525])
    const moving = observation(1080, 60, 10)
    const faster = observation(1084, 90, 10)
    motion.update([], 1079, true)
    motion.update([moving], 1080, true)
    motion.update([faster], 1084, true)
    let last = 100
    for (let i = 1; i <= 150; i++) {
      const value = motion.pose(faster, 1084 + i / 60)!.offset
      expect(value).toBeGreaterThanOrEqual(last - 1e-6)
      last = value
    }
    expect(last).toBeCloseTo(115)
  })
  test('la correction résorbe uniquement l’écart quand les deux mesures avancent à la même vitesse', () => {
    const correction = { from: 15, target: 18, duration: 2, start: 120, speed: 14, catchUp: false }
    expect(correctedOffset(correction, 32, 121)).toBeCloseTo(30.5)
    expect(correctedOffset(correction, 46, 122)).toBeCloseTo(46)
  })
  test('une nouvelle mesure garde la continuité sur la bonne branche du parcours', () => {
    const trip: MovingService = {
      ref: 'city',
      day: '2026-12-15',
      line: {
        id: 'tec:C',
        operator: 'tec',
        mode: 'bus',
        name: 'CITY',
        title: 'Boucle',
        color: '#ffca00',
      },
      destination: 'Parc',
      index: 0,
      coord: start,
      time: 1000,
      source: 'gps',
      when: 1030,
      next: 'Parc',
    }
    const next = { ...trip, time: 1015, coord: corner }
    const from = { ...pose, offset: 60, coord: path.at(60) }
    const shift = beginCorrection(trip, next, from, pose, 4, 1015)!
    expect(shift.duration).toBeGreaterThan(4)
    expect(correctedOffset(shift, pose.offset, 1015)).toBeCloseTo(60)
    expect(correctedOffset(shift, pose.offset, 1015.016)).toBeLessThan(60.1)
    expect(correctedOffset(shift, pose.offset, 1021)).toBe(pose.offset)
    for (const bad of [
      trip,
      { ...next, ref: 'other' },
      { ...next, day: '2026-12-16' },
      { ...next, time: 1050 },
      { ...next, source: 'network' } as const,
    ]) {
      expect(beginCorrection(trip, bad, from, pose, 4, 1015)).toBeUndefined()
    }
    const back = track([start, corner, start])
    const offset = back.total - 40
    const loop = { ...pose, path: back, coord: back.at(offset), offset }
    const origin = { origin: 500, points: [], motion: [] }
    const older = { ...trip, trace: origin }
    const later = { ...next, trace: origin }
    const last = { ...loop, coord: back.at(offset - 60), offset: offset - 60 }
    const along = beginCorrection(older, later, last, loop, 0, 1015)!
    expect(along.from).toBeCloseTo(last.offset)
    expect(
      beginCorrection(older, { ...later, trace: { ...origin, origin: 545 } }, last, loop, 0, 1015),
    ).toBeUndefined()
  })
  test('attribue les onze silhouettes par mode et réseau, y compris les bus de remplacement', () => {
    const examples = [
      ['tec', 'bus', 'A1', 'tecBus'],
      ['stib', 'bus', '71', 'stibBus'],
      ['delijn', 'bus', '77', 'lijnBus'],
      ['sncb', 'bus', 'BUS', 'railBus'],
      ['tec', 'metro', 'M2', 'bn'],
      ['tec', 'tram', 'T1', 'urbos'],
      ['stib', 'metro', '6', 'brussels'],
      ['stib', 'tram', '93', 'tng'],
      ['delijn', 'tram', 'T4', 'albatros'],
      ['sncb', 'train', 'IC', 'intercity'],
      ['sncb', 'train', 'S10', 'desiro'],
    ] as const
    for (const [operator, mode, name, expected] of examples)
      expect(fleetFor({ operator, mode, name })).toBe(expected)
    expect(examples).toHaveLength(families.length)
  })
  test('maintient les pivots au contact dans une courbe et aux extrémités, quelle que soit l’échelle', () => {
    for (const name of families) {
      const { unit, count, kind } = stock[name]
      const angle = name === 'bn' ? 59 : kind === 'tram' ? 38 : 24
      for (const scale of [1, 6]) {
        for (const offset of [0, pose.offset - 3, pose.offset, path.total]) {
          const { cars, joints } = solveConsist(name, { ...pose, offset }, scale)
          expect(cars.length).toBe(count)
          expect(joints.length).toBe(count - 1)
          const pivot = count % 2 ? cars[(count - 1) / 2] : joints[count / 2 - 1]
          expect(Math.hypot(pivot.x, pivot.y)).toBeLessThan(0.00001)
          for (const [i, j] of joints.entries()) {
            expect(Math.abs(j.bend)).toBeLessThanOrEqual(angle)
            for (const [c, sign] of [
              [cars[i], 1],
              [cars[i + 1], -1],
            ] as const) {
              const yaw = (c.heading * Math.PI) / 180
              expect(
                Math.hypot(
                  c.x + (sign * Math.sin(yaw) * unit) / 2 - j.x,
                  c.y + (sign * Math.cos(yaw) * unit) / 2 - j.y,
                ),
              ).toBeLessThan(0.0001)
            }
          }
          if (scale === 1 && (offset === 0 || offset === path.total))
            expect(Math.abs(turnAngle(cars[0].heading, offset === 0 ? 0 : 90))).toBeLessThan(0.02)
        }
      }
      expect(footprint(name, 14, true, false)).toBeLessThan(footprint(name, 17, true, true))
    }
  })
  test('réutilise les sections, masque les véhicules sortis et libère la texture commune une fois', () => {
    let releases = 0
    const texture = new Texture()
    texture.addEventListener('dispose', () => releases++)
    const models = new FleetModels(texture)
    function visible() {
      const meshes: InstancedMesh[] = []
      models.group.traverse((m) => {
        if (m instanceof InstancedMesh && m.visible) meshes.push(m)
      })
      return meshes
    }
    function frame(types: Fleet[], low: boolean) {
      models.begin(low)
      for (const [i, name] of types.entries())
        models.add(name, pose.coord, 8 * i, 0, 1, solveConsist(name, pose, 1))
      models.finish()
      return visible()
    }
    try {
      const one = frame(['urbos'], false)
      const many = frame(Array<Fleet>(24).fill('urbos'), false)
      expect(many.length).toEqual(one.length)
      expect(many.every((m, i) => one[i] === m)).toBeTrue()
      for (const low of [true, false]) {
        const batches = frame(families, low)
        expect(batches.length).toBeGreaterThan(families.length)
        for (const m of batches) {
          expect(m.count).toBeLessThanOrEqual(m.instanceMatrix.count)
          expect(m.instanceMatrix.array.every(Number.isFinite)).toBeTrue()
          for (const attribute of Object.values(m.geometry.attributes))
            expect(attribute.array.every(Number.isFinite)).toBeTrue()
        }
      }
      expect(frame([], false)).toHaveLength(0)
    } finally {
      models.dispose()
    }
    expect(releases).toBe(1)
    expect(models.group.children).toHaveLength(0)
  })
})

const run: TripResult = {
  ref: 'run',
  day: '2026-12-15',
  destination: 'Arts-Loi',
  alerts: [],
  line: { id: 'stib:6', operator: 'stib', mode: 'metro', color: '#006FB1', name: '6', title: '6' },
  calls: [start, corner, end].map((coord, i) => ({
    stop: { id: 'stib:' + i, coord, name: String(i), operator: 'stib', modes: ['metro'] },
    departure: [100, 130, 148][i],
    arrival: [100, 117, 148][i],
    scheduled: [100, 130, 148][i],
    scheduledArrival: [100, 117, 148][i],
    board: i !== 2,
    alight: i !== 0,
    status: 'planned',
  })),
  path: [start, corner, end],
  offsets: [0, 1, 2],
  schematic: false,
}
describe('Progression sur une voie', () => {
  test('un relevé en retrait de 578 m conserve le tracé affiché le temps du raccord', () => {
    const path = [start, move(start, 0, 1000), move(start, 0, 2050)]
    const service = {
      ...run,
      line: { ...run.line, mode: 'bus' as const },
      path,
      calls: run.calls.map((call, i) => ({ ...call, stop: { ...call.stop, coord: path[i] } })),
    }
    const observation = (time: number, metres: number) =>
      movingService(
        {
          ...service,
          vehicle: { day: run.day, coord: move(start, 0, metres), source: 'gps', time, speed: 0 },
        },
        time,
      )!
    const old = observation(104, 708)
    const next = observation(120, 130)
    const motion = new FleetMotion()
    motion.update([old], 104, true)
    motion.update([next], 120, true)
    expect(distance(motion.position(next, 120)!, old.coord)).toBeLessThan(0.3)
    expect(distance(motion.position(next, 127)!, next.coord)).toBeGreaterThan(1)
    expect(distance(motion.position(next, 134)!, next.coord)).toBeLessThan(0.3)
    expect(next.time).toBe(120)
  })
  test('un bus en mouvement avance jusqu’au prochain quai, sans modifier la mesure pour le suivi', () => {
    const coord = move(start, 0, 85)
    const trip: TripResult = {
      ...run,
      line: { ...run.line, mode: 'bus', operator: 'tec' },
      vehicle: { day: run.day, time: 105, source: 'gps', coord, speed: 12, bearing: 0, segmentEnd: 1 },
    }
    const bus = movingService(trip, 110)!
    const course = serviceCourse(trip)!
    const fix = cabFix(course, trip, 110)
    expect(bus.time).toBe(105)
    expect(bus.coord).toEqual(coord)
    expect(movingAt(bus, 110)).toBeTrue()
    for (const t of [106, 110, 117, 129, 140]) {
      const observed = serviceProgress(trip, t)!
      const cab = cabPosition(course, trip, t, fix)!
      const position = displayedCoord(bus, t)!
      expect(observed.coord).toEqual(coord)
      expect(observed.atStop).toBeFalse()
      expect(cab.projected).toBeTrue()
      expect(distance(position, course.path.at(cab.offset))).toBeLessThan(0.2)
      expect(distance(start, position)).toBeLessThan(180.2)
      if (t >= 117) expect(distance(position, corner)).toBeLessThan(0.2)
    }
    expect(distance(displayedCoord(bus, 110)!, coord)).toBeGreaterThan(45)
    expect(displayedCoord(bus, 141)).toBeUndefined()
    expect(movingAt(bus, 141)).toBeFalse()
  })
  test('Couillet · une déviation conserve la position et le cap mesurés et saute Pechon', () => {
    const coord = move(start, 270, 440)
    const trip: TripResult = {
      ...run,
      line: { ...run.line, mode: 'bus', operator: 'tec', name: '13' },
      calls: run.calls.map((c, i) => (i === 1 ? { ...c, status: 'skipped' } : c)),
      vehicle: { source: 'gps', day: run.day, time: 106, coord, bearing: 148, speed: 9, segmentEnd: 1 },
    }
    const vehicle = movingService(trip, 110)!
    expect(vehicle.trace).toBeUndefined()
    expect(locateService(vehicle, 114)).toEqual({ coord, offset: 0, heading: 148 })
    expect(serviceProgress(trip, 110)).toMatchObject({ index: 2, atStop: false, offRoute: true })
    const course = serviceCourse(trip)!
    expect(cabPosition(course, trip, 110, cabFix(course, trip, 110))).toBeUndefined()
    delete trip.vehicle!.segmentEnd
    expect(movingService(trip, 110)!.next).toBe('')
    expect(displayedCoord(vehicle, 142)).toBeUndefined()
  })
  test('Gare Centrale · pas de durée fixe quand la rame repart ou reste à quai', () => {
    for (const time of [117, 118, 126, 150, 192]) {
      const vehicle = {
        day: run.day,
        time,
        coord: corner,
        source: 'gps' as const,
        stopped: true,
        speed: 0,
      }
      expect(serviceProgress({ ...run, vehicle }, time)).toMatchObject({
        index: 1,
        atStop: true,
        done: false,
      })
      const start = {
        ...vehicle,
        stopped: false,
        coord: move(corner, 180, 4),
        speed: 3,
        bearing: 0,
        segmentEnd: 2,
        leftPlatform: true,
      }
      expect(serviceProgress({ ...run, vehicle: start }, time + 1)).toMatchObject({
        index: 2,
        atStop: false,
      })
    }
  })
  test('aucune avancée inventée à l’arrêt, en sens contraire ou sans géométrie fiable', () => {
    const base = {
      day: run.day,
      time: 105,
      source: 'gps' as const,
      coord: move(start, 0, 47),
      speed: 9,
      bearing: 0,
    }
    for (const delta of [
      { speed: 0 },
      { bearing: 179 },
      { speed: undefined },
      { coord: move(start, 270, 90) },
    ]) {
      const vehicle = { ...base, ...delta }
      const item = movingService({ ...run, vehicle }, 106)!
      expect(movingAt(item, 110)).toBeFalse()
      expect(displayedCoord(item, 110)).toEqual(vehicle.coord)
    }
    expect(movingAt(movingService({ ...run, vehicle: base, schematic: true }, 106)!, 108)).toBeFalse()
    expect(serviceProgress({ ...run, vehicle: { ...base, day: '2026-12-14' } }, 107)?.source).toBe(
      'planned',
    )
    const late = { ...run, vehicle: { ...base, time: 180 } }
    expect(movingService(late, 182)?.source).toBe('gps')
    expect(movingService(late, 216)).toBeUndefined()
  })
  test('se cale sur l’arrêt entre deux mises à jour, puis prend le virage sans couper', () => {
    const v = movingService(run, 109)!
    expect(traceOf(v)).toBe(traceOf(v))
    expect(movingAt(v, 116)).toBeTrue()
    for (const time of [117, 119, 124.5, 129.99]) {
      expect(distance(displayedCoord(v, time)!, corner)).toBeLessThan(0.2)
      expect(movingAt(v, time)).toBeFalse()
    }
    expect(movingAt(v, 130.3)).toBeTrue()
    expect(Math.abs(turnAngle(locateService(v, 115)!.heading, 0))).toBeLessThan(0.05)
    expect(Math.abs(turnAngle(locateService(v, 135)!.heading, 90))).toBeLessThan(0.05)
    expect(displayedCoord(v, 149)).toBeUndefined()
  })
  test('une mesure GPS hors de la voie garde sa position et expire sans extrapolation', () => {
    const coord = move(corner, 270, 120)
    const v = movingService({ ...run, vehicle: { source: 'gps', coord, time: 105 } }, 109)!
    expect(movingAt(v, 120)).toBeFalse()
    expect(locateService(v, 122)?.coord).toEqual(coord)
    expect(locateService(v, 122)?.path).toBeUndefined()
    expect(locateService(v, 141)).toBeUndefined()
  })
})

test('vitres, portières et bandes colorées occupent chacune une seule surface', () => {
  const { paint, draw } = panels()
  paint(0, 10, 0, 4, 'body', 0.6, 1.4)
  paint(0, 10, 1, 1.3, 'trim')
  paint(1, 9.5, 1.2, 3.8, 'window')
  paint(3, 5, 0.1, 3.87, 'door')
  paint(3.2, 4.9, 1.1, 3.8, 'glass')
  const seen: number[][] = []
  let area = 0
  draw((l, r, b, t, c, lo, hi) => {
    for (const [x, y, a, z] of seen) expect(r <= x || l >= y || t <= a || b >= z).toBeTrue()
    if (c === 'body') {
      expect(lo).toBeCloseTo(0.6 + 0.2 * b)
      expect(hi).toBeCloseTo(0.6 + 0.2 * t)
    }
    area += (r - l) * (t - b)
    seen.push([l, r, b, t])
  })
  expect(area).toBeCloseTo(40)
})

test('les extrémités des soufflets épousent les deux voitures, même élargies au zoom minimal', () => {
  for (const low of [false, true]) {
    const mesh = gangwayGeometry(low)
    const p = mesh.attributes.position
    const terms = mesh.morphAttributes.position!
    const factors: number[] = []
    for (const name of families) {
      const v = stock[name]
      if (v.count < 2 || name === 'bn') continue
      for (const scale of [0.96, 1.8, 5, 21]) {
        const w = v.width * proportions(v, scale).width * 0.5
        const l = seam(v) + 0.068
        const angle = maximumBend(v, scale)
        for (const bend of [-angle, 0, angle]) {
          const half = (bend * Math.PI) / 360
          expect(seam(v) - w * Math.abs(Math.tan(half))).toBeGreaterThan(0.05)
          curveGangway(factors, bend, w * 0.93, l)
          for (let j = 0; j < p.count; j++) {
            const t = p.getY(j)
            if (Math.abs(t) < 0.999) continue
            const x = w * 0.93 * terms.reduce((x, v, i) => x + v.getX(j) * factors[i], p.getX(j))
            const y = l * terms.reduce((y, v, i) => y + v.getY(j) * factors[i], p.getY(j))
            const end = x * Math.sin(half) + t * y * Math.cos(half)
            expect(end).toBeCloseTo(l, 5)
            expect(t * y).toBeGreaterThan(0)
          }
        }
      }
    }
    mesh.dispose()
  }
})

test('un zoom lointain ne prélève jamais la courbe du retour dans une autre rue', () => {
  const line = track([start, corner, end, move(end, 180, 120)])
  const centre = 92
  for (const name of families) {
    const local = { path: line, offset: centre, coord: line.at(centre), heading: 0 }
    const { cars } = solveConsist(name, local, 35)
    for (const car of cars) expect(Math.abs(car.heading)).toBeLessThan(0.05)
  }
})

test('les véhicules au même point gardent un seul repère et chaque ligne reste accessible', () => {
  const v = movingService(run, 109)!
  const slot = (ref: string, x: number, y: number, heading: number): Slot => ({
    run: { ...v, ref },
    pose: { ...pose, heading },
    x,
    y,
    scale: 1,
  })
  const a = slot('a', 0, 0, 0),
    b = slot('b', 0, 0, 180),
    c = slot('c', 4, 0, 0)
  const first = groupVehicles([b, c, a], new Map())
  expect(first.groups.map((g) => g.run.ref)).toEqual(['a', 'c'])
  expect(first.groups[0].others).toEqual([b.run])
  const after = groupVehicles([{ ...b, x: 2.71 }, a], first.owners)
  expect(after.groups).toHaveLength(1)
  expect(after.groups[0].run).toBe(a.run)
  expect(groupVehicles([{ ...b, x: 3.3 }, a], after.owners).groups).toHaveLength(2)
  expect(groupVehicles([{ ...b, y: 97 }, a], first.owners).groups).toHaveLength(2)
  b.run.source = 'gps'
  expect(groupVehicles([a, b], after.owners).groups[0].run).toBe(b.run)
})
