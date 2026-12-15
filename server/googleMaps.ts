import { resolve } from 'node:path'
import { distance, inBelgium } from '../shared/geo'
import { pathSteps, walkSeconds } from '../shared/foot'
import type { Language } from '../shared/i18n'
import type { Coord, Walk, WalkingPace } from '../shared/types'
import type { MapUse } from '../shared/mapBudget'
import { serverMapBudget } from './mapBudget'

type Env = Record<string, string | undefined>
type Allowance = { take(service: MapUse): boolean }
type Transport = (url: URL, options: RequestInit) => Promise<Response>
type Keys = { web: string; routes: string }
const validKey = (s?: string): s is string => !!s && /^AIza[\w-]{35}$/.test(s)

export function googleKeys(env: Env, origin?: string): Keys | undefined {
  // The production pair must never become the local preview or vice versa.
  if (!origin) {
    const demo = env.GOOGLE_MAPS_PREVIEW
    return validKey(demo) ? { web: demo, routes: demo } : undefined
  }
  const { GOOGLE_MAPS_WEB_KEY: web, GOOGLE_MAPS_ROUTES_KEY: routes } = env
  if (
    !validKey(web) ||
    !validKey(routes) ||
    web === routes ||
    web === env.GOOGLE_MAPS_PREVIEW ||
    routes === env.GOOGLE_MAPS_PREVIEW ||
    origin !== env.GOOGLE_MAPS_ORIGIN ||
    origin !== 'https://haltigo.app'
  )
    return
  return { web, routes }
}

export function createGoogleMaps(env: Env, origin?: string) {
  const keys = googleKeys(env, origin)
  if (!keys) return
  try {
    // Keep the existing ledger on the data volume, including recent calls.
    return new GoogleMapsService(
      keys,
      serverMapBudget(resolve(import.meta.dir, '../.cache/mapbox.sqlite')),
    )
  } catch {
    console.warn('Compteur cartographique indisponible. Plan local activé.')
    return
  }
}

interface RouteReply {
  routes?: {
    distanceMeters?: number
    duration?: string
    polyline?: { geoJsonLinestring?: { type?: string; coordinates?: unknown[] } }
    warnings?: unknown[]
  }[]
}

export function googleWalk(
  data: RouteReply,
  from: Coord,
  to: Coord,
  pace?: WalkingPace,
): Walk | undefined {
  const result = data?.routes?.[0]
  const line = result?.polyline?.geoJsonLinestring
  const path = line?.coordinates
  const meters = result?.distanceMeters
  const seconds = Number(result?.duration?.match(/^(\d+(?:\.\d+)?)s$/)?.[1])
  if (
    !result ||
    line?.type !== 'LineString' ||
    !Array.isArray(path) ||
    path.length < 2 ||
    path.length > 50000 ||
    !path.every(inBelgium) ||
    typeof meters !== 'number' ||
    !Number.isFinite(meters) ||
    meters <= 0 ||
    !Number.isFinite(seconds) ||
    seconds <= 0
  )
    return
  const startGap = distance(from, path[0]),
    endGap = distance(to, path.at(-1)!)
  if (startGap > 50 || endGap > 50) return
  const steps = pathSteps(path)
  const length = steps.reduce((n, step) => n + step.distance, 0)
  if (length < 0.5 || Math.abs(meters - length) > Math.max(30, meters * 0.25)) return
  const warnings = Array.isArray(result.warnings)
    ? result.warnings.filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
    : []
  return {
    source: 'google',
    distance: meters,
    duration: walkSeconds(seconds, pace),
    path,
    steps,
    startGap,
    endGap,
    ...(warnings.length ? { warnings } : {}),
  }
}

const waypoint = ([longitude, latitude]: Coord) => ({ location: { latLng: { latitude, longitude } } })
export class GoogleMapsService {
  private retry = 0
  constructor(
    private keys: Keys,
    private allowance: Allowance,
    private request: Transport = fetch,
  ) {}
  open() {
    return this.allowance.take('map') ? { key: this.keys.web } : {}
  }
  search() {
    return { allowed: this.allowance.take('search') }
  }
  async directions(from: Coord, to: Coord, pace?: WalkingPace, language: Language = 'fr') {
    if (
      !inBelgium(from) ||
      !inBelgium(to) ||
      distance(from, to) < 5 ||
      Date.now() < this.retry ||
      !this.allowance.take('directions')
    )
      return
    try {
      // EEA maps may use the route line, timing and distance. Haltigo computes
      // its own cues from those coordinates without requesting descriptions or steps.
      const res = await this.request(
        new URL('https://routes.googleapis.com/directions/v2:computeRoutes'),
        {
          method: 'POST',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(4900),
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': this.keys.routes,
            'X-Goog-FieldMask':
              'routes.duration,routes.distanceMeters,routes.polyline.geoJsonLinestring,routes.warnings',
          },
          body: JSON.stringify({
            origin: waypoint(from),
            destination: waypoint(to),
            travelMode: 'WALK',
            polylineEncoding: 'GEO_JSON_LINESTRING',
            polylineQuality: 'HIGH_QUALITY',
            languageCode: language,
            regionCode: 'BE',
          }),
        },
      )
      if (!res.ok) {
        if ([401, 403, 429].includes(res.status)) this.retry = Date.now() + 5 * 60000
        return
      }
      return googleWalk((await res.json()) as RouteReply, from, to, pace)
    } catch {
      return
    }
  }
}
