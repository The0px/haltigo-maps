import { describe, expect, test } from 'bun:test'
import { runInNewContext } from 'node:vm'
const script = await Bun.file(new URL('../client/public/alerts.js', import.meta.url)).text()
const origin = 'https://mytec.example.org'
const entry = '/assets/index-abc.js',
  timetable = '/api/network',
  scenery = '/api/scenery?v=7'
const files = [entry, '/haltigo.svg', '/assets/localSdk-cde.js']
const current = 'mytec-shell-abc',
  previous = 'mytec-shell-old'
function server(optional: string[] = []) {
  const caches = new Map<string, Map<string, Response>>([
    [previous, new Map()],
    ['other', new Map()],
  ])
  const handlers: Record<string, (ev: unknown) => void> = {}
  const requests: string[] = []
  const state = {
    onLine: true,
    revision: 12,
    canWrite: true,
    activated: false,
    installed: false,
    html: entry,
    invalid: false,
    slow: false,
    connection: { saveData: false },
  }
  const path = (url: Request | string) =>
    typeof url === 'string' ? url : new URL(url.url).pathname + new URL(url.url).search
  async function load(url: Request | string) {
    const key = path(url)
    requests.push(key)
    if (!state.onLine) throw Error('offline')
    if (state.slow && key === '/') return new Promise<Response>(() => {})
    if (key === '/' || state.invalid)
      return new Response('<script src="' + state.html + '"></script>', {
        headers: { 'Content-Type': 'text/html' },
      })
    if (key.startsWith(timetable))
      return Response.json({ published: state.revision, calendar: {}, stations: {}, trips: [] })
    if (key === '/api/foot?v=1') return Response.json({ bounds: [1, 2, 3, 4], nodes: [], ways: [] })
    if (key === scenery) return Response.json({ features: [], origin: [], scale: [] })
    return new Response(key, {
      headers: { 'Content-Type': key.endsWith('.js') ? 'text/javascript' : 'image/svg+xml' },
    })
  }
  const storage = {
    keys: async () => [...caches.keys()],
    delete: async (key: string) => caches.delete(key),
    async open(name: string) {
      const bag = caches.get(name) ?? new Map<string, Response>()
      caches.set(name, bag)
      return {
        match: async (key: string) => bag.get(key)?.clone(),
        put: async (key: string, response: Response) => {
          if (!state.canWrite) throw Error('Full')
          bag.set(key, response.clone())
        },
        addAll: async (urls: Request[]) => {
          for (const url of urls) bag.set(path(url), await load(url))
        },
      }
    },
  }
  runInNewContext(script, {
    self: {
      __HALTIGO: {
        entry,
        files: [...files, ...optional],
        core: files,
        version: 'abc',
        offlineFiles: { streets: 'scenery?v=7', paths: 'foot?v=1' },
      },
      caches: storage,
      location: { origin },
      navigator: state,
      clients: {
        claim() {
          state.activated = true
        },
      },
      skipWaiting() {
        state.installed = true
      },
      addEventListener(key: string, handler: () => void) {
        handlers[key] = handler
      },
    },
    fetch: load,
    URL,
    Request,
    Response,
    AbortSignal,
    clearTimeout,
    setTimeout: (fn: () => void) => setTimeout(fn, 1),
  })
  async function send(event: string, details: Record<string, unknown> = {}) {
    let result: Promise<Response> | undefined
    const keep = (promise: Promise<Response>) => {
      result = promise
    }
    handlers[event]({ waitUntil: keep, respondWith: keep, ...details })
    return await result
  }
  const fetch = (path: string, method = 'GET', headers: Record<string, string> = {}) =>
    send('fetch', {
      request: {
        method,
        mode: path === '/' ? 'navigate' : 'cors',
        url: new URL(path, origin).href,
        headers: new Headers(headers),
      },
    })
  const warm = () => send('message', { origin, data: 'prepare-public-data' })
  return { state, requests, caches, fetch, send, warm }
}

