import { expect, test } from 'bun:test'
import { distance, track } from '../shared/geo'
import { boardingAxis } from '../shared/platforms'
import type { Coord } from '../shared/types'
import { trainGeometry } from '../server/transit/railway'
import { railPosition, alignBusLanes, stationWays } from '../server/transit/stationWays'

const charleroi: Coord = [4.43857, 50.40471],
  marchienne: Coord = [4.401, 50.4115]
const platforms: [string, Coord, Coord][] = [
  ['1', [4.4390855, 50.4045991], [4.439173, 50.404547]],
  ['9', [4.4387531, 50.4040202], [4.439041, 50.404047]],
  ['10', [4.4387531, 50.4040202], [4.439026, 50.403964]],
]
test('Charleroi-Central reste sur la voie annoncée dans les deux sens, y compris les quais partagés', () => {
  for (const [label, coord, point] of platforms) {
    const platform = { id: 'gs:nmbssncb:8872009_' + label, label, coord, station: 1 }
    const other = { id: 'marchienne', coord: marchienne, station: 0 }
    expect(railPosition(platform)?.point).toEqual(point)
    for (const reverse of [false, true]) {
      const stations = reverse ? [charleroi, marchienne] : [marchienne, charleroi]
      const stops = reverse ? [platform, other] : [other, platform]
      const { path, offsets } = trainGeometry(
        stations,
        stops.map((s) => s.coord),
        stops,
      )
      expect(distance(path[offsets[reverse ? 0 : 1]], point)).toBeLessThan(0.5)
    }
    expect(railPosition({ ...platform, coord: marchienne })).toBeUndefined()
    expect(railPosition({ ...platform, id: 'gs:nmbssncb:8872009_7' })).toBeUndefined()
    const a = boardingAxis(coord, 100),
      b = boardingAxis(coord, 280)
    expect(distance(a!.coord, b!.coord)).toBeLessThan(0.2)
  }
})
test('une voie nord-sud reste du même côté sans point de quai numéroté', () => {
  const centre: Coord = [4.490092, 51.030866]
  for (const heading of [0, 180, 360]) {
    const a = boardingAxis(centre, heading)
    const b = boardingAxis(centre, heading + 180)
    expect(a).toBeDefined()
    expect(distance(a!.coord, b!.coord)).toBeLessThan(0.1)
  }
})

test('la voie 6 de Bruxelles-Central suit la courbe depuis les deux côtés du quai', () => {
  const north: Coord = [4.361674, 50.860463],
    south: Coord = [4.335872, 50.835591]
  const station: Coord = [4.35678, 50.845424]
  const central = {
    id: 'gs:nmbssncb:8813003_6',
    coord: [4.357015, 50.845316] as Coord,
    label: '6',
    station: 1,
  }
  const survey = railPosition(central)!
  for (const [a, b] of [
    [north, south],
    [south, north],
  ]) {
    const { path, offsets } = trainGeometry(
      [a, station, b],
      [a, central.coord, b],
      [{ id: 'north', coord: a, station: 0 }, central, { id: 'south', coord: b, station: 2 }],
    )
    const approach = track(path)
    expect(distance(path[offsets[1]], survey.point)).toBeLessThan(0.5)
    for (let d = -55; d <= 55; d += 5) {
      const onTrack = approach.at(approach.lengths[offsets[1]] + d)
      expect(survey.line.project(onTrack).distance).toBeLessThan(0.5)
    }
  }
})

test('un centre de gare éloigné ne place pas le train sur la frontière à Hergenrath', () => {
  const frontier: Coord = [6.041269, 50.71896],
    center: Coord = [6.04272, 50.711956],
    west: Coord = [5.975881, 50.659537]
  const second = {
    id: 'gs:nmbssncb:8844644_2',
    coord: [6.043479, 50.708853] as Coord,
    label: '2',
    station: 1,
  }
  const surveyed = railPosition(second)!
  expect(distance(center, surveyed.point)).toBeGreaterThan(300)
  for (const [a, b] of [
    [frontier, west],
    [west, frontier],
  ]) {
    const { path, offsets } = trainGeometry(
      [a, center, b],
      [a, second.coord, b],
      [{ id: 'border', coord: a, station: 0 }, second, { id: 'west', coord: b, station: 2 }],
    )
    expect(distance(path[offsets[1]], surveyed.point)).toBeLessThan(0.5)
    expect(offsets[0]).toBe(0)
    expect(offsets[1]).toBeGreaterThan(0)
    expect(offsets[1]).toBeLessThan(offsets[2])
    expect(offsets[2]).toBe(path.length - 1)
  }
})

test('les bus 18 et 19 rejoignent leur site propre côté Sambre sans accrocher les rues transversales', () => {
  const shape: Coord[] = [
    [4.437157, 50.405797],
    [4.43751, 50.405786],
    [4.437587, 50.405783],
    [4.437934, 50.405772],
    [4.438094, 50.405748],
    [4.438427, 50.405674],
  ]
  const before = shape.slice()
  const roads = stationWays(charleroi, 1200, { mode: 'bus' })
  expect(roads.every((w) => w.kind === 'lane')).toBeTrue()
  const lanes = roads.map((s) => track(s.path))
  const delta = (c: Coord) => Math.min(...lanes.map((l) => l.project(c).distance))
  expect(delta(shape[0])).toBeGreaterThan(7)
  alignBusLanes(shape)
  for (const [i, c] of shape.entries()) {
    expect(delta(c)).toBeLessThan(0.4)
    expect(distance(c, before[i])).toBeLessThan(11)
  }
  const crossing: Coord[] = [
    [4.43912, 50.40528],
    [4.43912, 50.40554],
    [4.43912, 50.40586],
  ]
  const original = crossing.slice()
  alignBusLanes(crossing)
  expect(crossing).toEqual(original)
  expect(stationWays(charleroi, 6300, {})).toHaveLength(0)
  expect(stationWays(charleroi, 1200, { mode: 'metro' })).toHaveLength(0)
})
