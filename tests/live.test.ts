import { describe, expect, test } from 'bun:test'
import { tecClient } from '../server/bmc'
import { liveReply, liveService } from '../server/live'
import { TecQuota } from '../server/quota'
import { morning, network, ride, vehicle } from './network'

function payload(time: number) {
  const pos = vehicle(ride.from)
  return Response.json(
    {
      header: { timestamp: time },
      entity: [
        {
          id: pos.id,
          vehicle: {
            trip: { tripId: pos.trip },
            timestamp: time,
            position: { longitude: pos.coord[0], latitude: pos.coord[1] },
          },
        },
      ],
    },
    { headers: { etag: '"' + time + '"' } },
  )
}

function service(scope: 'local' | 'vps' = 'vps') {
  let ms = 0
  const now = () => morning * 1000 + ms
  const quota = new TecQuota(':memory:', scope, now)
  const calls: { name: string; at: number; tag: string | null }[] = []
  const pending: (() => Promise<Response>)[] = []
  const source = tecClient(
    () => quota,
    'test',
    async (url, options) => {
      const name = new URL(url).pathname.split('/').filter(Boolean).at(-1)!
      const tag = new Headers(options.headers).get('if-none-match')
      calls.push({ name, at: ms, tag })
      if (options.redirect !== 'manual') throw Error('Redirection interdite')
      if (name === 'vehicle-position' && pending.length) return pending.shift()!()
      const time = morning + Math.floor(ms / 15000) * 15
      return tag === '"' + time + '"' ? new Response(null, { status: 304 }) : payload(time)
    },
    now,
  )
  return {
    calls,
    quota,
    live: liveService(network, source),
    at: (t: number) => {
      ms = t
    },
    next: (fn: () => Promise<Response>) => pending.push(fn),
    close: () => quota.close(),
  }
}

