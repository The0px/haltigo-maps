// Vite injects only the URLs emitted by this build. Development and older
// browsers without Cache Storage keep the push and recovery handlers.
const build = self.__HALTIGO
const shellPrefix = 'mytec-shell-'
const shell = shellPrefix + build?.version
const publicData = 'mytec-network-v1'
const files = new Set(build?.files)
const core = new Set(build?.core ?? build?.files)
const optional = [...files].filter((file) => !core.has(file))
const timetable = '/api/network'
const streets = '/api/' + build?.offlineFiles.streets
const paths = '/api/' + build?.offlineFiles.paths
const bound = !!build && !!self.caches

async function install() {
  if (bound) {
    // Put the entry page last. An interrupted update must leave the working
    // shell intact. Refuse login pages and mixed revisions during a deploy.
    const cache = await self.caches.open(shell)
    const page = await fetch('/', { cache: 'no-store', redirect: 'error' })
    if (
      !page.ok ||
      !page.headers.get('content-type')?.includes('text/html') ||
      !(await page.clone().text()).includes(build.entry)
    )
      throw Error('Version incomplète')
    await cache.addAll(
      [...core].map((url) => new Request(new URL(url, self.location.origin), { redirect: 'error' })),
    )
    await cache.put('/', page)
  }
  await self.skipWaiting()
}
self.addEventListener('install', (event) => event.waitUntil(install()))

self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      if (bound) {
        const keys = await self.caches.keys()
        await Promise.all(
          keys.filter((k) => k.startsWith(shellPrefix) && k !== shell).map((k) => self.caches.delete(k)),
        )
      }
      await self.clients.claim()
    })(),
  ),
)

async function read(cache, key) {
  if (!bound) return
  try {
    return await (await self.caches.open(cache)).match(key)
  } catch {
    return
  }
}

// Only immutable assets named in the current build may enter this cache.
// Never store a login page or an incomplete download as executable code.
const transfers = new Map()
async function asset(path) {
  const cached = await read(shell, path)
  if (cached) return cached
  let task = transfers.get(path)
  if (!task) {
    task = (async () => {
      const response = await fetch(
        new Request(new URL(path, self.location.origin), { redirect: 'error' }),
      )
      const type = response.headers.get('content-type') ?? ''
      if (response.status === 200 && !response.redirected && /javascript/i.test(type)) {
        try {
          await (await self.caches.open(shell)).put(path, response.clone())
        } catch {
          /* A full cache must not break an online journey. */
        }
      }
      return response
    })().finally(() => transfers.delete(path))
    transfers.set(path, task)
  }
  return (await task).clone()
}

function language(preferred) {
  const choices = [preferred, ...(self.navigator?.languages ?? [])]
  return (
    choices
      .map((tag) => tag?.split?.(/[-_]/)[0]?.toLowerCase())
      .find((id) => ['fr', 'nl', 'de', 'en'].includes(id)) ?? 'fr'
  )
}
function disconnected() {
  const code = language()
  const labels = build?.recovery?.[code]
  const title = labels?.title ?? 'Haltigo Maps hors connexion'
  return new Response(
    `<!doctype html><html lang="${code}-BE"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title><style>
    body{margin:0;display:grid;place-items:center;min-height:100dvh;color:#17191e;font:16px/1.5 system-ui;text-align:center}
    main{max-width:23em;padding:1.5em}h1{font-size:24px;letter-spacing:-.04em}
    a{display:inline-block;background:#ffce28;color:inherit;text-decoration:none;padding:12px 26px;border-radius:16px;font-weight:650}
    </style><main><h1>${title}</h1><p>${labels?.body ?? 'Reconnecte-toi à Internet pour retrouver le direct et les alertes.'}</p><a href="/">${labels?.retry ?? 'Réessayer'}</a></main></html>`,
    {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    },
  )
}

