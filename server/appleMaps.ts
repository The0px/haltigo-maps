import { readFileSync } from 'node:fs'
import { SignJWT, importPKCS8 } from 'jose'
import { distance, inBelgium } from '../shared/geo'
import { accessPoints } from '../shared/stationAccess'
import type { Coord, Station } from '../shared/types'
import { PublicError } from './places'

const base = 'https://maps-api.apple.com/v1/'
const unavailable = () => new PublicError('Apple Plans est momentanément indisponible.', 503)
const busy = () => new PublicError('Trop de consultations de Plans. Réessaie dans un instant.', 429)
type Transport = (url: URL, init: RequestInit) => Promise<Response>
type Config = { team: string; id: string; privateKey: string; origin: string }
type Access = { value: string; expires: number }
type Result = {
  structuredAddress?: { thoroughfare?: unknown }
  coordinate?: { longitude?: unknown; latitude?: unknown }
  countryCode?: string
}

export function appleConfig(
  env: Record<string, string | undefined>,
  publicOrigin?: string,
  legacyOrigin?: string,
): Config | undefined {
  const { APPLE_MAPS_TEAM_ID: team, APPLE_MAPS_KEY_ID: id, APPLE_MAPS_KEY_BASE64: encoded } = env
  if (!team || !id || ![id, team].every((v) => /^[A-Z0-9]{10}$/.test(v))) return
  const origin = publicOrigin
    ? [publicOrigin, legacyOrigin].flatMap((url) => (url ? [new URL(url).hostname] : [])).join(',')
    : '127.0.0.1,localhost'
  // Dokploy holds the single-line DER body. Local development can read the original .p8 file.
  if (encoded && /^[A-Za-z0-9+/]{120,510}={0,2}$/.test(encoded))
    return {
      team,
      id,
      origin,
      privateKey: '-----BEGIN PRIVATE KEY-----\n' + encoded + '\n-----END PRIVATE KEY-----',
    }
  if (!publicOrigin && env.APPLE_MAPS_KEY_FILE)
    return { team, id, origin, privateKey: requireKey(env.APPLE_MAPS_KEY_FILE) }
}
function requireKey(path: string) {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return ''
  }
}

// Keep only the street for this access point and reject results on unrelated blocks.
export function nearbyStreet(results: unknown, at: Coord) {
  if (!Array.isArray(results)) throw unavailable()
  for (const item of results.slice(0, 5) as Result[]) {
    const street = item?.structuredAddress?.thoroughfare
    const point = [item?.coordinate?.longitude, item?.coordinate?.latitude]
    if (
      typeof street === 'string' &&
      street.trim() &&
      item.countryCode === 'BE' &&
      inBelgium(point) &&
      distance(point, at) < 110
    )
      return street.trim().slice(0, 100)
  }
  return null
}

// The only accepted locations are public TEC stops. No open geocoder, phone
// position, free-form addresses, persisted results or Apple data in the 3D plan.
export class AppleMaps {
  private key?: ReturnType<typeof importPKCS8>
  private access?: Access
  private pending?: Promise<Access>
  private starts: number[] = []
  private concurrent = 0
  private lastWeb?: Access
  constructor(
    private config?: Config,
    private send: Transport = fetch,
    private now = Date.now,
  ) {}

  private async sign(web: boolean) {
    const c = this.config
    if (!c) throw unavailable()
    const time = Math.floor(this.now() / 1000)
    this.key ??= importPKCS8(c.privateKey, 'ES256')
    return new SignJWT(web ? { scope: 'mapkit_js', origin: c.origin } : { scope: 'server_api' })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: c.id })
      .setIssuer(c.team)
      .setIssuedAt(time)
      .setExpirationTime(time + 600)
      .sign(await this.key)
  }

  private async webToken() {
    if (!this.lastWeb || this.lastWeb.expires < this.now() + 90000)
      this.lastWeb = { value: await this.sign(true), expires: this.now() + 600000 }
    return this.lastWeb.value
  }

  private async get(path: string, token: string) {
    // Limit the whole instance even when requests arrive from many clients.
    // 12 calls per rolling minute stays under the daily server budget.
    const now = this.now()
    this.starts = this.starts.filter((t) => t > now - 60000)
    if (this.starts.length >= 12 || this.concurrent >= 4) throw busy()
    this.starts.push(now)
    this.concurrent++
    try {
      const response = await this.send(new URL(path, base), {
        redirect: 'error',
        signal: AbortSignal.timeout(7000),
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      })
      if (!response.ok) {
        if (response.status === 401 && this.access?.value === token) this.access = undefined
        if (response.status === 429) throw busy()
        throw unavailable()
      }
      return (await response.json()) as {
        accessToken?: string
        expiresInSeconds?: number
        results?: unknown
      }
    } finally {
      this.concurrent--
    }
  }

  private async exchange(): Promise<Access> {
    const { accessToken: value, expiresInSeconds: duration } = await this.get(
      'token',
      await this.sign(false),
    )
    if (typeof value !== 'string' || !value || !duration || !Number.isFinite(duration) || duration < 1)
      throw unavailable()
    this.access = { value, expires: this.now() + Math.min(3600, duration) * 1000 }
    return this.access
  }
  private accessToken() {
    if (this.access && this.access.expires > this.now() + 30000) return this.access
    this.pending ??= this.exchange().finally(() => {
      this.pending = undefined
    })
    return this.pending
  }
  async handle(input: unknown, stations: Record<string, Station>) {
    // MapKit JS sends the user's text straight to Apple. This endpoint only
    // issues the same short-lived, origin-bound display token as the access map.
    if (
      input &&
      typeof input === 'object' &&
      'search' in input &&
      input.search === true &&
      Object.keys(input).length === 1
    ) {
      try {
        return { token: await this.webToken() }
      } catch {
        throw unavailable()
      }
    }
    const { station: id, entry } = (input ?? {}) as { station?: string; entry?: number }
    if (
      typeof id !== 'string' ||
      !Object.hasOwn(stations, id) ||
      Object.keys(input as object).some((k) => k !== 'station' && k !== 'entry')
    )
      throw new PublicError('Sélectionne un arrêt du tram.')
    const station = stations[id]
    try {
      if (entry === undefined) return { station, token: await this.webToken() }
      const points = accessPoints(station)
      if (!Number.isInteger(entry) || entry < 0 || entry >= points.length)
        throw new PublicError('Accès à la station inconnu.')
      const at = points[entry]
      const params = new URLSearchParams({ lang: 'fr-BE', loc: at[1] + ',' + at[0] })
      const { value } = await this.accessToken()
      const { results } = await this.get('reverseGeocode?' + params, value)
      return { street: nearbyStreet(results, at) }
    } catch (error) {
      if (error instanceof PublicError) throw error
      throw unavailable()
    }
  }
}

export const plansHeaders = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self' https://cdn.apple-mapkit.com",
    "connect-src 'self' https://*.apple-mapkit.com https://*.apple.com blob:",
    "img-src 'self' data: blob: https://*.apple-mapkit.com https://*.apple.com",
    "style-src 'self' 'unsafe-inline' https://cdn.apple-mapkit.com",
    "font-src 'self' data: https://*.apple-mapkit.com",
    'worker-src blob: https://*.apple-mapkit.com',
    'frame-src https://*.apple-mapkit.com',
    "frame-ancestors 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; '),
  'Permissions-Policy':
    'geolocation=(), accelerometer=(), gyroscope=(), magnetometer=(), camera=(), microphone=()',
}
