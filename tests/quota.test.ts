import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmdirSync, statSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TecQuota } from '../server/quota'
import { retryDelay, tecClient } from '../server/bmc'

const day = 86_400_000

describe('Budget commun aux flux du TEC', () => {
  test('le VPS et le Mac réservent une marge sur la même clé, y compris au premier démarrage', () => {
    let now = 0
    const hosted = new TecQuota(':memory:', 'vps', () => now)
    const local = new TecQuota(':memory:', 'local', () => now)
    expect(hosted.status().limit + local.status().limit).toBe(7750)
    expect(hosted.status().positions).toBe(5)
    expect(local.status().positions).toBe(5)
    now = day
    expect(hosted.status().limit).toBe(8500)
    expect(local.status().limit).toBe(2500)
    expect(hosted.status().limit + local.status().limit).toBeLessThan(12_000)
    hosted.close()
    local.close()
  })

  test('les processus partagent la limite par minute et le compteur après redémarrage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mytec-budget-'))
    const path = join(dir, 'tec.sqlite')
    let now = 100
    const open = () => new TecQuota(path, 'local', () => now)
    const a = open(),
      b = open()
    for (let i = 0; i < 30; i++) expect((i % 2 ? a : b).reserve(false)).toBeUndefined()
    expect(a.reserve(true)).toEqual({ status: 429, until: 60100 })
    expect(b.status().used).toBe(30)
    a.close()
    b.close()
    const c = open()
    try {
      expect(statSync(path).mode & 0o777).toBe(0o600)
      now += 59_999
      expect(c.reserve(false)?.until).toBe(60100)
      now++
      expect(c.reserve(false)).toBeUndefined()
      now = day + 99
      expect(c.status().used).toBe(31)
      expect(c.status().limit).toBe(1750)
      now++
      expect(c.status().used).toBe(1)
      expect(c.status().limit).toBe(2500)
    } finally {
      c.close()
      unlinkSync(path)
      rmdirSync(dir)
    }
  })

  test('ralentit, garde quatre places pour le GTFS, bloque puis reprend après 24 h glissantes', () => {
    let now = 0
    const ledger = new TecQuota(':memory:', 'vps', () => now)
    now = day
    const fill = (n: number) => {
      for (let i = 0; i < n; i++) {
        if (ledger.reserve(false)) throw Error('Appel bloqué trop tôt')
        now += 2000
      }
    }
    fill(4999)
    expect(ledger.status().positions).toBe(5)
    fill(1)
    expect(ledger.status().positions).toBe(15)
    fill(1000)
    expect(ledger.status().positions).toBe(40)
    fill(2496)
    expect(ledger.status().paused).toBe('quota')
    expect(ledger.reserve(false)).toEqual({ status: 429, until: day * 2 })
    for (let i = 0; i < 4; i++) expect(ledger.reserve(true)).toBeUndefined()
    expect(ledger.reserve(true)).toEqual({ status: 429, until: day * 2 })
    expect(ledger.reserve(false)?.until).toBe(day * 2 + 8000)
    expect(ledger.status().used).toBe(8500)
    now = day * 2 + 8000
    expect(ledger.reserve(false)).toBeUndefined()
    now += day
    expect(ledger.status().positions).toBe(5)
    expect(ledger.status().used).toBe(0)
    ledger.close()
  })

  test('les erreurs, les 304, les imports et les quatre ressources utilisent le même compteur', async () => {
    let now = 0
    const ledger = new TecQuota(':memory:', 'local', () => now)
    const calls: string[] = []
    const source = tecClient(
      () => ledger,
      'test',
      async (url, opts) => {
        const headers = new Headers(opts.headers)
        expect(headers.get('bmc-partner-key')).toBe('test')
        expect(url).not.toContain('discovery')
        calls.push(url)
        if (calls.length === 1) throw Error('Réseau')
        if (calls.length === 2) {
          expect(headers.get('if-none-match')).toBe('"ancien"')
          return new Response(null, { status: 304 })
        }
        return new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
      },
      () => now,
    )
    await expect(source.request('vehicle-position')).rejects.toThrow('Réseau')
    expect((await source.request('static', '"ancien"')).status).toBe(304)
    expect((await source.request('trip-update')).status).toBe(429)
    now += 119_000
    const blocked = await source.request('alert')
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get('retry-after')).toBe('1')
    expect(calls).toHaveLength(3)
    expect(source.status().used).toBe(3)
    expect(source.status().paused).toBe('quota')
    now += 1_000
    expect(source.status().paused).toBeUndefined()
    await source.request('alert')
    expect(source.status().used).toBe(4)
    ledger.close()
  })

  test('une clé refusée bloque aussi les autres flux, même après réouverture', async () => {
    let now = 0
    const dir = mkdtempSync(join(tmpdir(), 'mytec-pause-'))
    const path = join(dir, 'tec.sqlite')
    let ledger = new TecQuota(path, 'vps', () => now)
    const source = tecClient(
      () => ledger,
      'test',
      async () => new Response(null, { status: 401 }),
      () => now,
    )
    try {
      expect((await source.request('vehicle-position')).status).toBe(401)
      ledger.close()
      ledger = new TecQuota(path, 'vps', () => now)
      now = 899999
      expect((await source.request('static')).status).toBe(403)
      expect(ledger.status().paused).toBe('access')
      expect(ledger.status().used).toBe(1)
      now++
      expect(ledger.status().paused).toBeUndefined()
    } finally {
      ledger.close()
      unlinkSync(path)
      rmdirSync(dir)
    }
  })

  test('retry-after accepte une date HTTP ou des secondes avec une pause par défaut', () => {
    const response = (value: string) =>
      new Response(null, { status: 429, headers: { 'Retry-After': value } })
    expect(
      retryDelay(response('Wed, 21 Oct 2015 07:28:00 GMT'), Date.parse('2015-10-21T07:27:12Z')),
    ).toBe(48000)
    expect(retryDelay(response('35'), 123)).toBe(35000)
    expect(retryDelay(response('invalide'), 123)).toBe(900000)
  })

  test('aucun envoi sans compteur et aucune accélération anonyme', async () => {
    let sent = 0
    const broken = tecClient(
      () => {
        throw Error('Volume indisponible')
      },
      'test',
      async () => {
        sent++
        return new Response()
      },
    )
    await expect(broken.request('static')).rejects.toThrow('Volume indisponible')
    expect(sent).toBe(0)
    let now = 0
    const ledger = new TecQuota(':memory:', 'anonymous', () => now)
    const source = tecClient(
      () => ledger,
      undefined,
      async (url, init) => {
        expect(url).toContain('discovery')
        expect(new Headers(init.headers).has('bmc-partner-key')).toBeFalse()
        sent++
        return new Response()
      },
      () => now,
    )
    expect(source.status().positions).toBe(2400)
    for (let i = 0; i < 110; i++) {
      await source.request('vehicle-position')
      now += 60_000
    }
    expect(sent).toBe(96)
    expect((await source.request('static')).status).toBe(200)
    expect((await source.request('static')).status).toBe(200)
    expect((await source.request('static')).status).toBe(429)
    expect(sent).toBeLessThan(100)
    ledger.close()
  })
})
