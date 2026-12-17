import { nativeFoot } from '../shared/footGuidance'
import { isLanguage } from '../shared/i18n'
import { alignLocalMetro } from './metroPlatforms'
import { gzipSync, gunzipSync } from 'node:zlib'
import { resolve, sep } from 'node:path'
import { refresh, cachedNetwork, bundledNetwork } from './import'
import { liveReply, liveService } from './live'
import { NationalService } from './transit/service'
import { acceptsGzip, BundleCache, compressedJson, riderLive } from './encoding'
import { PushService } from './push'
import { AndroidRelease } from './androidRelease'
import { createGoogleMaps } from './googleMaps'
import { documents, documentHeaders } from './riderDocuments'
import { googleMapPolicy } from '../shared/googlePolicy'
import { Timetable } from '../shared/metro'
import { nextTrams } from '../shared/plans'
import { RideShare } from './rideShare'
import { accessPolicy, acceptsOrigin, routeOrigin, RequestBudget } from './access'
import { search, walk, PublicError } from './places'
import { nowSeconds, today } from '../shared/time'
import type { Network } from '../shared/types'

const dist = resolve(import.meta.dir, '../dist')
function prepare(bytes: Uint8Array, remember: NationalService['remember']) {
  let raw = gunzipSync(bytes)
  const network = JSON.parse(raw.toString()) as Network
  if (alignLocalMetro(network)) {
    raw = Buffer.from(JSON.stringify(network))
    bytes = gzipSync(raw)
  }
  const live = liveService(network, undefined, remember)
  let current: Timetable | undefined
  let revision = ''
  async function timetable() {
    const snapshot = await live()
    const at = nowSeconds()
    if (!current || revision !== snapshot.revision || Math.abs(current.now - at) >= 20) {
      current = new Timetable(network, snapshot, at)
      revision = snapshot.revision
    }
    return current
  }
  return { bytes, raw, network, live, timetable }
}
async function loadNetwork(remember: NationalService['remember']) {
  for (const path of [cachedNetwork, bundledNetwork]) {
    try {
      return prepare(await Bun.file(path).bytes(), remember)
    } catch {
      continue
    }
  }
  await refresh()
  return prepare(await Bun.file(cachedNetwork).bytes(), remember)
}

