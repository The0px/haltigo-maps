import { expect, spyOn, test } from 'bun:test'
import { watchLive } from '../client/data'
import type { LiveReply } from '../shared/types'
import { feeds, morning } from './network'

function page() {
  const events = Object.assign(new EventTarget(), { hidden: true })
  const tasks = new Map<number, { run: () => Promise<void>; ms: number }>()
  let seq = 0
  const host = {
    document: events,
    setTimeout(run: () => Promise<void>, ms: number) {
      tasks.set(++seq, { run, ms })
      return seq
    },
    clearTimeout(id: number) {
      tasks.delete(id)
    },
  } as unknown as Parameters<typeof watchLive>[3]
  function visible(value: boolean) {
    events.hidden = !value
    events.dispatchEvent(new Event('visibilitychange'))
  }
  return { host, visible, tasks, first: () => tasks.values().next().value! }
}

const status = {
  revision: 'r1',
  published: morning,
  nextPollMs: 4648,
  polling: { scope: 'vps', used: 3, limit: 8500, positions: 5, updates: 30, alerts: 90 },
} as const

test('une page cachée se tait et reprend avec la bonne version, sans minuterie concurrente', async () => {
  const fetcher = spyOn(globalThis, 'fetch')
  const s = page()
  const controller = new AbortController()
  const results: LiveReply[] = []
  let errors = 0
  try {
    const initial = Promise.withResolvers<Response>()
    fetcher.mockReturnValueOnce(initial.promise)
    watchLive(
      (reply) => results.push(reply),
      () => errors++,
      controller.signal,
      s.host,
    )
    expect(fetcher.mock.calls).toHaveLength(0)
    s.visible(true)
    expect(fetcher.mock.calls[0][0]).toBe('/api/live')
    s.visible(false)
    s.visible(true)
    expect(fetcher.mock.calls).toHaveLength(1)
    initial.resolve(Response.json({ ...feeds(), ...status }))
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(s.tasks.size).toBe(1)
    expect(s.first().ms).toBe(4648)
    fetcher.mockResolvedValueOnce(Response.json({ ...status, nextPollMs: 14750 }))
    await s.first().run()
    expect(fetcher.mock.calls[1][0]).toBe('/api/live?revision=r1')
    expect(s.tasks.size).toBe(1)
    expect(s.first().ms).toBe(14750)
    expect(results).toHaveLength(2)
    expect('vehicles' in results[1]).toBeFalse()
    s.visible(false)
    expect(s.tasks.size).toBe(0)
    fetcher.mockRejectedValueOnce(Error('Réseau indisponible'))
    s.visible(true)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(errors).toBe(1)
    expect(s.first().ms).toBe(20000)
    fetcher.mockResolvedValueOnce(Response.json({ ...status, revision: 'r2', ...feeds(morning + 15) }))
    await s.first().run()
    expect(results.at(-1)?.revision).toBe('r2')
    controller.abort()
    expect(s.tasks.size).toBe(0)
    s.visible(false)
    s.visible(true)
    expect(fetcher.mock.calls).toHaveLength(4)
  } finally {
    controller.abort()
    fetcher.mockRestore()
  }
})

test('une réponse tardive après la fermeture ne relance ni le suivi ni les appels', async () => {
  const fetcher = spyOn(globalThis, 'fetch')
  const s = page()
  const controller = new AbortController()
  let deliveries = 0
  try {
    const pending = Promise.withResolvers<Response>()
    fetcher.mockReturnValueOnce(pending.promise)
    s.visible(true)
    watchLive(
      () => deliveries++,
      () => deliveries++,
      controller.signal,
      s.host,
    )
    controller.abort()
    pending.resolve(Response.json({ ...status, ...feeds() }))
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(deliveries).toBe(0)
    expect(s.tasks.size).toBe(0)
    expect(fetcher.mock.calls).toHaveLength(1)
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBeTrue()
  } finally {
    controller.abort()
    fetcher.mockRestore()
  }
})
