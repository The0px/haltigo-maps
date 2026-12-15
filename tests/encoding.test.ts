import { describe, expect, test } from 'bun:test'
import { gunzipSync } from 'node:zlib'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { acceptsGzip, BundleCache, compressedJson, riderLive } from '../server/encoding'
import { feeds, morning } from './network'

const request = (encoding = 'gzip') =>
  new Request('https://haltigo.app/', { headers: { 'Accept-Encoding': encoding } })
const base = { 'Cache-Control': 'no-store' }
describe('Transferts HTTP', () => {
  test('respecte le choix explicite plutôt que la valeur par défaut', () => {
    for (const h of [
      null,
      '',
      'br, identity',
      'gzip;q=0, *;q=1',
      '*;q=0',
      'gzip;q=invalid',
      'gzip;q=1.5',
      'xgzip',
    ])
      expect(acceptsGzip(h)).toBeFalse()
    for (const h of ['br, GZIP', '*', 'br;q=1, gzip; q=0.1', '*;q=0, gzip;q=1'])
      expect(acceptsGzip(h)).toBeTrue()
  })
  test('compresse le JSON volumineux sans mettre les trajets en cache et épargne les petits messages', async () => {
    const data = {
      name: 'Bruxelles-Midi',
      departures: Array.from({ length: 80 }, (_, i) => ({ destination: 'Liège-Guillemins', minute: i })),
    }
    const wire = await compressedJson(request(), data, base)
    const plain = await compressedJson(request('identity'), data, base)
    expect(wire.headers.get('Vary')).toBe('Accept-Encoding')
    expect(wire.headers.get('Cache-Control')).toBe('no-store')
    expect(wire.headers.get('Content-Encoding')).toBe('gzip')
    expect(plain.headers.has('Content-Encoding')).toBeFalse()
    const packed = await wire.bytes(),
      text = await plain.text()
    expect(gunzipSync(packed).toString()).toBe(text)
    expect(packed.length).toBeLessThan(text.length / 2)
    expect(
      (await compressedJson(request(), { ok: true }, base)).headers.has('Content-Encoding'),
    ).toBeFalse()
  })
  test('un même fichier sert plusieurs clients et reste lisible sans gzip', async () => {
    const bundle = new BundleCache()
    const path = resolve(import.meta.dir, '../client/styles.css')
    const file = Bun.file(path)
    const [a, b] = await Promise.all([
      bundle.serve(request(), path, file, base),
      bundle.serve(request(), path, file, base),
    ])
    const first = await a.bytes(),
      second = await b.bytes()
    expect(first).toEqual(second)
    expect(a.headers.get('Content-Type')).toMatch(/^text\/css/)
    expect(await (await bundle.serve(request('identity'), path, file, base)).text()).toBe(
      gunzipSync(first).toString(),
    )
    const image = Bun.file(resolve(import.meta.dir, '../client/public/icon-192.png'))
    expect(
      (await bundle.serve(request(), image.name!, image, base)).headers.has('Content-Encoding'),
    ).toBeFalse()
  })
  test('le plan et la page compressée changent ensemble après une compilation', async () => {
    const dir = await mkdtemp(resolve(tmpdir(), 'haltigo-rebuild-'))
    try {
      const path = resolve(dir, 'index.html')
      const bundle = new BundleCache()
      for (const version of ['old', 'new-build']) {
        const html = '<html>' + version.repeat(300) + '</html>'
        await Bun.write(path, html)
        const packed = await bundle.serve(request(), path, Bun.file(path), base)
        const plain = await bundle.serve(request('identity'), path, Bun.file(path), base)
        expect(gunzipSync(await packed.bytes()).toString()).toEqual(html)
        expect(await plain.text()).toEqual(html)
      }
    } finally {
      await rm(dir, { recursive: true })
    }
  })
  test('un jeu déjà comprimé ne subit jamais de deuxième compression', async () => {
    const bundle = new BundleCache()
    const file = Bun.file(resolve(import.meta.dir, '../data/metro.json.gz'))
    const a = await bundle.dataset(request(), file, base)
    const b = await bundle.dataset(request('gzip;q=0'), file, base)
    expect(a.headers.get('Content-Encoding')).toBe('gzip')
    expect(b.headers.get('Content-Encoding')).toBeNull()
    expect(b.headers.get('Vary')).toBe('Accept-Encoding')
    const original = await file.bytes()
    expect(await a.bytes()).toEqual(original)
    expect(await b.text()).toBe(gunzipSync(original).toString())
  })
  test('conserve le rythme et le signal de pause Android sans publier le compte ni son quota', () => {
    const status = {
      revision: 'r',
      nextPollMs: 5000,
      published: morning,
      polling: {
        scope: 'vps',
        used: 33,
        limit: 1234,
        positions: 5,
        updates: 30,
        alerts: 90,
        paused: 'access',
      },
    } as const
    const data = feeds()
    const concise = { revision: 'r', nextPollMs: 5000, published: morning, polling: { paused: true } }
    expect(riderLive(status)).toEqual(concise)
    expect(riderLive({ ...status, ...data, vehicles: { ...data.vehicles, error: 'access' } })).toEqual({
      ...concise,
      vehicles: { ...data.vehicles, error: 'network' },
      updates: data.updates,
      alerts: data.alerts,
    })
  })
})
