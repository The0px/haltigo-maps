import { describe, expect, test } from 'bun:test'
import { PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { addressQuery } from '../shared/address'
import { destinations, geocodeText } from '../shared/destinations'
import { bearing, distance, inBelgium, turnAngle } from '../shared/geo'
import { icarPlace, photonPlace } from '../server/places'
import { localWalk } from '../server/foot'
import { streetCourse, walkView } from '../client/walk/course'
import { positionWalker, walkFov } from '../client/walk/world'
import { stationOptions } from '../client/components/Planner'
import { shoppingCentre } from '../client/city/access'
import { Batch } from '../client/city/batch'
import { riveGauche } from '../client/city/riveGauche'
import { morning, network, station } from './network'
import type { Coord, Place } from '../shared/types'
import rows from '../shared/destinations.json'

const [shopping] = destinations('Rive Gauche')
const plaza: Coord = [4.442769, 50.407601]
const geometry = { coordinates: plaza }

describe('Suggestions belges de départ et de destination', () => {
  test('rues et lieux publics du bassin du tram, sans numéro résidentiel ni données de contact', () => {
    expect(rows.length).toBeGreaterThan(10000)
    expect(rows.every(([, , , , lng, lat]) => inBelgium([lng, lat]))).toBe(true)
    expect(
      rows.some((r) =>
        r.some((part) => typeof part === 'string' && /https?:|@|\+32|<[^>]*>|\b\d{7,}\b/.test(part)),
      ),
    ).toBe(false)
    expect(
      rows.some(
        ([name, , , kind]) => kind === 'street' && typeof name === 'string' && /^\d+ Rue /i.test(name),
      ),
    ).toBe(false)
  })
  test('deux lettres, nom collé, orthographe approximative et adresse du centre', () => {
    for (const q of [
      'ri',
      'RIVE g',
      'RiveGauche',
      'rive gache',
      'Rive Gauhce',
      'shopping rive',
      'Pl. Verte 20',
      '20 place Verte 6000 Charleroi',
    ]) {
      expect(destinations(q)[0]).toEqual(shopping)
    }
    const stations = Object.values(network.stations)
    expect(stationOptions(stations, 'ri', [])).toHaveLength(0)
    expect(stationOptions(stations, 'ti', [])[0].name).toBe('Tirou')
    expect(stationOptions(stations, 'M2', []).length).toBeGreaterThan(0)
    expect(shopping).toMatchObject({ name: 'Rive Gauche', source: 'osm', kind: 'mall' })
    expect(shopping.detail).toContain('Place Verte 20')
    expect(destinations('Place Verte')[0].name).toBe('Place Verte')
    for (const q of [' ', ' ?', 'R']) expect(destinations(q)).toEqual([])
  })
  test('les autres sites sont aussi recherchables par nom, enseigne et abréviation', () => {
    for (const [text, name] of [
      ['BPS 22', 'BPS22'],
      ['ville2', 'Ville 2'],
      ['quai 10', 'Quai 10'],
      ['les viviers', 'Les Viviers'],
      ['hopital marie curie', 'Marie Curie'],
      ['av. de wat', 'Avenue de Waterloo'],
      ['Ch. de Brux', 'Chaussée de Bruxelles'],
      ['rue de la montane', 'Rue de la Montagne'],
    ]) {
      expect(destinations(text)[0].name).toContain(name)
    }
    expect(destinations('Rue de la Montagne 6200')[0].detail).toContain('Châtelet')
    expect(destinations('Rue de la Montagne 6000')[0].detail).toContain('Charleroi')
    expect(destinations('quai 1').some((p) => p.name === 'Quai 10')).toBe(false)
  })
  test('les dates dans les noms de rue ne deviennent ni numéros de maison ni codes postaux', () => {
    const name = 'Rue du 28 Juin 1919'
    const q = addressQuery(name)
    expect(q.number).toBeUndefined()
    expect(q.postcode).toBeUndefined()
    expect(destinations(name)[0].name).toBe(name)
    expect(geocodeText(q, destinations(name))).toBe(q.expanded)
    const full = addressQuery(name + ' 8 6180')
    expect(full.number).toBe('8')
    expect(full.postcode).toBe('6180')
    expect(destinations(full.text)[0]).toMatchObject({ name, approximate: true })
    const avenue = addressQuery('Rue du 11 Novembre 6200')
    expect(avenue.number).toBeUndefined()
    expect(avenue.postcode).toBe('6200')
  })
  test('un parking et une rue homonyme ne délogent pas le boulevard', () => {
    const p: Place = {
      name: 'Parking Charleroi Parc Tirou',
      detail: '6000 Charleroi',
      source: 'photon',
      kind: 'building',
      coord: plaza,
    }
    expect(destinations('bd tirou charl', [p])[0].name).toBe('Boulevard Joseph Tirou')
    const text = '26 Bd Tirou'
    const matches = destinations(text)
    expect(matches[0].approximate).toBe(true)
    expect(geocodeText(addressQuery(text), matches)).toBe('Boulevard Joseph Tirou 26, 6000 Charleroi')
    const exact = icarPlace({
      street: { name: 'Boulevard Joseph Tirou' },
      zone: { ident: '6000', name: 'Charleroi' },
      house: { name: '26', geometry: { coordinates: [4.439687, 50.408433] } },
    })
    expect(destinations(text, [p, ...exact])[0]).toEqual(exact[0])
    expect(destinations('Bd Tirou 2', exact).some((p) => p.name === exact[0].name)).toBe(false)
    expect(addressQuery('Bd Tirou 26B, 6000').number).toBe('26b')
  })
  test('un numéro fourni sans position reste explicitement approximatif', () => {
    const candidates = icarPlace({
      street: { name: 'Place Verte', geometry },
      house: { name: '20' },
      zone: { ident: '6000', name: 'Charleroi' },
    })
    expect(candidates[0]).toMatchObject({ name: 'Place Verte 20', approximate: true, coord: plaza })
    expect(candidates[0].detail).toContain('Numéro non localisé')
    expect(destinations('place verte 20', candidates)[0]).toEqual(shopping)
    expect(icarPlace({ street: { name: 'Place Verte' }, house: { name: '20' } })).toEqual([])
  })
  test('un seul centre pour plusieurs contours, priorité à la place piétonne', () => {
    const fromPhoton = photonPlace({
      geometry: { coordinates: [4.439924, 50.406607] },
      properties: {
        name: 'Rive Gauche',
        countrycode: 'BE',
        osm_key: 'shop',
        osm_value: 'mall',
        city: 'Charleroi',
      },
    })
    const options = destinations('Rive Gauche', fromPhoton)
    expect(options).toEqual([shopping])
    expect(
      photonPlace({
        geometry,
        properties: {
          name: 'Charleroi Rive Gauche',
          countrycode: 'BE',
          osm_key: 'highway',
          osm_value: 'bus_stop',
        },
      }),
    ).toEqual([])
  })
  test('recherche nationale par numéro, y compris au-delà du réseau piéton local', () => {
    const buildings = photonPlace({
      geometry: { coordinates: [4.351, 50.846] },
      properties: {
        street: 'Rue de la Loi',
        housenumber: '16',
        countrycode: 'BE',
        city: 'Bruxelles',
        postcode: '1000',
        type: 'house',
      },
    })
    expect(destinations('Rue de la Loi 16 Bruxelles', buildings)[0]).toMatchObject({
      name: 'Rue de la Loi 16',
      detail: '1000 Bruxelles',
      kind: 'address',
    })
    expect(destinations('Rue de la Loi 16 6000', buildings)).not.toContainEqual(buildings[0])
    expect(photonPlace({ geometry, properties: { name: 'Place Verte', countrycode: 'FR' } })).toEqual([])
  })
})

test('Tirou → Rive Gauche rejoint le parvis, le regard se tourne vers les portes et la boussole garde la priorité', async () => {
  const target = shopping.coord
  const route = await localWalk({ mode: 'route', origin: station('Tirou').coord, points: [target] })
  if (!route || Array.isArray(route)) throw Error('Trajet piéton manquant')
  expect(route.distance).toBeGreaterThan(350)
  expect(route.distance).toBeLessThan(400)
  expect(route.endGap).toBeLessThan(1)
  const course = streetCourse(route, {
    walk: route,
    leg: 'direct',
    live: false,
    start: morning,
    target,
    to: shopping.name,
  })
  const end = walkView(course, course.path.total)
  expect(course.door).toBeDefined()
  expect(Math.abs(turnAngle(end.angle, bearing(end.point, course.door!)))).toBeLessThan(0.1)
  expect(distance(end.point, course.door!)).toBeGreaterThan(4)
  const g = new Batch()
  g.atHeight(-0.296, () => riveGauche(g, shoppingCentre))
  const mesh = g.finish()
  const camera = new PerspectiveCamera(65, 1, 0.28, 400)
  const ray = new Raycaster()
  const ahead = new Vector3()
  for (let i = 0; i < course.path.total; i += 0.75) {
    positionWalker(camera, course, i, 0, 0)
    // Keep every point of the path on the pedestrian side of the glass.
    const overhead = new Vector3(0, 1, 0)
    ray.set(camera.position, overhead)
    const close = ray.intersectObject(mesh).some((hit) => hit.distance < 1.6)
    expect(close).toBe(false)
  }
  positionWalker(camera, course, course.path.total, 0, 0)
  ray.set(camera.position, camera.getWorldDirection(ahead))
  const doors = ray.intersectObject(mesh)
  expect(doors[0].distance).toBeGreaterThan(4)
  expect(doors[0].distance).toBeLessThan(6)
  // Project the lower inscription, above head height, just in front of
  // the doors. Keep it clear of the header and the edges of a phone.
  for (const [width, height] of [
    [352, 782],
    [782, 352],
    [568, 320],
  ]) {
    camera.aspect = width / height
    camera.fov = walkFov(camera.aspect)
    camera.updateProjectionMatrix()
    positionWalker(camera, course, course.path.total, 0, 0)
    const letters = []
    const positions = mesh.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const point = new Vector3().fromBufferAttribute(positions, i)
      if (point.y < 2.54 || point.y > 2.96 || point.distanceTo(camera.position) > 5.2) continue
      letters.push(point.project(camera))
    }
    expect(letters.length).toBeGreaterThan(100)
    expect(Math.max(...letters.map((p) => Math.abs(p.x)))).toBeLessThan(0.9)
    expect(Math.min(...letters.map((p) => (height * (1 - p.y)) / 2))).toBeGreaterThan(87)
  }
  positionWalker(camera, course, course.path.total, 0, 0, 90)
  expect(camera.getWorldDirection(ahead).x).toBeGreaterThan(0.98)
  mesh.geometry.dispose()
})
