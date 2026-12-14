import { tr } from '../shared/i18n'
import { useCallback, useEffect, useMemo, useState, useRef } from 'react'
import { Timetable } from '../shared/metro'
import type { Live, LiveReply, Network } from '../shared/types'
import { nowSeconds } from '../shared/time'

import { api } from './api'
import { isAndroid } from './android'
export { api } from './api'
export function useClock(period = 1000) {
  const [now, setNow] = useState(nowSeconds)
  useEffect(() => {
    let timer: number | undefined
    const tick = () => {
      window.clearTimeout(timer)
      if (!period || document.hidden) return
      setNow(nowSeconds())
      timer = window.setTimeout(tick, period - (Date.now() % period) + 5)
    }
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [period])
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

declare const __METRO_DIRECTORY__: Pick<Network, 'stations' | 'routes' | 'version' | 'published'>
export function useNetwork(regional = false, loadingLocal = false) {
  const now = useClock(regional ? 0 : 30000)
  const [detail, detailRequested] = useState(false)
  const prepareMetro = useCallback(() => detailRequested(true), [])
  const local = !regional || loadingLocal || detail
  const [net, setNet] = useState<Network>()
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(() => navigator.onLine === false)
  const [live, setLive] = useState<Live>()
  const [attempt, retry] = useState(0)
  const unavailable = useCallback(() => {
    setOffline(true)
    setLive(undefined)
  }, [])
  const refresh = useRef<((published: number) => void) | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    if (!local) return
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
    const { signal } = controller
    window.addEventListener('offline', unavailable, { signal })
    window.addEventListener('online', () => retry((n) => n + 1), { signal })
    void load()
    refresh.current = (date) => {
      published = Math.max(published, date)
      if (published > stamp) void load()
    }
    return () => controller.abort()
  }, [attempt, local])
  useEffect(() => {
    if (regional) {
      setOffline(navigator.onLine === false)
      setLive(undefined)
      return
    }
    const controller = new AbortController()
    watchLive(
      (data) => {
        if (navigator.onLine === false) return unavailable()
        refresh.current?.(data.published)
        if ('vehicles' in data) setLive(data)
        setOffline(false)
      },
      unavailable,
      controller.signal,
    )
    return () => {
      controller.abort()
    }
  }, [attempt, regional])
  const period = regional ? 0 : Math.floor(now / 30)
  const timetable = useMemo(() => {
    if (net) return new Timetable(net, live, nowSeconds())
    if (regional)
      return new Timetable(
        { ...__METRO_DIRECTORY__, calendar: {}, platforms: {}, patterns: [], shapes: {}, trips: [] },
        undefined,
        now,
      )
  }, [net, live, period, regional])
  return {
    timetable,
    offline,
    error,
    loaded: !!net,
    prepareMetro,
    retry: () => {
      setError('')
      retry((a) => a + 1)
    },
  }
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
