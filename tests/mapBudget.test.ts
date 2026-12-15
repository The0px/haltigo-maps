import { describe, expect, test } from 'bun:test'
import { mkdtempSync, statSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serverMapBudget } from '../server/mapBudget'
import { mapDay, mapLimits, mapWindow, type MapUse } from '../shared/mapBudget'
import { deviceUse, reserveMap } from '../client/map/budget'

function device() {
  const data = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
  let queue = Promise.resolve()
  const navigator = {
    onLine: true,
    locks: {
      request: (_key: string, fn: () => Promise<boolean>) => {
        const task = queue.then(fn)
        queue = task.then(
          () => undefined,
          () => undefined,
        )
        return task
      },
    },
  } as Navigator
  return { host: { navigator, localStorage }, data }
}

describe('Plafonds Google Maps', () => {
  const epoch = 2147483648000
  for (const kind of Object.keys(mapLimits) as MapUse[]) {
    for (const scope of ['device', 'server'] as const) {
      test(scope + ' · ' + kind + ' · fenêtres glissantes sans remise à zéro à minuit', () => {
        const [day, window] = mapLimits[kind][scope]
        const db = serverMapBudget(':memory:')
        try {
          const { host } = device()
          const take = (time: number) =>
            scope === 'device'
              ? deviceUse(kind, host.localStorage, time, true).allowed
              : db.take(kind, time)
          if (scope === 'server') expect(db.available(kind, epoch)).toBe(true)
          let count = 0,
            time = epoch
          while (count < window) {
            const cap = Math.min(day, window - count)
            for (let i = 0; i < cap; i++) expect(take(time)).toBe(true)
            expect(take(time + mapDay - 1)).toBe(false)
            count += cap
            time += mapDay
          }
          if (scope === 'server') {
            expect(db.available(kind, epoch + mapWindow - 1)).toBe(false)
            expect(db.available(kind, epoch + mapWindow)).toBe(true)
          }
          expect(take(epoch + mapWindow - 1)).toBe(false)
          expect(take(epoch + mapWindow)).toBe(true)
        } finally {
          db.close()
        }
      })
    }
  }
  test('le VPS partage ses compteurs entre deux instances et les conserve après redémarrage', () => {
    const directory = mkdtempSync(join(tmpdir(), 'mytec-budget-'))
    const path = join(directory, 'calls.sqlite')
    try {
      const a = serverMapBudget(path)
      const b = serverMapBudget(path)
      try {
        expect(statSync(path).mode & 0o777).toBe(0o600)
        // The previous release allowed 60 openings before switching to the local map.
        for (let i = 0; i < 60; i++) expect((i % 2 ? a : b).take('map', epoch)).toBe(true)
      } finally {
        a.close()
        b.close()
      }
      const restored = serverMapBudget(path)
      try {
        expect(restored.available('map', epoch)).toBe(true)
        for (let i = 60; i < 90; i++) expect(restored.take('map', epoch)).toBe(true)
        expect(restored.available('map', epoch)).toBe(false)
        expect(restored.take('map', epoch)).toBe(false)
        expect(restored.take('search', epoch)).toBe(true)
        expect(restored.take('directions', epoch)).toBe(true)
      } finally {
        restored.close()
      }
      expect(restored.take('search', epoch)).toBe(false)
      writeFileSync(path, 'indisponible')
      expect(() => serverMapBudget(path)).toThrow()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
  test('les onglets partagent le dernier crédit et les échecs de stockage ferment l’accès', async () => {
    const { host, data } = device()
    const reserve = (ready = true) => reserveMap('map', async () => ready, host)
    expect(await reserve(false)).toBe(false)
    expect(data.size).toBe(0)
    const limit = mapLimits.map.device[0]
    const results = await Promise.all(Array.from({ length: limit + 3 }, () => reserve()))
    expect(results.filter(Boolean)).toHaveLength(limit)
    expect(data.size).toBe(1)
    const [key] = data.keys()
    expect(JSON.parse(data.get(key)!)).toHaveLength(limit)
    for (const broken of ['oops', '[]x', '[null]', '{}', '[-1]']) {
      data.set(key, broken)
      expect(await reserve()).toBe(false)
      expect(data.get(key)).toBe(broken)
    }
    data.clear()
    host.localStorage.setItem = () => {
      throw Error('Storage disabled')
    }
    expect(await reserve()).toBe(false)
  })
  test('hors connexion, aucune demande de jeton', async () => {
    const { host } = device()
    Object.assign(host.navigator, { onLine: false })
    let called = false
    expect(
      await reserveMap(
        'map',
        async () => {
          called = true
          return true
        },
        host,
      ),
    ).toBe(false)
    expect(called).toBe(false)
  })
})
