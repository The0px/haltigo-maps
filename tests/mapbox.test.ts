import { describe, expect, test } from 'bun:test'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { MapboxService, mapboxKeys, mapboxPlace } from '../server/mapbox'
import { walk, walkSeconds } from '../server/places'
import { destinations } from '../shared/destinations'
import { distance } from '../shared/geo'
import { connections } from '../shared/journey'
import type { MapUse } from '../shared/mapBudget'
import type { Walk } from '../shared/types'
import { atWalkingPace } from '../client/routing'
import { eyeFrame } from '../client/walk/mapboxWalk'
import { streetCourse } from '../client/walk/course'
import { forward } from '../client/cab/look'
import { recoverGround, savedPlan } from '../client/map/savedPlan'
import { standardRequest } from '../client/map/standard'
import { access, at, morning, station, tt } from './network'
import { scenery } from './scenery'

const sample = (kind: string) => ['pk', kind, 'fixture'].join('.')
const keys = { web: sample('web'), api: sample('server') }
const app = 'https://mytec.example.org'
const start = station('Tirou').coord
const shop = destinations('Rive Gauche')[0]
const end = shop.coord
const query = { origin: start, points: [end], mode: 'route' as const }
const path = {
  distance: 420,
  duration: 320,
  geometry: { coordinates: [start, end] },
  legs: [
    {
      steps: [
        { name: 'Tirou', distance: 420, mode: 'walking', maneuver: { type: 'depart', location: start } },
        {
          name: 'Place Verte',
          distance: 0,
          mode: 'walking',
          maneuver: { type: 'arrive', location: end },
        },
      ],
    },
  ],
}
function testProvider(result: () => Response, allowed = true) {
  const used: MapUse[] = [],
    requests: URL[] = []
  const service = new MapboxService(
    keys,
    {
      take(kind) {
        used.push(kind)
        return allowed
      },
    },
    async (url, init) => {
      requests.push(url)
      if (init.cache !== 'no-store' || init.redirect !== 'error' || !init.signal)
        throw Error('Configuration invalide')
      return result()
    },
  )
  return { service, used, requests }
}

