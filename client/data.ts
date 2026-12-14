import { tr } from '../shared/i18n'
import { useEffect, useMemo, useState } from 'react'
import { Timetable } from '../shared/metro'
import type { Live, LiveReply, Network, Polling } from '../shared/types'
import { nowSeconds } from '../shared/time'

import { api } from './api'
import { isAndroid } from './android'
export { api } from './api'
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
    if (host.document.defaultView?.navigator.onLine === false) {
      revision = ''
      fail()
      return
    }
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
      revision = ''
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
  const [offline, setOffline] = useState(() => navigator.onLine === false)
  const [live, setLive] = useState<Live>()
  const [polling, setPolling] = useState<Polling>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let stamp = 0
    let published = 0
    let loading = false
    async function load() {
      if (loading) return
      loading = true
      try {
        const wanted = published
        const network = await api<Network>(
          wanted ? 'network?published=' + wanted : 'network',
          undefined,
          // On Android the initial read is local. A cold WebView may share
          // its I/O thread with the native timetable's first cache check.
          AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(!wanted && isAndroid() ? 45000 : 16000),
          ]),
        )
        if (controller.signal.aborted || network.published < stamp) return
        stamp = network.published
        setNet(network)
        if (published > stamp && published > wanted) window.setTimeout(load, 0)
        setError('')
      } catch {
        if (!controller.signal.aborted && !stamp) setError(tr('Impossible de charger les horaires.'))
      } finally {
        loading = false
      }
    }
    function unavailable() {
      setOffline(true)
      setLive(undefined)
      setPolling(undefined)
    }
    const { signal } = controller
    window.addEventListener('offline', unavailable, { signal })
    window.addEventListener('online', () => retry((n) => n + 1), { signal })
    void load()
    watchLive(
      (data) => {
        if (navigator.onLine === false) return unavailable()
        published = Math.max(published, data.published)
        if (published > stamp) void load()
        if ('vehicles' in data) setLive(data)
        setPolling(data.polling)
        setOffline(false)
      },
      unavailable,
      controller.signal,
    )
    return () => {
      controller.abort()
    }
  }, [attempt])
  const minute = Math.floor(now / 30)
  const timetable = useMemo(() => (net ? new Timetable(net, live, now) : undefined), [net, live, minute])
  return { timetable, polling, offline, error, retry: () => retry((a) => a + 1) }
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
