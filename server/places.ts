import type { Coord, Place, Walk, WalkSummary } from '../shared/types'
import { distance, inBelgium, normalize } from '../shared/geo'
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

const center: Coord = [4.444, 50.412]
const agent = 'MyTEC-Charleroi/1.0 (personal pedestrian trip planner, Belgium)'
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
  const coord = (c.house ?? c.street)?.geometry?.coordinates
  if (!c.street?.name || !inBelgium(coord)) return []
  return [
    {
      name: [c.street.name, c.house?.name].filter(Boolean).join(' '),
      detail: [c.zone?.ident, c.zone?.name || c.city?.name].filter(Boolean).join(' '),
      coord,
      source: 'icar',
    },
  ]
}
export function photonPlace({ properties: p, geometry }: PhotonFeature): Place[] {
  if (!inBelgium(geometry?.coordinates) || p.countrycode !== 'BE') return []
  const street = [p.street, p.housenumber].filter(Boolean).join(' ')
  const name = p.name || street
  if (!name) return []
  const city = p.city || p.locality || p.county || p.state
  const detail = [street && street !== name ? street : '', [p.postcode, city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(' · ')
  return [{ name, detail, coord: geometry.coordinates, source: 'photon' }]
}
export const search = cached(
  async (query: string) => {
    const q = query
      .trim()
      .replace(/^(\d{1,3}[a-z]?)\s*,?\s+([^,\d]+)(.*)$/i, '$2 $1 $3')
      .replace(/\s+/g, ' ')
    const icar = new URLSearchParams({ address: q, crs: 'EPSG:4326', lang: 'fr' })
    const photon = new URLSearchParams({
      q,
      lat: String(center[1]),
      lon: String(center[0]),
      bbox: '2.45,49.45,6.45,51.55',
      lang: 'fr',
      limit: '12',
      zoom: '12',
    })
    const responses = await Promise.allSettled([
      json<{ candidates: Candidate[] }>(
        'https://geoservices.wallonie.be/geocodeWS/geocode?' + icar,
        4500,
      ).then((r) => r.candidates?.flatMap(icarPlace) ?? []),
      json<{ features: PhotonFeature[] }>('https://photon.komoot.io/api/?' + photon, 4500).then((r) =>
        r.features.flatMap(photonPlace),
      ),
    ])
    if (responses.every((r) => r.status === 'rejected'))
      throw new PublicError('Recherche indisponible. Choisis un point sur la carte.', 503)
    const options = responses.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    const terms = normalize(q)
      .split(' ')
      .filter((t) => t.length > 2 || /^\d+$/.test(t))
    function score(p: Place) {
      const words = normalize(p.name + ' ' + p.detail)
      const hits = terms.reduce((s, t) => s + (words.includes(t) ? 1 : 0), 0)
      return (
        hits * 10 +
        (p.source === 'icar' && /\d/.test(p.name) ? 3 : 0) -
        Math.log(1 + distance(p.coord, center) / 2000)
      )
    }
    const places: Place[] = []
    for (const option of options.sort((a, b) => score(b) - score(a))) {
      if (
        places.some(
          (p) => normalize(p.name) === normalize(option.name) && distance(p.coord, option.coord) < 180,
        )
      )
        continue
      places.push(option)
    }
    return places.slice(0, 7)
  },
  64,
  15 * 60000,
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
export const walk = cached(
  async ({ origin, points, mode, pace }: FootQuery): Promise<Walk | (WalkSummary | null)[]> => {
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
    const route = d.routes?.[0]
    if (!route || d.waypoints?.some((w) => w.distance > 350))
      throw new PublicError('Aucun chemin piéton trouvé. Essaie un point proche de la rue.', 422)
    const steps = route.legs.flatMap((l) => l.steps)
    if (steps.some((s) => s.mode !== 'walking'))
      throw new PublicError('Itinéraire piéton non disponible.', 422)
    return {
      distance: route.distance,
      duration: walkSeconds(route.duration, pace),
      source: 'osrm',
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