describe('Mapbox Standard et trajets du TEC', () => {
  test('le document et les tuiles envoient uniquement l’origine HTTPS pour le jeton limité', async () => {
    const page = await Bun.file(new URL('../client/index.html', import.meta.url)).text()
    const policies: string[] = []
    new HTMLRewriter()
      .on('head meta[name=referrer]', {
        element(tag) {
          policies.push(tag.getAttribute('content') ?? '')
        },
      })
      .transform(page)
    expect(policies).toEqual(['strict-origin'])
    for (const path of [
      'styles/v1/mapbox/standard',
      'v4/streets.json?secure',
      'v4/streets/1/1/1.vector.pbf',
    ]) {
      const url = 'https://api.mapbox.com/' + path
      expect(standardRequest(url)).toEqual({ url, referrerPolicy: 'strict-origin' })
    }
    for (const url of ['/api/live', 'https://api.mapbox.com.example.org/', 'http://api.mapbox.com/']) {
      expect(standardRequest(url)).toEqual({ url })
    }
  })

  test('configuration publique séparée du jeton de développement et de celui du serveur', () => {
    const env = {
      MAPBOX_PREVIEW: sample('preview'),
      MAPBOX_MAP_TOKEN: keys.web,
      MAPBOX_API_TOKEN: keys.api,
      MAPBOX_MAP_ORIGIN: app,
    }
    expect(mapboxKeys({ MAPBOX_PREVIEW: env.MAPBOX_PREVIEW }, app)).toBeUndefined()
    expect(mapboxKeys(env, app)).toEqual(keys)
    expect(mapboxKeys(env)?.web).toBe(env.MAPBOX_PREVIEW)
    expect(mapboxKeys({ ...env, MAPBOX_MAP_TOKEN: keys.api }, app)).toBeUndefined()
    expect(mapboxKeys(env, app + '.invalid')).toBeUndefined()
    expect(mapboxKeys({ ...env, MAPBOX_MAP_TOKEN: 'invalid' }, app)).toBeUndefined()
    const { service, used } = testProvider(() => Response.json({}))
    expect(service.open()).toEqual({ token: keys.web })
    expect(used).toEqual(['map'])
  })
  test('recherche partielle limitée à la Belgique et entrée piétonne prioritaire', async () => {
    const feature = {
      geometry: { type: 'Point', coordinates: start },
      properties: {
        name: shop.name,
        feature_type: 'poi',
        place_formatted: '6000 Charleroi, Belgique',
        poi_category_ids: ['shopping_mall'],
        context: { country: { country_code: 'BE' } },
      },
    }
    const { service, requests, used } = testProvider(() => Response.json({ features: [feature] }))
    const result = await service.find(shop.name)
    expect(result[0]).toMatchObject({ name: shop.name, kind: 'mall', source: 'mapbox' })
    expect(destinations(shop.name, result)[0].coord).toEqual(end)
    expect(used).toEqual(['search'])
    expect(requests[0].pathname).toBe('/search/searchbox/v1/forward')
    for (const [name, value] of Object.entries({
      country: 'BE',
      language: 'fr',
      auto_complete: 'true',
      access_token: keys.api,
    }))
      expect(requests[0].searchParams.get(name)).toBe(value)
    expect(
      mapboxPlace({
        ...feature,
        properties: { ...feature.properties, context: { country: { country_code: 'FR' } } },
      }),
    ).toEqual([])
    expect(
      mapboxPlace({ ...feature, properties: { ...feature.properties, poi_category_ids: ['bus_stop'] } }),
    ).toEqual([])
    expect(
      mapboxPlace({
        ...feature,
        properties: {
          ...feature.properties,
          feature_type: 'address',
          context: {
            country: { country_code: 'be' },
            address: { street_name: 'Place Verte', address_number: '20' },
          },
        },
      })[0].name,
    ).toBe('Place Verte 20')
  })
  test('les matrices restent locales, seul le chemin choisi lance Directions à pied', async () => {
    const { service, requests, used } = testProvider(() => Response.json({ routes: [path] }))
    const matrix = await walk({ ...query, mode: 'from' }, service)
    expect(Array.isArray(matrix)).toBe(true)
    expect(used).toHaveLength(0)
    const result = await walk({ ...query, pace: 'relaxed' }, service)
    expect(result).toMatchObject({ source: 'mapbox', duration: walkSeconds(path.duration, 'relaxed') })
    expect(used).toEqual(['directions'])
    expect(requests[0].pathname.startsWith('/directions/v5/mapbox/walking/')).toBe(true)
    expect(requests[0].searchParams.get('steps')).toBe('true')
    expect(requests[0].searchParams.get('language')).toBe('fr')
    await expect(walk({ ...query, points: [end, end] }, service)).rejects.toThrow()
    expect(requests).toHaveLength(1)
  })
  test('un quota épuisé bloque tout appel et garde le chemin local', async () => {
    const { service, requests } = testProvider(() => Response.json({ routes: [path] }), false)
    expect(service.open()).toEqual({})
    expect(await service.find(shop.name)).toEqual([])
    expect(await walk(query, service)).toMatchObject({ source: 'local' })
    expect(requests).toHaveLength(0)
  })
  test('un point trop éloigné, une coupure ou un refus n’effacent pas le trajet', async () => {
    for (const reply of [
      () => Response.json({ routes: [path], waypoints: [{ distance: 2 }, { distance: 132 }] }),
      () =>
        Response.json({
          routes: [{ ...path, geometry: { coordinates: [start, station('Waterloo').coord] } }],
        }),
      () => new Response('', { status: 429 }),
      () => {
        throw Error('Hors connexion')
      },
    ]) {
      const { service, used } = testProvider(reply)
      expect(await walk(query, service)).toMatchObject({ source: 'local' })
      expect(used).toEqual(['directions'])
    }
    const { service, requests } = testProvider(() => new Response('', { status: 403 }))
    await service.find(shop.name)
    expect(service.open()).toEqual({})
    await service.find(shop.name)
    expect(await walk(query, service)).toMatchObject({ source: 'local' })
    expect(requests).toHaveLength(1)
  })
  test('l’heure d’arrivée comprend le vrai temps de marche de chaque côté', () => {
    const detailed = {
      distance: 420,
      duration: 420,
      path: [start, end],
      steps: [],
      source: 'mapbox',
    } satisfies Walk
    const before = [access('Waterloo', 60)],
      after = [access('Fontaine', 60)]
    const first = atWalkingPace(before, before[0].station.id, detailed)
    const last = atWalkingPace(after, after[0].station.id, detailed)
    expect(atWalkingPace(first, first[0].station.id, detailed)).toBe(first)
    const routes = connections(tt, morning, {
      start: first,
      end: last,
      margin: 120,
      line: 'M2',
      arriveBy: at('10:15'),
    })
    expect(routes.length).toBeGreaterThan(0)
    for (const route of routes) {
      expect(route.board - route.leave).toBe(540)
      expect(route.arrival).toBe(route.rides.at(-1)!.to.arrival + 420)
      expect(route.arrival).toBeLessThanOrEqual(at('10:15'))
    }
    expect(before[0].duration).toBe(60)
  })
  test('le plan de secours utilise les rues des trams sans tuile ni police distante', () => {
    for (const style of [savedPlan(scenery), savedPlan()]) {
      expect(validateStyleMin(style)).toEqual([])
      expect(style.glyphs).toBeUndefined()
      expect(style.sources.base.type).toBe('geojson')
    }
    const data = savedPlan(scenery).sources.base
    expect(
      data.type === 'geojson' &&
        typeof data.data === 'object' &&
        data.data?.type === 'FeatureCollection' &&
        data.data.features.length > 2000,
    ).toBe(true)
  })
  test('une connexion rétablie complète les rues une seule fois sur la carte déjà ouverte', async () => {
    const host = new EventTarget()
    const sources: string[] = []
    const writes: number[] = []
    const map = {
      getSource(id: string) {
        sources.push(id)
        return {
          setData(data: { features: unknown[] }) {
            writes.push(data.features.length)
          },
        }
      },
    } as unknown as Parameters<typeof recoverGround>[0]
    let calls = 0
    const stop = recoverGround(
      map,
      async () => {
        if (++calls === 1) throw Error('Coupure')
        return scenery
      },
      host,
    )
    await Promise.resolve()
    expect(writes).toEqual([])
    host.dispatchEvent(new Event('online'))
    await Promise.resolve()
    host.dispatchEvent(new Event('online'))
    expect(calls).toBe(2)
    expect(sources).toEqual(['base'])
    expect(writes).toHaveLength(1)
    expect(writes[0]).toBeGreaterThan(2000)
    stop()
  })
  test('les rues arrivées après la fermeture ne touchent plus la carte', async () => {
    const host = new EventTarget()
    let accesses = 0
    const map = {
      getSource() {
        accesses++
      },
    } as unknown as Parameters<typeof recoverGround>[0]
    const stop = recoverGround(map, async () => scenery, host)
    stop()
    host.dispatchEvent(new Event('online'))
    await Promise.resolve()
    expect(accesses).toBe(0)
  })
  test('la vue respecte le cap et garde le regard en retrait des façades', () => {
    const walk = { path: [start, end], distance: 420, duration: 320, steps: [] }
    const course = streetCourse(walk, {
      leg: 'direct',
      walk,
      live: false,
      target: end,
      to: shop.name,
      start: morning,
    })
    const view = eyeFrame(course, 0, forward, 182)
    expect(view.point).toEqual(start)
    expect(view.heading).toBe(182)
    expect(view.altitude).toBeGreaterThan(1.4)
    expect(eyeFrame(course, 30, { yaw: Math.PI / 2, tilt: 1 }, 182)).toMatchObject({
      heading: 92,
      pitch: 85,
    })
    expect(distance(eyeFrame(course, course.path.total, forward).point, end)).toBeGreaterThan(2)
  })
})