const baseHeaders: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy':
    'geolocation=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self)',
  'Cache-Control': 'no-store',
}
function respond(value: unknown, status = 200) {
  return Response.json(value, { status, headers: baseHeaders })
}
export async function serve(port: number, dev = false) {
  const access = accessPolicy(Bun.env, dev)
  const budget = new RequestBudget()
  const rideShare = new RideShare()
  setInterval(() => rideShare.expire(nowSeconds()), 5000).unref()
  const googleMaps = createGoogleMaps(Bun.env, access.publicOrigin)
  const android = new AndroidRelease(resolve(import.meta.dir, '../.cache/android-version'))
  const bundle = new BundleCache()
  let state: ReturnType<typeof prepare>
  const transit = new NationalService(
    (map) => (map ? state.live.map() : state.live()),
    async (path, published) => {
      await refresh(path, published)
      const next = await loadNetwork(transit.remember)
      if (next.network.published >= state.network.published) state = next
    },
  )
  state = await loadNetwork(transit.remember)
  const automatic = access.publicOrigin || Bun.env.HALTIGO_REFRESH === '1'
  let checking = false,
    lastCheck = 0
  async function sync() {
    if (automatic) return transit.sync()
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
        const newer = await loadNetwork(transit.remember)
        if (newer.network.published >= state.network.published) state = newer
      }
    } catch {
      console.warn('Actualisation des horaires indisponible. Dernière version locale conservée.')
    } finally {
      checking = false
    }
  }
  void sync()
  if (automatic) setInterval(() => void sync(), 600000).unref()
  let push: PushService | undefined
  try {
    const alerts = new PushService(
      resolve(import.meta.dir, '../.cache/push.sqlite'),
      access.publicOrigin ?? 'https://haltigo.app',
      async () => {
        const snapshot = state
        return new Timetable(snapshot.network, await snapshot.live(), nowSeconds())
      },
    )
    push = alerts
    setInterval(() => {
      void alerts.tick().catch(() => console.warn('Actualisation des notifications indisponible.'))
    }, 2500).unref()
  } catch {
    console.warn('Notifications à distance indisponibles. Vérifie le volume de données.')
  }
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
      const route = routeOrigin(access, url, req.method)
      if (!route) return respond({ message: 'Accès refusé.' }, 403)
      if (route.redirect)
        return new Response(null, { status: 308, headers: { ...baseHeaders, Location: route.redirect } })
      try {
        if (path.startsWith('/api/')) {
          if (!acceptsOrigin(req, route.origin, dev))
            return respond({ message: 'Origine non autorisée' }, 403)
          if (path === '/api/android' && req.method === 'GET')
            return respond(android.forOrigin(route.legacy))
          if (
            access.publicOrigin &&
            !route.legacy &&
            req.method === 'POST' &&
            path.startsWith('/api/android/')
          ) {
            const accepted = await android.announce(
              path.slice('/api/android/'.length),
              req.headers.get('authorization'),
            )
            return new Response(null, { status: accepted ? 204 : 403, headers: baseHeaders })
          }
          if ((path === '/api/push/key' || path === '/api/push') && !push)
            return respond({ message: 'Notifications à distance indisponibles.' }, 503)
          if (req.method === 'GET') {
            if (path === '/api/push/key') return respond({ publicKey: push!.publicKey })
            void sync()
            if (path === '/api/scenery' || path === '/api/foot') {
              const source = path === '/api/foot' ? 'foot' : 'scenery'
              const file = Bun.file(resolve(import.meta.dir, '../data/' + source + '.json.gz'))
              return await bundle.dataset(req, file, baseHeaders)
            }
            if (path === '/api/network') {
              const gzip = acceptsGzip(req.headers.get('accept-encoding'))
              const r = new Response(gzip ? new Uint8Array(state.bytes) : state.raw, {
                headers: {
                  ...baseHeaders,
                  'Content-Type': 'application/json',
                  Vary: 'Accept-Encoding',
                  'Cache-Control': 'private, max-age=60',
                },
              })
              if (gzip) r.headers.set('Content-Encoding', 'gzip')
              return r
            }
            if (path === '/api/live')
              return await compressedJson(
                req,
                riderLive(liveReply(await state.live(), url.searchParams.get('revision'))),
                baseHeaders,
              )
          }
          if (req.method === 'POST' && req.headers.get('content-type')?.startsWith('application/json')) {
            if (access.publicOrigin) {
              const address =
                req.headers.get('cf-connecting-ip') || server.requestIP(req)?.address || 'unknown'
              if (!budget.allows(path, address))
                return respond({ message: 'Trop de demandes. Réessaie dans une minute.' }, 429)
            }
            const data = await req.json().catch(() => null)
            if (!data) throw new PublicError('Requête vide.')
            if (path === '/api/ride-share') {
              if (
                url.search ||
                (access.publicOrigin &&
                  (route.origin !== access.publicOrigin ||
                    req.headers.get('origin') !== access.publicOrigin))
              )
                return respond({}, 403)
              const answer = rideShare.exchange(data, nowSeconds())
              return respond(answer.body, answer.status)
            }
            if (path === '/api/transit') {
              if (
                access.publicOrigin &&
                data.action === 'plan' &&
                !budget.allows(
                  '/api/transit/plan',
                  req.headers.get('cf-connecting-ip') || server.requestIP(req)?.address || 'unknown',
                )
              )
                return respond({ message: 'Trop de demandes. Réessaie dans une minute.' }, 429)
              return await compressedJson(req, await transit.handle(data), baseHeaders)
            }
            if (path === '/api/push') return respond(await push!.handle(data))
            if (path === '/api/passages') {
              const snapshot = state
              const id = data.station
              if (typeof id !== 'string' || !Object.hasOwn(snapshot.network.stations, id))
                throw new PublicError('Arrêt inconnu.')
              const station = snapshot.network.stations[id]
              if (data.line !== undefined && !station.lines.includes(data.line))
                throw new PublicError('Cette ligne ne dessert pas cet arrêt.')
              const tt = await snapshot.timetable()
              return respond({ passages: nextTrams(tt, station, nowSeconds(), data.line) })
            }
            const sameSite =
              !access.publicOrigin ||
              (route.origin === access.publicOrigin && req.headers.get('origin') === access.publicOrigin)
            const maps = sameSite ? googleMaps : undefined
            if (path === '/api/google-map') return respond(maps?.open() ?? {})
            if (path === '/api/google-search') return respond(maps?.search() ?? { allowed: false })
            if (path === '/api/search') {
              if (
                typeof data.query !== 'string' ||
                data.query.trim().length < 3 ||
                data.query.length > 175
              )
                throw new PublicError('Précise ton adresse.')
              return respond(await search(data.query.trim()))
            }
            if (path === '/api/walk') {
              const lang = isLanguage(data.language) ? data.language : 'fr'
              const route = await walk(data, data.googleMaps === true ? maps : undefined, lang)
              if (data.native === true && !Array.isArray(route)) {
                const foot = nativeFoot(route, lang)
                return respond({ ...foot, distance: route.distance, source: route.source })
              }
              return respond(route)
            }
          }
          return respond({ message: 'Requête inconnue' }, 404)
        }
        if (dev || !['GET', 'HEAD'].includes(req.method))
          return new Response('Introuvable', { status: 404 })
        const file = resolve(dist, path === '/' ? 'index.html' : '.' + path)
        if (!file.startsWith(dist + sep) || !(await Bun.file(file).exists()))
          return new Response('Introuvable', { status: 404 })
        return await bundle.serve(req, file, Bun.file(file), {
          ...baseHeaders,
          ...(path.endsWith('.webmanifest') ? { 'Content-Type': 'application/manifest+json' } : {}),
          'Cache-Control': path.startsWith('/assets/')
            ? 'private, max-age=31536000, immutable'
            : 'private, no-cache',
          'Content-Security-Policy':
            "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://tiles.openfreemap.org; img-src 'self' data: blob: https://tiles.openfreemap.org; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors " +
            (path === '/plans.html' ? "'self'" : "'none'"),
          ...(documents.has(path) ? documentHeaders : {}),
          ...(path === '/google.html'
            ? {
                'Content-Security-Policy': googleMapPolicy,
                'Referrer-Policy': 'strict-origin',
                'Permissions-Policy':
                  'geolocation=(), accelerometer=(), gyroscope=(), magnetometer=(), microphone=(), camera=()',
              }
            : {}),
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
  console.log('Haltigo Maps · ' + app.url)
}
