import { describe, expect, test } from 'bun:test'
import { InstancedMesh, Texture } from 'three'
import { track, move, distance, turnAngle } from '../shared/geo'
import { movingService, movingAt, displayedCoord, traceOf, type TripResult } from '../shared/transit'
import type { Coord } from '../shared/types'
import { fleetFor, stock, footprint, type Fleet } from '../client/map/fleet'
import { solveConsist, locateService } from '../client/map/convoy'
import { FleetModels } from '../client/map/fleetModels'

const families = Object.keys(stock) as Fleet[]
const start: Coord = [4.444, 50.412]
const corner = move(start, 0, 180)
const end = move(corner, 90, 180)
const path = track([start, corner, end])
const pose = { path, coord: corner, heading: 45, offset: path.lengths[1] }

describe('Véhicules belges', () => {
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
