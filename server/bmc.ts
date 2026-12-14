import { resolve } from 'node:path'
import { TecQuota } from './quota'

const PRODUCTION = 'https://api-management-opendata-production.azure-api.net'
const PUBLIC = 'https://api-management-discovery-production.azure-api.net'
export type FeedId = 'tec' | 'delijn' | 'nmbssncb' | 'stibmivb'
type Resource =
  | 'static'
  | 'vehicle-position'
  | 'trip-update'
  | 'alert'
  | 'WaitingTimes'
  | 'TravellersInformation'
  | 'VehiclePositions'
type Transport = (url: string, init: RequestInit) => Promise<Response>

export function retryDelay(response: Response, now: number) {
  const value = response.headers.get('retry-after')?.trim()
  const delay = value && /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value ?? '') - now
  if (Number.isSafeInteger(delay) && delay > 0) return delay
  return [401, 403, 429].includes(response.status) ? 900_000 : 60_000
}

export function tecClient(
  ledger: () => TecQuota,
  key: string | undefined,
  send: Transport = fetch,
  now = Date.now,
) {
  async function request(resource: Resource, etag?: string, agency: FeedId = 'tec') {
    const quota = ledger()
    const blocked = quota.reserve(resource === 'static')
    if (blocked) {
      const seconds = Math.max(1, Math.ceil((blocked.until - now()) / 1000))
      return new Response(null, { status: blocked.status, headers: { 'Retry-After': String(seconds) } })
    }
    const root = key ? PRODUCTION : PUBLIC
    const stib = agency === 'stibmivb' && resource !== 'static'
    const url =
      root +
      (stib
        ? '/api/datasets/stibmivb/rt/' + resource
        : '/api/gtfs/feed/' + agency + '/' + (resource === 'static' ? 'static' : 'rt/' + resource)) +
      (key ? '/' : '') +
      (resource === 'static' || stib ? '' : '?format=json')
    const headers = new Headers()
    if (key) headers.set('bmc-partner-key', key)
    if (etag) headers.set('If-None-Match', etag)
    const response = await send(url, {
      headers,
      // Bun also rejects HTTP 304 with redirect: 'error'. Never follow a redirect with the key.
      redirect: 'manual',
      signal: AbortSignal.timeout(resource === 'static' ? 360000 : 18000),
    })
    if ([401, 403, 429].includes(response.status)) {
      const time = now()
      const delay = retryDelay(response, time)
      quota.pause({
        status: response.status === 429 ? 429 : 403,
        until: time + (response.status === 429 ? delay : Math.max(900_000, delay)),
      })
    }
    return response
  }
  return { request, status: () => ledger().status(), now, standard: Boolean(key) }
}

const key = Bun.env.BMC_API_KEY?.trim()
let quota: TecQuota | undefined
export const tec = tecClient(() => {
  const scope = !key ? 'anonymous' : Bun.env.MYTEC_MODE === 'public' ? 'vps' : 'local'
  return (quota ??= new TecQuota(
    resolve(import.meta.dir, '../.cache/', key ? 'tec.sqlite' : 'tec-anonymous.sqlite'),
    scope,
  ))
}, key)
export const tecFetch = tec.request
