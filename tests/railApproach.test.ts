import { expect, test } from 'bun:test'
import type { Coord } from '../shared/types'
import { bearing, distance, move, track, turnAngle } from '../shared/geo'
import { platformsAt } from '../shared/platforms'
import { trainGeometry } from '../server/transit/railway'
import { stationCanopies } from '../client/cab/streetBlocks'
import { location } from '../shared/space'
import { nearbyPlatforms, stationYard } from '../client/cab/stationYard'
import { Batch } from '../client/city/batch'
import { place } from '../client/city/space'
import { legAt } from '../client/map/trackLeg'
import { solveConsist } from '../client/map/convoy'

const north: Coord = [4.3607, 50.8605]
const schaerbeek: Coord = [4.378675, 50.87858]
const platforms: [Coord, Coord, number][] = [
  [north, schaerbeek, 49],
  [[4.401, 50.4115], [4.4387, 50.4041], 100],
  [[4.3572, 50.8455], north, 16],
]

test('à Schaerbeek, Charleroi et Bruxelles le dernier wagon reste parallèle aux quais', () => {
  for (const [a, b, expected] of platforms) {
    for (const reverse of [false, true]) {
      const geometry = trainGeometry(reverse ? [b, a] : [a, b])
      expect(geometry.schematic).toBeFalse()
      const path = track(geometry.path)
      const offset = reverse ? 0 : path.total
      const heading = path.bearingAt(offset, 5)
      const coord = path.at(offset)
      expect(distance(coord, b)).toBeLessThan(45)
      expect(Math.abs(turnAngle(expected + (reverse ? 180 : 0), heading))).toBeLessThan(4)
      for (const scale of [1, 3, 7]) {
        const { cars } = solveConsist('intercity', { coord, heading, offset, path }, scale)
        for (const c of cars) expect(Math.abs(turnAngle(heading, c.heading))).toBeLessThan(1)
      }
    }
  }
})

test('le faisceau de Bruxelles-Nord conserve une seule copie des quais voisins', () => {
  const { path } = trainGeometry([[4.3572, 50.8455], north])
  const eye = path.at(-1)!
  const heading = bearing(path.at(-2)!, eye)
  const islands = nearbyPlatforms(eye, heading)
  expect(islands.length).toBeGreaterThan(2)
  expect(islands.length).toBeLessThan(platformsAt(eye, heading).length)
  for (const p of islands) expect(Math.abs(p.cross) - p.width / 2).toBeGreaterThanOrEqual(5)
  const g = new Batch()
  stationYard(g, place(0, 0, heading), eye, heading, 0.76)
  const mesh = g.finish()
  const points = mesh.geometry.getAttribute('position').array
  expect(points.length).toBeGreaterThan(1000)
  expect(points.every(Number.isFinite)).toBeTrue()
  mesh.geometry.dispose()
})

test('un rebroussement change de cabine sans plier les voitures en deux', () => {
  const turn = move(schaerbeek, 37, 240)
  const path = track([schaerbeek, turn, schaerbeek])
  const s = path.lengths[1]
  expect(legAt(path, s)).toBe(legAt(path, s - 1))
  expect(legAt(path, s, true)).toBe(legAt(path, s + 1))
  expect(legAt(path, s).to).toBeCloseTo(s, 4)
  for (const d of [-48, -2, 0, 0.5, 26]) {
    const offset = s + d
    const heading = legAt(path, offset).heading(offset)
    expect(Math.abs(turnAngle(d <= 0 ? 37 : 217, heading))).toBeLessThan(0.1)
    for (const car of solveConsist('desiro', { path, heading, offset, coord: path.at(offset) }, 2).cars)
      expect(Math.abs(turnAngle(car.heading, heading))).toBeLessThan(0.1)
  }
  const corner = track([schaerbeek, turn, move(turn, 155, 220)])
  expect(legAt(corner, 1)).toBe(legAt(corner, corner.total - 1))
})

test('un toit de quai ne devient pas une façade pleine dans la cabine', () => {
  const covers = stationCanopies(schaerbeek, 49)
  const { center, direction } = platformsAt(schaerbeek, 49)[0]
  const rectangle = (w: number) =>
    [
      [-w, 22],
      [w, 22],
      [w, -22],
      [-w, -22],
    ].flatMap(([x, y]) => [...location(move(move(center, direction, y), direction + 90, x))])
  expect(covers.some((test) => test(rectangle(2)))).toBeTrue()
  expect(covers.some((test) => test(rectangle(23)))).toBeFalse()
})
