import { describe, expect, test } from 'bun:test'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'

const client = resolve(import.meta.dir, '../client')
const worker = await Bun.file(resolve(client, 'public/alerts.js')).text()
function startWorker() {
  const handlers: Record<string, (event: unknown) => void> = {}
  const notices: { title: string; tag: string; body: string; renotify: boolean }[] = []
  const opened: string[] = []
  const clients = {
    matchAll: async () => [] as { url: string; focus: () => void }[],
    openWindow: (url: string) => opened.push(url),
  }
  runInNewContext(worker, {
    self: {
      location: { origin: 'https://mytec.example.org' },
      addEventListener: (name: string, handler: () => void) => {
        handlers[name] = handler
      },
      registration: {
        showNotification: async (title: string, options: (typeof notices)[number]) =>
          notices.push({ ...options, title }),
      },
      clients,
    },
    URL,
    Response,
    fetch: async () => {
      throw new Error('offline')
    },
  })
  async function emit(event: string, details: Record<string, unknown>) {
    let promise: Promise<unknown> | undefined
    const take = (p: Promise<unknown>) => {
      promise = p
    }
    handlers[event]({ waitUntil: take, respondWith: take, ...details })
    return await promise
  }
  return { emit, notices, clients, opened }
}
describe('Haltigo Maps installable', () => {
  test('manifeste avec identifiant stable, mode autonome et icônes Android carrées', async () => {
    const page = await Bun.file(resolve(client, 'index.html')).text()
    expect(page).toContain('crossorigin="use-credentials"')
    expect(page).not.toContain('user-scalable=no')
    expect(page).not.toContain('maximum-scale=1')
    const manifest = await Bun.file(resolve(client, 'public/manifest.webmanifest')).json()
    expect(manifest).toMatchObject({ start_url: '/', id: '/', display: 'standalone', scope: '/' })
    for (const [purpose, size] of [
      ['any', 192],
      ['any', 512],
      ['maskable', 512],
    ] as const) {
      const icon = manifest.icons.find(
        (i: { sizes: string; purpose: string }) =>
          i.sizes === size + 'x' + size && i.purpose === purpose,
      )
      expect(icon.type).toBe('image/png')
      const data = Buffer.from(await Bun.file(client + '/public' + icon.src).bytes())
      expect(data.readUInt32BE(16)).toBe(size)
      expect(data.readUInt32BE(20)).toBe(size)
    }
  })
  test('le service worker affiche une alerte sans appel réseau et rouvre uniquement Haltigo Maps', async () => {
    const w = startWorker()
    const msg = { title: 'M2 · Fontaine', body: 'Arrivée estimée', url: 'https://other.invalid' }
    await w.emit('push', { data: { json: () => msg } })
    expect(w.notices[0]).toMatchObject({
      title: msg.title,
      body: msg.body,
      tag: 'haltigo-stop',
      renotify: true,
    })
    await w.emit('push', { data: { json: () => ({ ...msg, test: true }) } })
    expect(w.notices[1].tag).toBe('haltigo-test')
    await w.emit('push', {
      data: {
        json: () => {
          throw new Error()
        },
      },
    })
    expect(w.notices[2].title).toBe('Haltigo Maps')
    let closed = 0,
      focused = 0
    const notification = { data: msg, close: () => closed++ }
    await w.emit('notificationclick', { notification })
    w.clients.matchAll = async () => [{ url: 'https://mytec.example.org/', focus: () => focused++ }]
    await w.emit('notificationclick', { notification })
    expect(w.opened).toEqual(['/'])
    expect(closed).toBe(2)
    expect(focused).toBe(1)
  })
  test('hors connexion, aucune donnée privée n’est servie depuis un cache', async () => {
    const { emit } = startWorker()
    const request = { mode: 'navigate', url: 'https://mytec.example.org/' }
    const response = (await emit('fetch', { request })) as Response
    expect(response.status).toBe(503)
    expect(await response.text()).toContain('hors connexion')
    expect(
      await emit('fetch', { request: { ...request, url: request.url + 'api/live' } }),
    ).toBeUndefined()
  })
})
