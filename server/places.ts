import type { Language } from '../shared/i18n'
import type { Coord, Place, PlaceKind, Walk, WalkSummary } from '../shared/types'
import { distance, inBelgium } from '../shared/geo'
import { addressQuery, placeLabels, searchCenter } from '../shared/address'
import { destinations, geocodeText } from '../shared/destinations'
import type { MapboxService } from './mapbox'
import { localWalk, walkSeconds, type FootQuery } from './foot'
import { isWalkingPace } from '../shared/walking'
export { walkSeconds, type FootQuery } from './foot'

export class PublicError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}

const agent = 'HaltigoMaps/1.0 (personal pedestrian trip planner, Belgium)'
type Geometry = { coordinates: Coord }
interface AddressPart {
  name?: string
  ident?: string
  geometry?: Geometry
}
interface Candidate {
  house?: AddressPart
  street?: AddressPart
  city?: AddressPart
  zone?: AddressPart
}
type PhotonFeature = { properties: Record<string, string>; geometry: Geometry }

async function json<T>(url: string, timeout = 6000): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': agent, Accept: 'application/json', 'Accept-Language': 'fr-BE, fr' },
    signal: AbortSignal.timeout(timeout),
  })
  if (!res.ok) throw new Error('Service indisponible')
  return res.json() as Promise<T>
}
function cached<I, O>(fn: (input: I) => Promise<O>, size: number, ttl: number) {
  const cache = new Map<string, { date: number; value: Promise<O> }>()
  return (input: I) => {
    const key = JSON.stringify(input)
    const existing = cache.get(key)
    if (existing && Date.now() - existing.date < ttl) return existing.value
    if (cache.size >= size) cache.delete(cache.keys().next().value!)
    const value = fn(input).catch((e) => {
      cache.delete(key)
      throw e
    })
    cache.set(key, { date: Date.now(), value })
    return value
  }
}

export function icarPlace(c: Candidate): Place[] {
  const home = c.house?.geometry?.coordinates
  const coord = inBelgium(home) ? home : c.street?.geometry?.coordinates
  const approximate = !!c.house?.name && !inBelgium(home)
  if (!c.street?.name || !inBelgium(coord)) return []
  return [
    {
      name: [c.street.name, c.house?.name].filter(Boolean).join(' '),
      detail: [
        approximate ? 'Numéro non localisé' : '',
        [c.zone?.ident, c.zone?.name || c.city?.name].filter(Boolean).join(' '),
      ]
        .filter(Boolean)
        .join(' · '),
      kind: c.house?.name ? 'address' : 'street',
      ...(approximate ? { approximate: true } : {}),
      coord,
      source: 'icar',
    },
  ]
}
function photonKind(p: PhotonFeature['properties']): PlaceKind {
  if (p.osm_key === 'shop') return p.osm_value === 'mall' ? 'mall' : 'shop'
  if (p.osm_key === 'railway' || p.osm_key === 'public_transport') return 'transport'
  if (p.type === 'street' || p.osm_key === 'highway') return 'street'
  if (['city', 'district', 'locality', 'county', 'state'].includes(p.type)) return 'locality'
  if (!p.name && p.housenumber) return 'address'
  if (['hospital', 'pharmacy', 'clinic'].includes(p.osm_value)) return 'health'
  if (['museum', 'cinema', 'theatre', 'library'].includes(p.osm_value)) return 'culture'
  if (['school', 'university', 'college'].includes(p.osm_value)) return 'education'
  if (['cafe', 'restaurant', 'fast_food'].includes(p.osm_value)) return 'food'
  if (p.osm_value === 'park') return 'park'
  return 'building'
}

