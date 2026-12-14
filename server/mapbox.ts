import type { Language } from '../shared/i18n'
import { resolve } from 'node:path'
import { inBelgium, normalize } from '../shared/geo'
import { placeLabels, searchCenter, addressQuery } from '../shared/address'
import type { Coord, Place, PlaceKind } from '../shared/types'
import type { MapUse } from '../shared/mapBudget'
import { serverMapBudget } from './mapBudget'

type Env = Record<string, string | undefined>
type Allowance = { take(service: MapUse): boolean }
type Transport = (url: URL, options: RequestInit) => Promise<Response>
type SearchFeature = {
  geometry?: { type: string; coordinates: Coord }
  properties?: {
    country_code?: string
    context?: {
      country?: { country_code?: string }
      address?: { address_number?: string; street_name?: string }
      street?: { name?: string }
    }
    name?: string
    address?: string
    place_formatted?: string
    feature_type?: string
    poi_category_ids?: string[]
  }
}
const kinds: Record<string, PlaceKind> = {
  address: 'address',
  street: 'street',
  place: 'locality',
  locality: 'locality',
  neighborhood: 'locality',
  shopping_mall: 'mall',
  mall: 'mall',
  shopping: 'shop',
  grocery: 'shop',
  store: 'shop',
  hospital: 'health',
  clinic: 'health',
  pharmacy: 'health',
  school: 'education',
  university: 'education',
  college: 'education',
  restaurant: 'food',
  cafe: 'food',
  museum: 'culture',
  theater: 'culture',
  library: 'culture',
  park: 'park',
  station: 'transport',
  train_station: 'transport',
  stadium: 'sport',
}
export function mapboxPlace({ properties: p, geometry }: SearchFeature): Place[] {
  const country = p?.context?.country?.country_code ?? p?.country_code
  if (
    !p?.name ||
    country?.toUpperCase() !== 'BE' ||
    geometry?.type !== 'Point' ||
    !inBelgium(geometry.coordinates)
  )
    return []
  const categories = p.poi_category_ids ?? []
  if (categories.includes('bus_stop')) return []
  const kind = [p.feature_type ?? '', ...categories].find((k) => Object.hasOwn(kinds, k))
  const type: PlaceKind = kind ? kinds[kind] : 'building'
  const street = p.context?.address?.street_name || p.context?.street?.name
  const address =
    street && p.context?.address?.address_number
      ? street + ' ' + p.context.address.address_number
      : p.address
  const name = type === 'address' && address ? address : p.name
  const area = p.place_formatted?.replace(/, (Belgique|Belgium|België)$/i, '')
  const detail = [
    type === 'street' || type === 'address' || type === 'locality' ? undefined : placeLabels[type],
    address && normalize(address) !== normalize(name) ? address : undefined,
    area,
  ]
    .filter(Boolean)
    .join(' · ')
  return [
    {
      name,
      detail: detail || placeLabels[type],
      coord: geometry.coordinates,
      kind: type,
      source: 'mapbox',
    },
  ]
}

const isPublic = (s?: string): s is string => !!s && /^pk\.[\w-]+\.[\w-]+$/.test(s)
export function mapboxKeys(env: Env, origin?: string) {
  // A test token is allowed only on loopback. A public deployment must
  // have a separate, domain-restricted GL token, never the API credential.
  const test = !origin && env.MAPBOX_PREVIEW
  const web = test || env.MAPBOX_MAP_TOKEN
  const api = test || env.MAPBOX_API_TOKEN
  if (!isPublic(web) || !isPublic(api) || (origin && (web === api || env.MAPBOX_MAP_ORIGIN !== origin)))
    return
  return { web, api }
}
export function createMapbox(env: Env, origin?: string) {
  const keys = mapboxKeys(env, origin)
  if (!keys) {
    if (origin)
      console.warn(
        env.MAPBOX_MAP_ORIGIN !== origin
          ? 'Mapbox · domaine de carte non configuré'
          : 'Mapbox · jetons distincts requis',
      )
    return
  }
  try {
    const budget = serverMapBudget(resolve(import.meta.dir, '../.cache/mapbox.sqlite'))
    if (origin)
      console.log(
        budget.available('map')
          ? 'Mapbox · carte disponible'
          : 'Mapbox · plafond de chargements atteint',
      )
    return new MapboxService(keys, budget)
  } catch {
    if (origin) console.warn('Mapbox · compteur de chargements indisponible')
    return
  }
}

export class MapboxService {
  private until = 0
  private nextSearch = 0
  constructor(
    private keys: { web: string; api: string },
    private allowance: Allowance,
    private request: Transport = fetch,
  ) {}
  open() {
    return Date.now() >= this.until && this.allowance.take('map') ? { token: this.keys.web } : {}
  }
  private async get<T>(service: 'directions' | 'search', path: string, params: Record<string, string>) {
    const now = Date.now()
    if (
      now < this.until ||
      (service === 'search' && now < this.nextSearch) ||
      !this.allowance.take(service)
    )
      return
    if (service === 'search') this.nextSearch = now + 120
    const url = new URL(path, 'https://api.mapbox.com')
    url.search = new URLSearchParams({ ...params, access_token: this.keys.api }).toString()
    try {
      const result = await this.request(url, {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(service === 'search' ? 2600 : 4900),
      })
      if (!result.ok) {
        if ([401, 403, 429].includes(result.status)) this.until = Date.now() + 5 * 60000
        return
      }
      return (await result.json()) as T
    } catch {
      return
    }
  }
  async find(query: string, language: Language = 'fr') {
    // One forward request after typing pauses. This is the per-request
    // autocomplete endpoint. Never cache or persist Search Box results.
    const q = addressQuery(query).expanded
    if (q.length < 3 || q.length > 200) return []
    const result = await this.get<{ features: SearchFeature[] }>(
      'search',
      '/search/searchbox/v1/forward',
      {
        q,
        country: 'BE',
        language,
        proximity: searchCenter.join(','),
        limit: '8',
        types: 'address,street,poi,place,locality,neighborhood',
        auto_complete: 'true',
      },
    )
    return result?.features?.flatMap(mapboxPlace) ?? []
  }
  directions<T>(coords: string) {
    return this.get<T>('directions', '/directions/v5/mapbox/walking/' + coords, {
      geometries: 'geojson',
      overview: 'full',
      steps: 'true',
      language: 'fr',
      walkway_bias: '0.6',
    })
  }
}