async function navigate(request) {
  const cached = await read(shell, '/')
  if (cached && self.navigator?.onLine === false) return cached
  let timer
  try {
    const remote = fetch(request)
    const response = cached
      ? await Promise.race([
          remote,
          new Promise((resolve) => {
            timer = setTimeout(() => resolve(cached), 1100)
          }),
        ])
      : await remote
    return response.status >= 500 && cached ? cached : response
  } catch {
    return cached ?? disconnected()
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

// Only the public timetable and the two public street extracts are eligible.
// Keep their keys and shapes bounded, even with repeated timetable revisions.
const pending = new Map()

async function published(response) {
  if (!response) return 0
  try {
    return (await response.json()).published || 0
  } catch {
    return 0
  }
}

async function download(key, minimum) {
  const url = minimum ? key + '?published=' + minimum : key
  const response = await fetch(url, {
    redirect: 'error',
    cache: minimum ? 'no-store' : 'default',
    signal: AbortSignal.timeout(key === paths ? 60000 : 14000),
  })
  if (
    !response.ok ||
    response.redirected ||
    !response.headers.get('content-type')?.includes('application/json')
  )
    return
  const data = await response.clone().json()
  if (key === timetable) {
    if (
      !Number.isSafeInteger(data.published) ||
      !data.calendar ||
      !data.stations ||
      !Array.isArray(data.trips) ||
      data.published < minimum ||
      data.published < (await published(await read(publicData, key)))
    )
      return
  } else if (key === paths) {
    if (!Array.isArray(data.nodes) || !Array.isArray(data.ways) || data.bounds?.length !== 4) return
  } else if (!Array.isArray(data.features) || !Array.isArray(data.origin) || !Array.isArray(data.scale))
    return
  try {
    await (await self.caches.open(publicData)).put(key, response.clone())
  } catch {
    /* Storage pressure must not block a valid online response. */
  }
  return response
}

async function update(key, minimum = 0) {
  const active = pending.get(key)
  if (active) {
    const previous = await active.task
    if (minimum <= active.minimum) return previous?.clone()
    if ((await published(previous?.clone())) >= minimum) return previous.clone()
    return update(key, minimum)
  }
  const task = download(key, minimum)
    .catch(() => undefined)
    .finally(() => pending.delete(key))
  pending.set(key, { task, minimum })
  return (await task)?.clone()
}

async function publicResponse(key, minimum) {
  const cached = await read(publicData, key)
  if (cached && (!minimum || (await published(cached.clone())) >= minimum)) return cached
  return (
    (await update(key, minimum)) ??
    Response.json({ message: 'Données indisponibles pour le moment.' }, { status: 503 })
  )
}

// Warm the public plan after startup so a visitor can reopen it even when
// Standard was used on the first visit and the local scenery was never drawn.
self.addEventListener('message', (event) => {
  if (!bound || event.origin !== self.location.origin) return
  const manual = event.data === 'prepare-footpaths'
  const minimal = event.data === 'prepare-rail-data'
  if (!manual && !minimal && event.data !== 'prepare-public-data') return
  event.waitUntil(
    (async () => {
      const connection = self.navigator?.connection
      const limited =
        connection?.saveData ||
        connection?.type === 'cellular' ||
        ['slow-2g', '2g', '3g'].includes(connection?.effectiveType)
      const full = manual || (!minimal && !limited)
      const needed = full ? [timetable, streets, paths] : minimal ? [timetable] : [timetable, streets]
      for (const key of needed) {
        if (self.navigator?.onLine === false) break
        const cached = await read(publicData, key)
        const age = Date.now() - Date.parse(cached?.headers.get('date') ?? '')
        if (!cached || (key === timetable && age > 6 * 3600000)) await update(key)
      }
      // Warm optional features sequentially, avoiding a burst of connections
      // competing with live directions. Manual preparation works on mobile data.
      if (full)
        for (const path of optional) {
          if (self.navigator?.onLine === false) break
          await asset(path).catch(() => undefined)
        }
      const ready = (
        await Promise.all([
          ...[timetable, streets, paths].map((k) => read(publicData, k)),
          ...optional.map((k) => read(shell, k)),
        ])
      ).every(Boolean)
      event.source?.postMessage({ type: 'public-data-ready', ready })
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method && request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || request.headers?.has('range')) return
  const path = url.pathname
  if (request.mode === 'navigate' && path === '/') {
    event.respondWith(navigate(request))
    return
  }
  if (!bound) return
  if (!url.search && files.has(path)) {
    event.respondWith(asset(path))
    return
  }
  if (path === timetable && /^(?:\?published=\d{1,12})?$/.test(url.search)) {
    event.respondWith(publicResponse(timetable, Number(url.searchParams.get('published'))))
  } else if ([streets, paths].includes(path + url.search)) {
    event.respondWith(publicResponse(path + url.search, 0))
  }
})

// The encrypted push contains the complete message. No open tab, GPS reading or
// API call is needed when Android wakes this worker.
self.addEventListener('push', (event) => {
  let payload
  try {
    payload = event.data?.json()
  } catch {
    /* use a visible fallback */
  }
  const test = payload?.test === true
  const code = language(payload?.language)
  event.waitUntil(
    self.registration.showNotification(payload?.title || 'Haltigo Maps', {
      body:
        payload?.body ||
        build?.recovery?.[code]?.trip ||
        'Ouvre Haltigo Maps pour consulter ton trajet.',
      icon: '/icon-192.png',
      badge: '/badge.png',
      tag: test ? 'haltigo-test' : 'haltigo-stop',
      renotify: true,
      lang: code + '-BE',
      vibrate: payload?.arrival ? [300, 150, 300] : [160],
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const opened = clients.find((client) => new URL(client.url).origin === self.location.origin)
      return opened ? opened.focus() : self.clients.openWindow('/')
    }),
  )
})