export function photonPlace({ properties: p, geometry }: PhotonFeature): Place[] {
  if (!inBelgium(geometry?.coordinates) || p?.countrycode !== 'BE') return []
  // Bus platforms are frequently named after the building across the road.
  // The actual tram stations are already supplied by the TEC timetable.
  if (p.osm_value === 'bus_stop' || (p.osm_key === 'public_transport' && p.osm_value === 'platform'))
    return []
  const street = [p.street, p.housenumber].filter(Boolean).join(' ')
  const name = p.name || street
  if (!name) return []
  const city = p.city || p.locality || p.county || p.state
  const kind = photonKind(p)
  const category = !['street', 'address', 'locality', 'building'].includes(kind) ? placeLabels[kind] : ''
  const detail = [
    category,
    street && street !== name ? street : '',
    [p.postcode, city === name ? '' : city].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join(' · ')
  return [
    { name, detail: detail || placeLabels[kind], coord: geometry.coordinates, source: 'photon', kind },
  ]
}
export async function search(query: string, provider?: MapboxService, language: Language = 'fr') {
  if (provider) {
    try {
      const matches = await provider.find(query, language)
      if (matches.length) {
        const combined = destinations(query, matches)
        if (combined.some((p) => !p.approximate)) return combined
      }
    } catch {
      /* Continue with Belgian public data. */
    }
  }
  return publicSearch(query)
}

const publicSearch = cached(
  async (query: string) => {
    const q = addressQuery(query)
    if (q.text.length < 3) return []
    const local = destinations(query)
    const icar = new URLSearchParams({ address: geocodeText(q, local), crs: 'EPSG:4326', lang: 'fr' })
    const photon = new URLSearchParams({
      q: q.expanded,
      lat: String(searchCenter[1]),
      lon: String(searchCenter[0]),
      bbox: '2.45,49.45,6.45,51.55',
      countrycode: 'BE',
      lang: 'fr',
      limit: '12',
      zoom: '12',
    })
    const responses = await Promise.allSettled([
      json<{ candidates: Candidate[] }>(
        'https://geoservices.wallonie.be/geocodeWS/geocode?' + icar,
        3300,
      ).then((r) => r.candidates?.flatMap(icarPlace) ?? []),
      json<{ features: PhotonFeature[] }>('https://photon.komoot.io/api/?' + photon, 3300).then((r) =>
        r.features.flatMap(photonPlace),
      ),
    ])
    if (responses.every((r) => r.status === 'rejected') && !local.length)
      throw new PublicError('Recherche indisponible. Choisis un point sur la carte.', 503)
    const remote = responses.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    return remote.length ? destinations(query, remote) : local
  },
  64,
  5 * 60000,
)

type StepRaw = {
  name: string
  distance: number
  mode: string
  maneuver: { type: string; modifier?: string; location: Coord }
}
type RouteData = {
  routes?: {
    distance: number
    duration: number
    geometry: { coordinates: Coord[] }
    legs: { steps: StepRaw[] }[]
  }[]
  waypoints?: { distance: number }[]
}
type TableData = { distances: (number | null)[][]; durations: (number | null)[][] }

let nextCall = 0
function waitSlot() {
  const now = Date.now()
  const wait = Math.max(0, nextCall - now)
  if (wait > 5500) throw new PublicError('Calcul en cours. Réessaie dans quelques secondes.', 429)
  nextCall = now + wait + 1050
  return Bun.sleep(wait)
}
const urlCoords = (points: Coord[]) =>
  points.map((pair) => pair.map((v) => v.toFixed(6)).join(',')).join(';')
const root = 'https://routing.openstreetmap.de/routed-foot/'
export async function walk(
  { origin, points, mode, pace }: FootQuery,
  provider?: MapboxService,
): Promise<Walk | (WalkSummary | null)[]> {
  if (
    !inBelgium(origin) ||
    !Array.isArray(points) ||
    !points.length ||
    points.length > 12 ||
    (mode === 'route' && points.length !== 1) ||
    !points.every(inBelgium) ||
    !['route', 'from', 'to'].includes(mode)
  )
    throw new PublicError('Coordonnées de marche invalides.')
  if (points.some((p) => distance(origin, p) > 60000))
    throw new PublicError(
      'Ce point se trouve à plus de 60 km de la station. Choisis un point de départ plus proche.',
    )
  if (pace !== undefined && !isWalkingPace(pace)) throw new PublicError('Allure de marche invalide.')
  const request = { origin, points, mode, pace }
  if (mode === 'route' && provider) {
    try {
      const data = await provider.directions<RouteData>(urlCoords([origin, points[0]]))
      if (data) {
        const route = decodeRoute(data, pace, 'mapbox')
        if (distance(origin, route.path[0]) <= 50 && distance(points[0], route.path.at(-1)!) <= 50)
          return route
      }
    } catch {
      /* The local graph remains available for gaps in coverage. */
    }
  }
  return publicWalk(request)
}

function decodeRoute(d: RouteData, pace: FootQuery['pace'], source: 'osrm' | 'mapbox'): Walk {
  const route = d.routes?.[0]
  if (
    !route ||
    !Number.isFinite(route.duration) ||
    route.duration <= 0 ||
    !Number.isFinite(route.distance) ||
    route.distance <= 0 ||
    !Array.isArray(route.geometry?.coordinates) ||
    route.geometry.coordinates.length < 2 ||
    !route.geometry.coordinates.every(inBelgium) ||
    !route.legs?.length ||
    d.waypoints?.some((w) => w.distance > (source === 'mapbox' ? 50 : 350))
  )
    throw new PublicError('Aucun chemin piéton trouvé. Essaie un point proche de la rue.', 422)
  const steps = route.legs.flatMap((l) => l.steps)
  if (
    !steps.length ||
    steps.some(
      (s) =>
        s.mode !== 'walking' ||
        !inBelgium(s.maneuver?.location) ||
        !Number.isFinite(s.distance) ||
        s.distance < 0,
    )
  )
    throw new PublicError('Itinéraire piéton non disponible.', 422)
  return {
    distance: route.distance,
    duration: walkSeconds(route.duration, pace),
    source,
    startGap: d.waypoints?.[0]?.distance,
    endGap: d.waypoints?.[1]?.distance,
    path: route.geometry.coordinates,
    steps: steps.map((s) => ({
      type: s.maneuver.type,
      modifier: s.maneuver.modifier,
      name: s.name,
      distance: s.distance,
      coord: s.maneuver.location,
    })),
  }
}

const publicWalk = cached(
  async (request: FootQuery): Promise<Walk | (WalkSummary | null)[]> => {
    const result = await localWalk(request)
    if (result) return result
    try {
      return await remoteWalk(request)
    } catch (error) {
      if (error instanceof PublicError) throw error
      throw new PublicError(
        'Le calcul à pied est indisponible pour ce point. Choisis une station ou un point plus proche du réseau.',
        503,
      )
    }
  },
  100,
  10 * 60000,
)

async function remoteWalk({
  origin,
  points,
  mode,
  pace,
}: FootQuery): Promise<Walk | (WalkSummary | null)[]> {
  const coords = urlCoords([origin, ...points])
  await waitSlot()
  if (mode === 'route') {
    const d = await json<RouteData>(
      root + 'route/v1/foot/' + coords + '?geometries=geojson&overview=full&steps=true',
      9000,
    )
    return decodeRoute(d, pace, 'osrm')
  }
  const indexes = points.map((_, i) => i + 1).join(';')
  const d = await json<TableData>(
    root +
      'table/v1/foot/' +
      coords +
      '?sources=' +
      (mode === 'from' ? '0' : indexes) +
      '&destinations=' +
      (mode === 'from' ? indexes : '0') +
      '&annotations=distance,duration',
    8000,
  )
  return points.map((_, i) => {
    const [a, b] = mode === 'from' ? [0, i] : [i, 0]
    const duration = d.durations[a]?.[b],
      dist = d.distances[a]?.[b]
    return duration == null || dist == null
      ? null
      : { duration: walkSeconds(duration, pace), distance: dist }
  })
}
