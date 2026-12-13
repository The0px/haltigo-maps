import { useEffect, useMemo, useState } from 'react'
import { Timetable } from '../shared/metro'
import type { Live, LiveReply, Network, Polling } from '../shared/types'
import { nowSeconds } from '../shared/time'

const session = new EventTarget()

export async function api<T>(
  name: string,
  body?: unknown,
  signal?: AbortSignal,
  keepalive = false,
): Promise<T> {
  const response = await fetch('/api/' + name, {
    redirect: 'manual',
    keepalive,
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
    signal: signal ?? AbortSignal.timeout(22000),
  }).catch((err) => {
    if (err.name === 'AbortError') throw err
    throw new Error('Connexion indisponible. Réessaie dans un instant.')
  })
  if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
    session.dispatchEvent(new Event('expired'))
    throw new Error('Reconnecte-toi pour actualiser les données.')
  }
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('Le service est momentanément indisponible.')
  const value = await response.json()
  if (!response.ok) throw new Error(value.message || 'Service momentanément indisponible.')
  return value as T
}
export function useClock() {
  const [now, setNow] = useState(nowSeconds)
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setNow(nowSeconds())
    }
    const timer = setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  return now
}
export function watchLive(
  receive: (data: LiveReply) => void,
  fail: () => void,
  signal: AbortSignal,
  host: Pick<Window, 'document' | 'setTimeout' | 'clearTimeout'> = window,
) {
  let timer: number | undefined
  let running = false
  let revision = ''
  async function update() {
    host.clearTimeout(timer)
    if (signal.aborted || host.document.hidden || running) return
    running = true
    let delay = 20_000
    try {
      const path = revision ? 'live?revision=' + encodeURIComponent(revision) : 'live'
      const data = await api<LiveReply>(
        path,
        undefined,
        AbortSignal.any([signal, AbortSignal.timeout(22_000)]),
      )
      if (signal.aborted) return
      receive(data)
      revision = data.revision
      if (Number.isFinite(data.nextPollMs)) delay = Math.max(500, data.nextPollMs)
    } catch {
      if (!signal.aborted) fail()
    } finally {
      running = false
      if (!signal.aborted && !host.document.hidden) timer = host.setTimeout(update, delay)
    }
  }
  host.document.addEventListener('visibilitychange', update, { signal })
  signal.addEventListener('abort', () => host.clearTimeout(timer), { once: true })
  void update()
}

export function useNetwork(now: number) {
  const [net, setNet] = useState<Network>()
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [needsLogin, setNeedsLogin] = useState(false)
  const [live, setLive] = useState<Live>()
  const [polling, setPolling] = useState<Polling>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let stamp = 0
    let loading = false
    function expired() {
      setNeedsLogin(true)
      setOffline(true)
    }
    session.addEventListener('expired', expired)
    async function load() {
      if (loading) return
      loading = true
      try {
        const network = await api<Network>('network', undefined, controller.signal)
        stamp = network.published
        setNet(network)
        setError('')
      } catch {
        if (!controller.signal.aborted && !stamp) setError('Impossible de charger les horaires.')
      } finally {
        loading = false
      }
    }
    void load()
    watchLive(
      (data) => {
        if (stamp && data.published > stamp) void load()
        setNeedsLogin(false)
        if ('vehicles' in data) setLive(data)
        setPolling(data.polling)
        setOffline(false)
      },
      () => setOffline(true),
      controller.signal,
    )
    return () => {
      session.removeEventListener('expired', expired)
      controller.abort()
    }
  }, [attempt])
  const minute = Math.floor(now / 30)
  const timetable = useMemo(() => (net ? new Timetable(net, live, now) : undefined), [net, live, minute])
  return { timetable, polling, offline, needsLogin, error, retry: () => retry((a) => a + 1) }
}
export function readStored<T>(key: string, initial: T): T {
  try {
    return JSON.parse(localStorage.getItem('mytec-' + key) ?? 'null') ?? initial
  } catch {
    return initial
  }
}
export function useStored<T>(key: string, initial: T) {
  const [state, set] = useState<T>(() => readStored(key, initial))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    try {
      localStorage.setItem('mytec-' + key, JSON.stringify(state))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [key, state])
  return [state, set, failed] as const
}
