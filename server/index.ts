import { gunzipSync } from 'node:zlib'
import { resolve, sep } from 'node:path'
import { refresh, cachedNetwork, bundledNetwork } from './import'
import { liveService } from './live'
import { accessPolicy, acceptsOrigin } from './access'
import { search, walk, PublicError } from './places'
import { nowSeconds, today } from '../shared/time'
import type { Network } from '../shared/types'

const dist = resolve(import.meta.dir, '../dist')
function prepare(bytes: Uint8Array) {
  const raw = gunzipSync(bytes)
  const network = JSON.parse(raw.toString()) as Network
  return { bytes, raw, network, live: liveService(network) }
}
async function loadNetwork() {
  for (const path of [cachedNetwork, bundledNetwork]) {
    try {
      return prepare(await Bun.file(path).bytes())
    } catch {
      continue
    }
  }
  await refresh()
  return prepare(await Bun.file(cachedNetwork).bytes())
}

const baseHeaders: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'geolocation=(self)',
  'Cache-Control': 'no-store',
}
function respond(value: unknown, status = 200) {
  return Response.json(value, { status, headers: baseHeaders })
}
export async function serve(port: number, dev = false) {
  const access = accessPolicy(Bun.env, dev)
  let state = await loadNetwork()
  let checking = false,
    lastCheck = 0
  async function sync() {
    const time = Date.now()
    if (checking || time - lastCheck < 60 * 60000) return
    checking = true
    lastCheck = time
    try {
      const checked = Number(
        await Bun.file(resolve(import.meta.dir, '../.cache/checked'))
          .text()
          .catch(() => '0'),
      )
      if (
        time - checked > 20 * 3600000 ||
        today(nowSeconds()) > Object.keys(state.network.calendar).at(-1)!
      ) {
        await refresh()
        const newer = await loadNetwork()
        if (newer.network.published >= state.network.published) state = newer
      }
    } catch {
      console.warn('Actualisation des horaires indisponible. Dernière version locale conservée.')
    } finally {
      checking = false
    }
  }
  void sync()
  return Bun.serve({
    hostname: access.hostname,
    port,
    maxRequestBodySize: 16384,
    idleTimeout: 25,
    async fetch(req, server) {
      const url = new URL(req.url)
      const path = url.pathname
      if (
        path === '/_health' &&
        req.method === 'GET' &&
        url.hostname === '127.0.0.1' &&
        server.requestIP(req)?.address === '127.0.0.1'
      )
        return new Response(null, { status: 204, headers: baseHeaders })
      if (!(await access.allows(req, url))) return respond({ message: 'Accès refusé.' }, 403)
      try {
        if (path.startsWith('/api/')) {
          if (!acceptsOrigin(req, access.publicOrigin ?? url.origin, dev))
            return respond({ message: 'Origine non autorisée' }, 403)
          if (req.method === 'GET') {
            void sync()
            if (path === '/api/network') {
              const gzip = req.headers.get('accept-encoding')?.includes('gzip')
              const r = new Response(gzip ? new Uint8Array(state.bytes) : state.raw, {
                headers: { ...baseHeaders, 'Content-Type': 'application/json', Vary: 'Accept-Encoding' },
              })
              if (gzip) r.headers.set('Content-Encoding', 'gzip')
              return r
            }
            if (path === '/api/live')
              return respond({ ...(await state.live()), published: state.network.published })
          }
          if (req.method === 'POST' && req.headers.get('content-type')?.startsWith('application/json')) {
            const data = await req.json().catch(() => null)
            if (!data) throw new PublicError('Requête vide.')
            if (path === '/api/search') {
              if (
                typeof data.query !== 'string' ||
                data.query.trim().length < 3 ||
                data.query.length > 175
              )
                throw new PublicError('Précise ton adresse.')
              return respond(await search(data.query.trim()))
            }
            if (path === '/api/walk') return respond(await walk(data))
          }
          return respond({ message: 'Requête inconnue' }, 404)
        }
        if (dev || !['GET', 'HEAD'].includes(req.method))
          return new Response('Introuvable', { status: 404 })
        const file = resolve(dist, path === '/' ? 'index.html' : '.' + path)
        if (!file.startsWith(dist + sep) || !(await Bun.file(file).exists()))
          return new Response('Introuvable', { status: 404 })
        return new Response(Bun.file(file), {
          headers: {
            ...baseHeaders,
            'Cache-Control': path.startsWith('/assets/')
              ? 'private, max-age=31536000, immutable'
              : 'private, no-cache',
            'Content-Security-Policy':
              "default-src 'self'; connect-src 'self' https://tiles.openfreemap.org; img-src 'self' data: blob: https://tiles.openfreemap.org; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
          },
        })
      } catch (error) {
        if (error instanceof PublicError) return respond({ message: error.message }, error.status)
        return respond({ message: 'Le service ne répond pas. Réessaie dans un instant.' }, 503)
      }
    },
  })
}
if (import.meta.main) {
  const app = await serve(Number(Bun.env.PORT || 4173))
  console.log('MyTEC · ' + app.url)
}
