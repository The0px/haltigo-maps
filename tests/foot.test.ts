import { describe, expect, test } from 'bun:test'
import { FootGraph, localWalk, walkSeconds, type StreetData } from '../server/foot'
import { walk } from '../server/places'
import { distance, move, track } from '../shared/geo'
import { footPoint } from '../client/city/access'
import { coordinates } from '../shared/space'
import { connections } from '../shared/journey'
import type { Coord, Walk, WalkSummary, WalkingPace } from '../shared/types'
import { morning, tt, network, station } from './network'

const place: Coord = [4.4446, 50.4116],
  square: Coord = [4.32023, 50.403012]
function graph(ways: StreetData['ways']) {
  return new FootGraph({
    bounds: [4, 50, 5, 51],
    nodes: [
      [4400000, 50400000],
      [4402000, 50400000],
      [4402000, 50401000],
      [4400000, 50401000],
      [4401000, 50399500],
      [4401000, 50400500],
    ],
    ways,
  })
}
function detailed(result: Walk | (WalkSummary | null)[] | undefined) {
  if (!result || Array.isArray(result)) throw Error('Chemin piéton local attendu')
  return result
}
function table(result: Walk | (WalkSummary | null)[] | undefined) {
  if (!Array.isArray(result)) throw Error('Durées attendues')
  return result
}

