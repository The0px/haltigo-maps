import { expect, test } from 'bun:test'
import { buildRails, underground } from '../client/map/railNetwork'
import { alignLocalMetro, metroPin } from '../server/metroPlatforms'
import { distance } from '../shared/geo'
import { Timetable } from '../shared/metro'
import { morning, network } from './network'

test('Charleroi · seuls les six quais vérifiés sont repositionnés, sans toucher aux horaires', () => {
  const local = structuredClone(network)
  const ids = ['CMsurs', 'CMrsta', 'CMtsan']
  const prior = structuredClone(local.platforms)
  expect(alignLocalMetro(local)).toBe(true)
  expect(alignLocalMetro(local)).toBe(false)
  const changed = Object.keys(prior).filter(
    (id) => distance(local.platforms[id].coord, prior[id].coord) > 0,
  )
  expect(changed.sort()).toEqual(
    ids.flatMap((id) => [1, 2].map((direction) => 'gs:tec:' + id + direction)).sort(),
  )
  for (const name of ids) {
    const first = local.platforms['gs:tec:' + name + '1']
    const second = local.platforms['gs:tec:' + name + '2']
    const station = local.stations[first.station]
    expect(second.station).toBe(first.station)
    const gap = distance(first.coord, second.coord)
    expect(gap).toBeGreaterThan(name === 'CMtsan' ? 65 : 15)
    expect(gap).toBeLessThan(name === 'CMtsan' ? 80 : 30)
    for (const platform of [first, second]) {
      expect(distance(platform.coord, station.coord)).toBeLessThan(name === 'CMtsan' ? 40 : 16)
      expect(metroPin(platform, station)).toBe(platform)
    }
  }
  expect(local.patterns).toEqual(network.patterns)
  expect(local.trips).toEqual(network.trips)
  const rails = buildRails(new Timetable(local, undefined, morning))
  expect(rails.sections.every((section) => section.surveyed)).toBe(true)
  expect(
    rails.tracks.every((track) => track.offsets.every((m, i) => !i || m > track.offsets[i - 1])),
  ).toBe(true)
  const route = rails.tracks.find(
    ({ line, names }) =>
      line === 'M2' && names?.some((name, i) => name === 'Waterloo' && names[i + 1] === 'Palais'),
  )
  if (!route?.names) throw new Error('Desserte du M2 entre Waterloo et Palais introuvable')
  const i = route.names.indexOf('Waterloo')
  expect(underground(route, (route.offsets[i] + route.offsets[i + 1]) / 2)).toBe(true)
})

test('Un quai renommé ou un arrêt voisin différent empêche le recalage des deux sens', () => {
  const copy = structuredClone(network)
  const id = 'gs:tec:CMsurs1'
  const pattern = copy.patterns.find((p) => p.stops.includes(id))!
  const index = pattern.stops.indexOf(id)
  pattern.stops[index - 1] = 'gs:tec:CMpa1'
  alignLocalMetro(copy)
  for (const key of [id, 'gs:tec:CMsurs2']) {
    const platform = copy.platforms[key]
    const station = copy.stations[platform.station]
    expect(platform).toEqual(network.platforms[key])
    expect(metroPin(platform, station)).toBe(station)
    expect(station.coord).toEqual(network.stations[platform.station].coord)
  }
})
