const PRODUCTION = 'https://api-management-opendata-production.azure-api.net'
const PUBLIC = 'https://api-management-discovery-production.azure-api.net'
export const standard = Boolean(Bun.env.BMC_API_KEY?.trim())

export function tecFetch(
  resource: 'static' | 'vehicle-position' | 'trip-update' | 'alert',
  etag?: string,
) {
  const root = standard ? PRODUCTION : PUBLIC
  const url =
    root +
    '/api/gtfs/feed/tec/' +
    (resource === 'static' ? 'static' : 'rt/' + resource) +
    (standard ? '/' : '') +
    (resource === 'static' ? '' : '?format=json')
  const headers = new Headers()
  if (standard) headers.set('bmc-partner-key', Bun.env.BMC_API_KEY!.trim())
  if (etag) headers.set('If-None-Match', etag)
  return fetch(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(resource === 'static' ? 120000 : 12000),
  })
}
