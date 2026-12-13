import { describe, expect, test, spyOn } from 'bun:test'
import { api } from '../client/data'
import { generateKeyPair, SignJWT } from 'jose'
import { acceptsOrigin, accessPolicy } from '../server/access'

const config = {
  MYTEC_MODE: 'access',
  MYTEC_HOST: 'mytec.example.org',
  CF_ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com',
  CF_ACCESS_AUD: 'ab'.repeat(32),
}
const origin = 'https://' + config.MYTEC_HOST
const url = new URL('/api/live', origin)
const { privateKey, publicKey } = await generateKeyPair('RS256')
const hosted = accessPolicy(config, false, async () => publicKey)
const now = Math.floor(Date.now() / 1000)
const claims = {
  iss: 'https://' + config.CF_ACCESS_TEAM_DOMAIN,
  aud: config.CF_ACCESS_AUD,
  exp: now + 300,
}

function token(payload: Partial<typeof claims> = {}, key = privateKey) {
  return new SignJWT({ ...claims, ...payload }).setProtectedHeader({ alg: 'RS256' }).sign(key)
}
function allowed(jwt: string, target = url) {
  const request = new Request(target, { headers: { 'cf-access-jwt-assertion': jwt } })
  return hosted.allows(request, target)
}

describe('Accès à MyTEC', () => {
  test('le Mac reste accessible uniquement en local', () => {
    const local = accessPolicy({})
    expect(local.hostname).toBe('127.0.0.1')
    for (const host of ['127.0.0.1', 'localhost', 'mytec.example.org', '127.0.0.1.example.org']) {
      const target = new URL('http://' + host + ':4173/')
      expect(local.allows(new Request(target), target)).toBe(['127.0.0.1', 'localhost'].includes(host))
    }
    expect(accessPolicy(config, true).hostname).toBe('127.0.0.1')
  })

  test('le mode hébergé refuse de démarrer sans configuration valide', () => {
    for (const invalid of [
      { MYTEC_MODE: 'public' },
      { MYTEC_HOST: '' },
      { MYTEC_HOST: 'https://mytec.example.org' },
      { CF_ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com.attacker.test' },
      { CF_ACCESS_TEAM_DOMAIN: '' },
      { CF_ACCESS_AUD: '' },
      { CF_ACCESS_AUD: 'wrong' },
    ])
      expect(() => accessPolicy({ ...config, ...invalid })).toThrow('Cloudflare Access')
    expect(hosted.hostname).toBe('0.0.0.0')
    expect(hosted.publicOrigin).toBe(origin)
  })

  test('le serveur vérifie la signature, le domaine, la date et l’application', async () => {
    const valid = await token()
    expect(await allowed(valid)).toBe(true)
    expect(await allowed(valid, new URL('https://other.example.org/'))).toBe(false)
    expect(await allowed(await token({ aud: 'cd'.repeat(32) }))).toBe(false)
    expect(await allowed(await token({ iss: 'https://other.cloudflareaccess.com' }))).toBe(false)
    expect(await allowed(await token({ exp: now - 1 }))).toBe(false)
    expect(await allowed(await token({ exp: undefined }))).toBe(false)
    const other = await generateKeyPair('RS256')
    expect(await allowed(await token({}, other.privateKey))).toBe(false)
  })

  test('les en-têtes seuls ne donnent accès ni à la carte ni aux données', async () => {
    for (const path of [
      '/',
      '/assets/map.js',
      '/api/network',
      '/api/live',
      '/api/walk',
      '/api/push',
      '/api/push/key',
      '/api/scenery',
      '/alerts.js',
      '/manifest.webmanifest',
    ]) {
      const target = new URL(path, origin)
      const request = new Request(target, {
        headers: {
          'cf-access-authenticated-user-email': 'user@example.org',
          'x-forwarded-host': config.MYTEC_HOST,
        },
      })
      expect(await hosted.allows(request, target)).toBe(false)
      expect(await allowed('incorrect', target)).toBe(false)
    }
  })

  test('le navigateur distingue une session expirée d’une indisponibilité', async () => {
    const fetcher = spyOn(globalThis, 'fetch')
    try {
      fetcher.mockResolvedValueOnce(new Response(null, { status: 403 }))
      await expect(api('live')).rejects.toThrow('Reconnecte-toi')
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
