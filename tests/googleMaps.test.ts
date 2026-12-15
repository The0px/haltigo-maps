import { describe, expect, test } from 'bun:test'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { GoogleMapsService, googleWalk, googleKeys } from '../server/googleMaps'
import { pathSteps } from '../shared/foot'
import { walk, walkSeconds } from '../server/places'
import { destinations } from '../shared/destinations'
import { distance, move, transitBounds } from '../shared/geo'
import { placeList } from '../client/google/placeSearch'
import { connections } from '../shared/journey'
import type { MapUse } from '../shared/mapBudget'
import type { Walk } from '../shared/types'
import { atWalkingPace } from '../client/routing'
import { eyeFrame, footCamera } from '../client/walk/googleWalk'
import { streetCourse } from '../client/walk/course'
import { forward } from '../client/cab/look'
import { recoverGround, savedPlan } from '../client/map/savedPlan'
import { access, at, morning, station, tt } from './network'
import { scenery } from './scenery'

test('Places search sends one bounded request and renders the name and address in the Google template', () => {
  class Element {
    children: Element[] = []
    constructor(readonly options: unknown) {}
    append(...items: Element[]) {
      this.children.push(...items)
    }
  }
  class Request extends Element {}
  class Content extends Element {
    slot = ''
    content = new Element(undefined)
  }
  class List extends Element {
    ownerDocument = { createElement: (tag: string) => new Content(tag) }
  }
  class Name extends Element {}
  class Address extends Element {}
  const lib = {
    PlaceSearchElement: List,
    PlaceTextSearchRequestElement: Request,
    PlaceNameElement: Name,
    PlaceAddressElement: Address,
  } as unknown as Parameters<typeof placeList>[0]
  const widget = placeList(lib, 'Rive Gauche Charleroi') as unknown as Element
  expect(widget.options).toMatchObject({ selectable: true })
  expect(widget.children).toHaveLength(2)
  const [request, content] = widget.children
  expect(request).toBeInstanceOf(Request)
  expect(request.options).toEqual({
    textQuery: 'Rive Gauche Charleroi',
    maxResultCount: 4,
    locationRestriction: transitBounds,
  })
  expect(content).toBeInstanceOf(Content)
  expect(content).toMatchObject({ options: 'template', slot: 'details-item' })
  const fields = (content as Content).content.children
  expect(fields).toHaveLength(2)
  expect(fields[0]).toBeInstanceOf(Name)
  expect(fields[1]).toBeInstanceOf(Address)
})

const sample = (kind: string) => ['AI', 'za', kind.repeat(35)].join('')
const keys = { web: sample('a'), routes: sample('b') }
const app = 'https://haltigo.app'
const start = station('Tirou').coord
const shop = destinations('Rive Gauche')[0]
const end = shop.coord
const query = { origin: start, points: [end], mode: 'route' as const }
const path = {
  distanceMeters: Math.round(distance(start, end)),
  duration: '320s',
  polyline: { geoJsonLinestring: { type: 'LineString', coordinates: [start, end] } },
}
const payload = { routes: [path] }
function testProvider(result: () => Response, allowed = true) {
  const used: MapUse[] = [],
    requests: { url: URL; init: RequestInit }[] = []
  const service = new GoogleMapsService(
    keys,
    {
      take(kind) {
        used.push(kind)
        return allowed
      },
    },
    async (url, init) => {
      requests.push({ url, init })
      return result()
    },
  )
  return { service, used, requests }
}