describe('Calcul local sur les chemins piétons', () => {
  test('une même allure est appliquée à la recherche et aux instructions dans chaque sens', async () => {
    const stop = station('Waterloo').coord
    const durations = []
    for (const pace of ['relaxed', 'normal', 'brisk'] as const) {
      const path = detailed(await walk({ origin: place, points: [stop], mode: 'route', pace }))
      const from = table(await walk({ origin: place, points: [stop], mode: 'from', pace }))[0]
      const to = table(await walk({ origin: stop, points: [place], mode: 'to', pace }))[0]
      expect(path.source).toBe('local')
      expect(from?.duration).toBe(path.duration)
      expect(to?.duration).toBe(path.duration)
      expect(path.distance).toBeCloseTo(to!.distance, 3)
      durations.push(path.duration)
    }
    expect(durations[0]).toBeGreaterThan(durations[1])
    expect(durations[1]).toBeGreaterThan(durations[2])
    const original = detailed(await walk({ origin: place, points: [stop], mode: 'route' }))
    expect(original.duration).toBe(durations[1])
  })
  test('le temps est ajusté avant l’arrondi et une allure non reconnue est refusée', async () => {
    expect(walkSeconds(240, 'relaxed')).toBe(300)
    expect(walkSeconds(350, 'brisk')).toBe(300)
    expect(walkSeconds(241, 'brisk')).toBe(240)
    await expect(
      walk({ origin: place, points: [square], mode: 'route', pace: 'invalid' as WalkingPace }),
    ).rejects.toThrow('Allure')
  })
  test('reproduction avec deux adresses et la ligne M2 imposée sans appel réseau', async () => {
    async function access(origin: Coord, mode: 'from' | 'to') {
      const list = tt.closest(origin, 'M2', mode === 'from').slice(0, 7)
      const result = table(await localWalk({ origin, mode, points: list.map((s) => s.coord) }))
      return result.flatMap((leg, i) => (leg ? [{ station: list[i], ...leg }] : []))
    }
    const start = await access(place, 'from'),
      end = await access(square, 'to')
    const [trip] = connections(tt, morning, { start, end, margin: 60, line: 'M2' })
    expect(trip.rides.map((r) => r.run.line)).toEqual(['M2'])
    expect(trip.end.station.name).toBe('Fontaine')
    expect(trip.leave + trip.start.duration + 60).toBe(trip.board)
    expect(trip.arrival).toBe(trip.rides[0].to.arrival + trip.end.duration)
    for (const [a, b, leg] of [
      [place, trip.start.station.coord, trip.start],
      [trip.end.station.coord, square, trip.end],
    ] as const) {
      const result = detailed(await walk({ origin: a, points: [b], mode: 'route' }))
      expect(result.source).toBe('local')
      expect(result.duration).toBe(leg.duration)
      expect(result.distance).toBeCloseTo(leg.distance, 3)
      expect(result.distance).toBeGreaterThan(distance(a, b))
      expect(result.path.length).toBeGreaterThan(5)
      expect(track(result.path).total).toBeCloseTo(result.distance, 1)
      expect(result.steps.reduce((sum, s) => sum + s.distance, 0)).toBeCloseTo(result.distance, 1)
      expect(result.steps[0].type).toBe('depart')
      expect(result.steps.at(-1)?.type).toBe('arrive')
      expect(distance(result.path[0], a)).toBeLessThan(50)
      expect(distance(result.path.at(-1)!, b)).toBeLessThan(50)
    }
  })
  test('les 48 stations sont reliées au graphe piéton du Mac', async () => {
    const center = station('Waterloo')
    const stations = Object.values(network.stations).filter((s) => s.id !== center.id)
    const matrix = table(
      await localWalk({ origin: center.coord, points: stations.map((s) => s.coord), mode: 'from' }),
    )
    expect(matrix).toHaveLength(stations.length)
    expect(matrix.every((v) => v && v.duration > 0 && v.distance > 0)).toBe(true)
  })
  test('les sens piétons et les points situés en plein milieu du même tronçon sont respectés', () => {
    const g = graph([
      ['Rue A', 'foot', 1, [0, 1]],
      ['Rue B', 'road', 0, [1, 2, 3, 0]],
    ])
    const a: Coord = [4.4005, 50.4],
      b: Coord = [4.4015, 50.4]
    const direct = detailed(g.search({ origin: a, points: [b], mode: 'route' }))
    const detour = detailed(g.search({ origin: b, points: [a], mode: 'route' }))
    expect(direct.distance).toBeCloseTo(distance(a, b), 2)
    expect(detour.distance).toBeGreaterThan(direct.distance * 5)
    expect(detour.steps.some((s) => s.name === 'Rue B')).toBe(true)
    for (const [origin, endpoint, leg] of [
      [a, b, direct],
      [b, a, detour],
    ] as const) {
      const forward = table(g.search({ origin, points: [endpoint], mode: 'from' }))
      const backward = table(g.search({ origin: endpoint, points: [origin], mode: 'to' }))
      expect(forward[0]?.duration).toBe(leg.duration)
      expect(backward[0]?.duration).toBe(leg.duration)
      expect(backward[0]?.distance).toBeCloseTo(leg.distance, 3)
    }
  })
  test('deux voies superposées sans intersection ne créent pas un raccourci', () => {
    const g = graph([
      ['Pont', 'foot', 0, [0, 1]],
      ['Passage', 'foot', 0, [4, 5]],
    ])
    const origin: Coord = [4.4, 50.4],
      b: Coord = [4.401, 50.4005]
    expect(g.search({ origin, points: [b], mode: 'route' })).toBeUndefined()
    expect(g.search({ origin, points: [b], mode: 'from' })).toEqual([null])
  })
  test('le côté cartographié est relatif au sens de la rue et non à celui de la marche', () => {
    const g = graph([['Rue A', 'road', 0, [0, 1], [0, 38]]])
    const a = move([4.4003, 50.4], 180, 4)
    const b = move([4.4016, 50.4], 180, 4)
    for (const [origin, goal] of [
      [a, b],
      [b, a],
    ]) {
      const path = detailed(g.search({ origin, points: [goal], mode: 'route' }))
      expect(path.startGap).toBeCloseTo(0.2, 2)
      expect(path.endGap).toBeCloseTo(0.2, 2)
      expect(path.path.every((point) => point[1] < 50.4)).toBe(true)
      expect(path.steps.map((s) => s.type)).toEqual(['depart', 'arrive'])
      expect(path.distance).toBeCloseTo(track(path.path).total, 4)
      expect(path.streets?.roads).toHaveLength(4)
      expect(path.streets?.paths).toHaveLength(4)
    }
  })

  test('garde le même trottoir sur deux voies de sens opposés avec un départ au nord ou au sud', () => {
    const g = new FootGraph({
      bounds: [4, 50, 5, 51],
      nodes: [
        [4400000, 50400000],
        [4401000, 50400000],
        [4402000, 50400000],
      ],
      ways: [
        ['Rue A', 'road', 0, [0, 1]],
        ['Rue A', 'road', 0, [2, 1]],
      ],
      pavements: [
        [0, 0, 40, 50],
        [1, 0, 50, 40],
      ],
    })
    for (const [angle, d] of [
      [0, 4],
      [180, 5],
    ]) {
      const origin = move([4.4002, 50.4], angle, d),
        goal = move([4.4018, 50.4], angle, d)
      const walk = detailed(g.search({ origin, points: [goal], mode: 'route' }))
      expect(walk.path).toHaveLength(3)
      for (const point of walk.path) expect(point[1]).toBeCloseTo(origin[1], 6)
      expect(walk.distance).toBeCloseTo(distance(origin, goal), 3)
      const backward = table(g.search({ origin: goal, points: [origin], mode: 'to' }))
      expect(backward[0]?.distance).toBeCloseTo(walk.distance, 4)
      expect(backward[0]?.duration).toBe(walk.duration)
    }
  })
  test('un passage piéton conserve ses nœuds et un côté exclu reste exclu', () => {
    const g = new FootGraph({
      bounds: [4, 50, 5, 51],
      nodes: [
        [4400000, 50400000],
        [4401000, 50400000],
        [4401000, 50400100],
        [4402000, 50400100],
      ],
      ways: [
        ['Rue A', 'road', 0, [0, 1]],
        ['', 'crossing', 0, [1, 2]],
        ['Rue B', 'road', 0, [2, 3], [-1, -1]],
      ],
      pavements: [
        [0, 0, 44, 0],
        [2, 0, 40, 40],
      ],
    })
    const walk = detailed(g.search({ origin: [4.4, 50.4], points: [[4.402, 50.4001]], mode: 'route' }))
    expect(walk.path[0][1]).toBeGreaterThan(50.4)
    expect(walk.path.slice(-3)).toEqual([
      [4.401, 50.4],
      [4.401, 50.4001],
      [4.402, 50.4001],
    ])
    expect(walk.steps.map((s) => s.name)).toEqual(['Rue A', '', 'Rue B', ''])
    expect(walk.steps[1].coord).toEqual([4.401, 50.4])
  })
  test('une voie piétonne séparée est préférée à la rue parallèle sans modifier la vitesse', () => {
    const g = new FootGraph({
      bounds: [4, 50, 5, 51],
      nodes: [
        [4400000, 50400000],
        [4402000, 50400000],
        [4400000, 50400045],
        [4402000, 50400045],
      ],
      ways: [
        ['Rue', 'road', 0, [0, 1]],
        ['', 'crossing', 0, [0, 2]],
        ['Promenade', 'sidewalk', 0, [2, 3]],
        ['', 'crossing', 0, [3, 1]],
      ],
    })
    const walk = detailed(g.search({ origin: [4.4, 50.4], points: [[4.402, 50.4]], mode: 'route' }))
    expect(walk.steps.some((s) => s.name === 'Promenade')).toBe(true)
    expect(walk.duration).toBe(walkSeconds(walk.distance / 1.32))
  })
  test('Palais → Waterloo suit le trottoir de l’avenue avec la distance utilisée pour le calcul inverse', async () => {
    const a = station('Palais'),
      b = station('Waterloo')
    const origin = footPoint(a, b.coord),
      goal = footPoint(b, a.coord)
    const walk = detailed(await localWalk({ mode: 'route', origin, points: [goal] }))
    const path = track(walk.path)
    const mid = coordinates({ x: 260, z: -406 })
    expect(path.project(mid).distance).toBeGreaterThan(4)
    expect(path.project(mid).distance).toBeLessThan(9)
    const matrix = table(await localWalk({ mode: 'to', origin: goal, points: [origin] }))
    expect(matrix[0]?.distance).toBeCloseTo(path.total, 2)
    expect(matrix[0]?.duration).toBe(walk.duration)
    expect(walk.steps.reduce((d, s) => d + s.distance, 0)).toBeCloseTo(path.total, 3)
  })
  test('aucun chemin inventé hors de la zone de couverture', async () => {
    expect(await localWalk({ origin: [4.35, 50.85], points: [place], mode: 'route' })).toBeUndefined()
    await expect(walk({ origin: place, points: [place, square], mode: 'route' })).rejects.toThrow(
      'invalides',
    )
  })
})