describe('Relevés du TEC mutualisés', () => {
  test('la carte et les pages utilisent le même relevé sans multiplier les appels', async () => {
    const s = service()
    try {
      await Promise.all([s.live.map(), s.live.map(), s.live(), s.live.map()])
      expect(s.calls).toHaveLength(3)
      s.at(5000)
      await Promise.all([s.live.map(), s.live.map()])
      expect(s.calls.map((c) => c.name)).toEqual([
        'vehicle-position',
        'trip-update',
        'alert',
        'vehicle-position',
      ])
      expect((await s.live()).vehicles.timestamp).toBe(morning)
      expect(s.calls).toHaveLength(4)
    } finally {
      s.close()
    }
  })
  test('un appel par flux à échéance pour les pages et le suivi embarqué, aucun rattrapage après absence', async () => {
    const s = service()
    const start = await Promise.all(Array.from({ length: 30 }, () => s.live()))
    expect(s.calls).toHaveLength(3)
    expect(start.every((item) => item.revision === start[0].revision)).toBeTrue()
    expect(start[0].nextPollMs).toBe(5000)
    expect(start[0].polling.used).toBe(3)
    s.at(4999)
    expect((await s.live()).nextPollMs).toBe(500)
    expect(s.calls).toHaveLength(3)
    for (let t = 5000; t <= 90000; t += 5000) {
      s.at(t)
      await Promise.all([s.live(), s.live(), s.live()])
    }
    const times = (name: string) => s.calls.filter((c) => c.name === name).map((c) => c.at)
    expect(times('vehicle-position')).toEqual(Array.from({ length: 19 }, (_, i) => i * 5000))
    expect(times('trip-update')).toEqual([0, 30000, 60000, 90000])
    expect(times('alert')).toEqual([0, 90000])
    s.at(5 * 3600 * 1000)
    expect(s.calls).toHaveLength(25)
    const result = await s.live()
    expect(result.polling.used).toBe(28)
    expect(s.calls).toHaveLength(28)
    s.close()
  })

  test('une journée complète garde le direct sur chaque installation sans épuiser la clé', async () => {
    const day = 86_400_000
    let total = 0
    for (const scope of ['local', 'vps'] as const) {
      const s = service(scope)
      let ms = 0
      const speeds = new Set<number>()
      while (ms < day) {
        s.at(ms)
        const state = await s.live()
        if (state.polling.paused || state.vehicles.error || state.updates.error || state.alerts.error) {
          throw Error('Interruption du service en cours de journée')
        }
        speeds.add(state.polling.positions)
        ms += state.nextPollMs
      }
      expect([...speeds]).toEqual([5, 15, scope === 'vps' ? 40 : 120])
      expect(s.calls.length).toBeLessThan(s.quota.status().limit - 4)
      total += s.calls.length
      s.at(2 * day)
      expect((await s.live()).polling.positions).toBe(5)
      s.close()
    }
    expect(total).toBeLessThan(7750)
  }, 15_000)

  test('le décalage entre les flux ne provoque pas deux réveils du téléphone à quelques millisecondes d’intervalle', async () => {
    const s = service()
    await s.live()
    s.at(25_130)
    const result = await s.live()
    expect(result.nextPollMs).toBe(5000)
    s.at(30_130)
    await s.live()
    expect(s.calls.filter((c) => c.at === 30_130).map((c) => c.name)).toEqual([
      'vehicle-position',
      'trip-update',
    ])
    s.close()
  })

  test('pas de nouvelle position ni de reconstruction des horaires pour un 304', async () => {
    const s = service()
    const initial = await s.live()
    expect(initial.vehicles.items[0].time).toBe(morning)
    expect(liveReply(initial, null)).toBe(initial)
    s.at(5000)
    const duplicate = await s.live()
    expect(s.calls.at(-1)?.tag).toBe('"' + morning + '"')
    expect(duplicate.vehicles).toBe(initial.vehicles)
    expect(duplicate.vehicles.timestamp).toBe(morning)
    expect(duplicate.revision).toBe(initial.revision)
    const small = liveReply(duplicate, initial.revision)
    expect('vehicles' in small).toBeFalse()
    expect(small.polling.used).toBe(4)
    s.at(15000)
    const next = await s.live()
    expect(next.vehicles.timestamp).toBe(morning + 15)
    expect(next.vehicles.items[0].time).toBe(morning + 15)
    expect(next.revision).not.toBe(initial.revision)
    expect(liveReply(next, initial.revision)).toBe(next)
    s.close()
  })

  test('une réponse lente reste partagée et le délai tient compte du temps déjà écoulé', async () => {
    const s = service()
    const response = Promise.withResolvers<Response>()
    s.next(() => response.promise)
    const a = s.live()
    s.at(3500)
    const b = s.live()
    response.resolve(payload(morning))
    const [x, y] = await Promise.all([a, b])
    expect(s.calls).toHaveLength(3)
    expect(x.nextPollMs).toBe(1500)
    expect(y.revision).toBe(x.revision)
    s.close()
  })

  test('une interruption conserve la date réelle et respecte le délai de reprise avant de lever l’erreur', async () => {
    const s = service()
    const start = await s.live()
    s.at(5000)
    s.next(async () => new Response(null, { status: 503, headers: { 'retry-after': '9' } }))
    const offline = await s.live()
    expect(offline.vehicles.error).toBe('network')
    expect(offline.vehicles.timestamp).toBe(start.vehicles.timestamp)
    expect(offline.vehicles.items).toBe(start.vehicles.items)
    expect(offline.nextPollMs).toBe(9000)
    expect(offline.revision).not.toBe(start.revision)
    s.at(13999)
    await s.live()
    expect(s.calls).toHaveLength(4)
    s.at(14000)
    const recovered = await s.live()
    expect(recovered.vehicles.error).toBeUndefined()
    expect(recovered.vehicles.timestamp).toBe(morning)
    expect(recovered.vehicles.items).toBe(start.vehicles.items)
    expect(recovered.revision).not.toBe(offline.revision)
    s.close()
  })

  test('un 429 du TEC suspend aussi les deux autres flux sans consommer d’appels', async () => {
    const s = service()
    await s.live()
    s.at(5000)
    s.next(async () => new Response(null, { status: 429, headers: { 'retry-after': '120' } }))
    const response = await s.live()
    expect(response.vehicles.error).toBe('quota')
    expect(response.polling.paused).toBe('quota')
    for (const ms of [30000, 60000, 90000, 120000, 124999]) {
      s.at(ms)
      expect((await s.live()).polling.used).toBe(4)
    }
    expect(s.calls).toHaveLength(4)
    s.at(125000)
    const recovered = await s.live()
    expect(recovered.vehicles.error).toBeUndefined()
    expect(recovered.polling.paused).toBeUndefined()
    expect(recovered.vehicles.timestamp).toBeGreaterThan(morning)
    s.close()
  })

  test('un relevé plus ancien ou invalide ne remplace jamais la dernière position valide', async () => {
    const s = service()
    const first = await s.live()
    s.at(5000)
    s.next(async () => payload(morning - 60))
    expect((await s.live()).vehicles.items).toBe(first.vehicles.items)
    s.at(20000)
    s.next(async () => Response.json({ header: { timestamp: morning + 20 } }))
    const bad = await s.live()
    expect(bad.vehicles.timestamp).toBe(morning)
    expect(bad.vehicles.error).toBe('network')
    s.at(35000)
    const ok = await s.live()
    expect(ok.vehicles.timestamp).toBe(morning + 30)
    expect(ok.vehicles.error).toBeUndefined()
    s.close()
  })
})