describe('Google Maps et trajets du TEC', () => {
  test('seule une paire distincte et validée pour le domaine peut servir en production', () => {
    const env = {
      GOOGLE_MAPS_PREVIEW: sample('c'),
      GOOGLE_MAPS_WEB_KEY: keys.web,
      GOOGLE_MAPS_ROUTES_KEY: keys.routes,
      GOOGLE_MAPS_ORIGIN: app,
    }
    expect(googleKeys(env, app)).toEqual(keys)
    expect(googleKeys(env)).toEqual({ web: env.GOOGLE_MAPS_PREVIEW, routes: env.GOOGLE_MAPS_PREVIEW })
    expect(googleKeys({ ...env, GOOGLE_MAPS_PREVIEW: undefined })).toBeUndefined()
    expect(googleKeys({ ...env, GOOGLE_MAPS_WEB_KEY: keys.routes }, app)).toBeUndefined()
    expect(googleKeys({ ...env, GOOGLE_MAPS_WEB_KEY: env.GOOGLE_MAPS_PREVIEW }, app)).toBeUndefined()
    expect(googleKeys({ ...env, GOOGLE_MAPS_WEB_KEY: 'abc' }, app)).toBeUndefined()
    expect(googleKeys({ GOOGLE_MAPS_PREVIEW: sample('c') }, app)).toBeUndefined()
    expect(googleKeys(env, app + '.invalid')).toBeUndefined()
    expect(googleKeys({ ...env, GOOGLE_MAPS_ORIGIN: app + '.invalid' }, app)).toBeUndefined()
  })
  test('le navigateur reçoit uniquement la clé de carte, la recherche ne reçoit aucune clé serveur', () => {
    const { service, used } = testProvider(() => Response.json({}))
    expect(service.open()).toEqual({ key: keys.web })
    expect(service.search()).toEqual({ allowed: true })
    expect(used).toEqual(['map', 'search'])
  })
  test('seul le chemin choisi lance Routes, sans description ni étapes du fournisseur', async () => {
    const { service, requests, used } = testProvider(() => Response.json(payload))
    const matrix = await walk({ ...query, mode: 'from' }, service)
    expect(Array.isArray(matrix)).toBeTrue()
    expect(used).toHaveLength(0)
    const result = await walk({ ...query, pace: 'relaxed' }, service, 'nl')
    expect(result).toMatchObject({ source: 'google', duration: walkSeconds(320, 'relaxed') })
    expect(used).toEqual(['directions'])
    const { url, init } = requests[0]
    expect(url.href).toBe('https://routes.googleapis.com/directions/v2:computeRoutes')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', cache: 'no-store' })
    expect(init.signal).toBeTruthy()
    const headers = new Headers(init.headers)
    expect(headers.get('X-Goog-Api-Key')).toBe(keys.routes)
    expect(headers.get('X-Goog-FieldMask')).toBe(
      'routes.duration,routes.distanceMeters,routes.polyline.geoJsonLinestring,routes.warnings',
    )
    expect(JSON.parse(String(init.body))).toMatchObject({
      travelMode: 'WALK',
      languageCode: 'nl',
      regionCode: 'BE',
      origin: { location: { latLng: { latitude: start[1], longitude: start[0] } } },
    })
    await expect(walk({ ...query, points: [end, end] }, service)).rejects.toThrow()
    expect(requests).toHaveLength(1)
  })
  test('un quota épuisé bloque tout appel et garde le chemin local', async () => {
    const { service, requests } = testProvider(() => Response.json(payload), false)
    expect(service.open()).toEqual({})
    expect(service.search()).toEqual({ allowed: false })
    expect(await walk(query, service)).toMatchObject({ source: 'local' })
    expect(requests).toHaveLength(0)
  })
  test('un tracé trompeur, une panne ou un refus n’effacent pas le trajet', async () => {
    const far = move(start, 0, 500)
    expect(googleWalk(payload, far, end)).toBeUndefined()
    expect(googleWalk(payload, start, far)).toBeUndefined()
    expect(googleWalk({ routes: [{ ...path, warnings: ['BE'] }] }, start, end)?.warnings).toEqual(['BE'])
    for (const malformed of [
      { distanceMeters: -1 },
      { duration: 'NaNs' },
      { polyline: {} },
      { distanceMeters: 99999 },
    ]) {
      expect(googleWalk({ routes: [{ ...path, ...malformed }] }, start, end)).toBeUndefined()
    }
    for (const status of [403, 429]) {
      const { service, requests } = testProvider(() => new Response('', { status }))
      for (let i = 0; i < 2; i++) expect(await walk(query, service)).toMatchObject({ source: 'local' })
      expect(requests).toHaveLength(1)
      expect(service.open()).toEqual({ key: keys.web })
    }
    const { service } = testProvider(() => {
      throw Error('offline')
    })
    expect(await walk(query, service)).toMatchObject({ source: 'local' })
  })
  test('les virages suivent les mêmes mètres que la caméra, même avec des sommets doublés', () => {
    const north = move(start, 0, 32),
      east = move(north, 90, 42)
    const steps = pathSteps([start, north, north, east, move(east, 0, 56)])
    expect(steps.map((s) => s.modifier)).toEqual([undefined, 'right', 'left', undefined])
    expect(steps.map((s) => Math.round(s.distance))).toEqual([32, 42, 56, 0])
    expect(footCamera(4, 700, 83).zoom).toBeGreaterThan(footCamera(200, 700, 83).zoom)
    expect(footCamera(40, 700, 100).pitch).toBeLessThanOrEqual(67.5)
  })
  test('l’heure d’arrivée comprend le vrai temps de marche de chaque côté', () => {
    const detailed = {
      distance: 420,
      duration: 420,
      path: [start, end],
      steps: [],
      source: 'google',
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
