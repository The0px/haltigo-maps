import { describe, expect, test, spyOn } from 'bun:test'
import { api } from '../client/data'
import { acceptsOrigin, accessPolicy, routeOrigin, RequestBudget } from '../server/access'

const config = { MYTEC_MODE: 'public', MYTEC_HOST: 'mytec.example.org' }
const origin = 'https://' + config.MYTEC_HOST
const hosted = accessPolicy(config)

describe('Accès à Haltigo Maps', () => {
  test('le Mac reste accessible uniquement en local', () => {
    const local = accessPolicy({})
    expect(local.hostname).toBe('127.0.0.1')
    for (const host of ['127.0.0.1', 'localhost', 'mytec.example.org', '127.0.0.1.example.org']) {
      const target = new URL('http://' + host + ':4173/')
      expect(local.allows(target)).toBe(['127.0.0.1', 'localhost'].includes(host))
    }
    expect(accessPolicy(config, true).hostname).toBe('127.0.0.1')
  })

  test('le mode hébergé refuse de démarrer sans configuration valide', () => {
    for (const invalid of [
      { MYTEC_MODE: 'invalid' },
      { MYTEC_HOST: '' },
      { MYTEC_HOST: 'https://mytec.example.org' },
      { MYTEC_HOST: '*.example.org' },
      { MYTEC_HOST: 'mytec.example.org/path' },
    ])
      expect(() => accessPolicy({ ...config, ...invalid })).toThrow('Domaine public')
    expect(hosted.hostname).toBe('0.0.0.0')
    expect(hosted.publicOrigin).toBe(origin)
  })

  test('le domaine public accepte la carte et les API sans en-tête ou cookie', () => {
    for (const path of [
      '/',
      '/api/live',
      '/api/network',
      '/api/walk',
      '/api/push',
      '/api/android',
      '/api/scenery',
      '/plans.html',
      '/api/plans',
      '/api/passages',
      '/assets/app.js',
    ]) {
      expect(hosted.allows(new URL(path, origin))).toBe(true)
      expect(hosted.allows(new URL(path, origin + '.example.net'))).toBe(false)
    }
  })

  test('redirige uniquement la page de départ de l’ancien site et conserve son API pour les APK installés', () => {
    const current = 'https://haltigo.example.org'
    const both = accessPolicy({
      ...config,
      HALTIGO_HOST: 'haltigo.example.org',
      HALTIGO_ALIAS: 'temporary.example.org',
    })
    expect(both.publicOrigin).toBe(current)
    expect(both.legacyOrigin).toBe(origin)
    const route = (address: string, method = 'GET') => routeOrigin(both, new URL(address), method)
    expect(route('https://temporary.example.org/')?.redirect).toBe(current + '/')
    expect(route('https://temporary.example.org/api/live')).toBeUndefined()
    expect(route('https://temporary.example.org/', 'POST')).toBeUndefined()
    expect(route(origin + '/?url=https://other.example.org')?.redirect).toBe(current + '/')
    expect(route(origin + '/index.html', 'HEAD')?.redirect).toBe(current + '/')
    expect(route(origin + '/', 'POST')?.redirect).toBeUndefined()
    expect(route(origin + '/api/live')).toEqual({ origin, legacy: true, redirect: undefined })
    expect(route('http://haltigo.example.org/api/live')).toEqual({
      origin: current,
      legacy: false,
      redirect: undefined,
    })
    expect(route(current + '/')?.redirect).toBeUndefined()
    expect(route(origin + '.evil.example.org')).toBeUndefined()
    expect(route('https://other.example.org/')).toBeUndefined()
    expect(
      routeOrigin(
        accessPolicy({ MYTEC_MODE: 'public', HALTIGO_HOST: 'haltigo.example.org' }),
        new URL(origin),
        'GET',
      ),
    ).toBeUndefined()
    expect(() => accessPolicy({ ...config, HALTIGO_HOST: 'bad' })).toThrow()
    expect(() =>
      accessPolicy({ ...config, MYTEC_HOST: '*.example.org', HALTIGO_HOST: 'haltigo.example.org' }),
    ).toThrow()
  })

  test('limite les appels coûteux sans interrompre le direct ou un autre appareil', () => {
    const budget = new RequestBudget()
    for (let i = 0; i < 45; i++) expect(budget.allows('/api/search', 'a', 0)).toBe(true)
    expect(budget.allows('/api/search', 'a', 59999)).toBe(false)
    expect(budget.allows('/api/walk', 'a', 59999)).toBe(true)
    expect(budget.allows('/api/search', 'b', 59999)).toBe(true)
    expect(budget.allows('/api/live', 'a', 59999)).toBe(true)
    expect(budget.allows('/api/search', 'a', 60000)).toBe(true)
  })

  test('un incident réseau ne propose jamais une connexion au compte', async () => {
    const fetcher = spyOn(globalThis, 'fetch')
    try {
      fetcher.mockResolvedValueOnce(new Response(null, { status: 403 }))
      await expect(api('live')).rejects.toThrow('momentanément indisponible')
      expect(fetcher.mock.calls[0][1]?.redirect).toBe('manual')
      fetcher.mockResolvedValueOnce(new Response('<html>Erreur</html>', { status: 502 }))
      await expect(api('network')).rejects.toThrow('momentanément indisponible')
      fetcher.mockResolvedValueOnce(Response.json({ standard: true }))
      expect(await api('live')).toEqual({ standard: true })
    } finally {
      fetcher.mockRestore()
    }
  })

  test('les origines tierces sont refusées, même derrière le proxy HTTPS', () => {
    const from = (source: string, dev = false, site = 'same-origin') =>
      acceptsOrigin(
        new Request('http://mytec.example.org/api/walk', {
          method: 'POST',
          headers: { origin: source, 'sec-fetch-site': site },
        }),
        origin,
        dev,
      )
    expect(from(origin)).toBe(true)
    expect(from('https://other.example.org')).toBe(false)
    expect(from('http://mytec.example.org')).toBe(false)
    expect(from(origin, false, 'cross-site')).toBe(false)
    expect(from('http://localhost:5173')).toBe(false)
    expect(from('http://localhost:5173', true)).toBe(true)
    expect(from('http://localhost:5173.example.org', true)).toBe(false)
  })
})