describe('Cache public Haltigo Maps', () => {
  test('après une visite, la page, les modules locaux et les données publiques sont disponibles sans réseau', async () => {
    const s = server()
    await s.send('install')
    expect(s.state.installed).toBe(true)
    expect(s.caches.has(previous)).toBe(true)
    await s.send('activate')
    expect(s.state.activated).toBe(true)
    expect(s.caches.has(previous)).toBe(false)
    expect(s.caches.has('other')).toBe(true)
    expect(s.caches.get(current)?.size).toBe(files.length + 1)
    await s.warm()
    s.state.onLine = false
    s.requests.length = 0
    expect(await (await s.fetch('/'))?.text()).toContain(entry)
    for (const asset of files) expect(await (await s.fetch(asset))?.text()).toBe(asset)
    expect((await (await s.fetch(timetable))?.json()).published).toBe(12)
    expect((await (await s.fetch(scenery))?.json()).features).toEqual([])
    expect((await (await s.fetch('/api/foot?v=1'))?.json()).ways).toEqual([])
    expect(s.requests).toEqual([])
  })
  test('la vue Belgique évite le graphe piéton et les modules 3D locaux au démarrage', async () => {
    const extra = '/assets/cabin-abcd.js'
    const s = server([extra])
    await s.send('install')
    await s.send('message', { origin, data: 'prepare-rail-data' })
    expect(s.requests).not.toContain(extra)
    expect(s.requests).not.toContain('/api/foot?v=1')
    expect(s.requests).not.toContain(scenery)
    expect(s.requests).toContain(timetable)
    expect(await (await s.fetch(extra))!.text()).toBe(extra)
    s.state.onLine = false
    expect(await (await s.fetch(extra))!.text()).toBe(extra)
    expect(s.requests.filter((v) => v === extra)).toHaveLength(1)
  })
  test('préparation manuelle des modules de voyage et rejet des pages HTML substituées', async () => {
    const extra = '/assets/cabin-abcd.js'
    const s = server([extra])
    await s.send('install')
    s.state.invalid = true
    await s.fetch(extra)
    expect(s.caches.get(current)?.has(extra)).toBeFalse()
    s.state.invalid = false
    await s.send('message', { origin, data: 'prepare-footpaths' })
    expect(s.caches.get(current)?.has(extra)).toBeTrue()
  })
  test('l’économiseur de données diffère le téléchargement piéton jusqu’à une demande explicite', async () => {
    const s = server()
    s.state.connection.saveData = true
    await s.warm()
    expect(s.requests).toEqual([timetable, scenery])
    let ready = false
    await s.send('message', {
      origin,
      data: 'prepare-footpaths',
      source: {
        postMessage: (message: { ready: boolean }) => {
          ready = message.ready
        },
      },
    })
    expect(s.requests).toEqual([timetable, scenery, '/api/foot?v=1'])
    expect(ready).toBe(true)
  })
  test('un réseau lent ou une nouvelle version incomplète laissent le cache fonctionnel', async () => {
    const s = server()
    s.state.html = 'stale'
    await expect(s.send('install')).rejects.toThrow()
    expect(s.caches.has(previous)).toBe(true)
    expect(s.state.installed).toBe(false)
    s.state.html = entry
    await s.send('install')
    s.state.slow = true
    expect(await (await s.fetch('/'))?.text()).toContain(entry)
  })
  test('pas de cache du direct, de la position, de la recherche, des jetons ou des fonds tiers', async () => {
    const s = server()
    for (const key of [
      '/api/live?revision=7',
      '/api/push',
      '/api/walk',
      '/api/search',
      '/api/google-map',
      '/api/google-search',
      '/google.html',
      '/plans.html',
      '/api/android',
      timetable + '?unexpected=1',
      scenery + '&extra',
      entry + '?other',
      '/assets/anything.js',
      'https://maps.googleapis.com' + entry,
      'https://maps.gstatic.com' + entry,
      'https://other.invalid/api/network',
      'https://tiles.openfreemap.org/planet',
    ]) {
      expect(await s.fetch(key)).toBeUndefined()
    }
    await s.send('message', { origin: 'https://other.invalid', data: 'prepare-public-data' })
    expect(await s.fetch(entry, 'GET', { Range: 'bytes=0-4' })).toBeUndefined()
    expect(await s.fetch(timetable, 'POST')).toBeUndefined()
    expect(s.requests).toHaveLength(0)
  })
  test('deux onglets partagent un téléchargement et ne remplacent jamais une version récente par une ancienne', async () => {
    const s = server()
    const pair = await Promise.all([s.fetch(timetable), s.fetch(timetable)])
    for (const response of pair) expect((await response?.json()).published).toBe(12)
    expect(s.requests).toHaveLength(1)
    s.state.revision = 13
    expect((await (await s.fetch(timetable + '?published=13'))?.json()).published).toBe(13)
    s.state.revision = 11
    expect((await s.fetch(timetable + '?published=14'))?.status).toBe(503)
    s.state.invalid = true
    expect((await s.fetch(timetable + '?published=15'))?.status).toBe(503)
    s.state.onLine = false
    expect((await (await s.fetch(timetable))?.json()).published).toBe(13)
    expect((await (await s.fetch(timetable + '?published=12'))?.json()).published).toBe(13)
    expect(s.caches.get('mytec-network-v1')?.size).toBe(1)
  })
  test('le refus de stockage laisse les horaires consultables en ligne sans requête en double', async () => {
    const s = server()
    s.state.canWrite = false
    expect((await (await s.fetch(timetable))?.json()).published).toBe(12)
    expect(s.requests).toEqual([timetable])
  })
})
