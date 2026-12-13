import { useEffect, useMemo, useState } from 'react'
import { Timetable } from '../shared/metro'
import type { Live, Network } from '../shared/types'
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
export function useNetwork(now: number) {
  const [net, setNet] = useState<Network>()
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [needsLogin, setNeedsLogin] = useState(false)
  const [live, setLive] = useState<Live & { published: number }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let running = false,
      last = 0,
      stamp = 0
    function expired() {
      setNeedsLogin(true)
      setOffline(true)
      last = 0
    }
    session.addEventListener('expired', expired)
    async function load() {
      try {
        const network = await api<Network>('network', undefined, controller.signal)
        stamp = network.published
        setNet(network)
        setError('')
        return true
      } catch {
        if (!controller.signal.aborted && !stamp) setError('Impossible de charger les horaires.')
        return false
      }
    }
    async function update() {
      if (document.hidden || running || Date.now() - last < 18000) return
      running = true
      last = Date.now()
      try {
        const data = await api<Live & { published: number }>('live', undefined, controller.signal)
        if (stamp && data.published > stamp) await load()
        setNeedsLogin(false)
        setLive(data)
        setOffline(false)
      } catch {
        if (!controller.signal.aborted) setOffline(true)
      } finally {
        running = false
      }
    }
    void load()
    void update()
    const timer = setInterval(update, 20000)
    document.addEventListener('visibilitychange', update)
    return () => {
      session.removeEventListener('expired', expired)
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [attempt])
  const minute = Math.floor(now / 30)
  const timetable = useMemo(() => (net ? new Timetable(net, live, now) : undefined), [net, live, minute])
  return { timetable, offline, needsLogin, error, retry: () => retry((a) => a + 1) }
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
