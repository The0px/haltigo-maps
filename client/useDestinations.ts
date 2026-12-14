import { tr, language } from '../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import type { Place } from '../shared/types'
import { api } from './api'
import { requestMapService } from './map/standard'

type Batch = { query: string; options: Place[]; busy: boolean; error?: string }
type Result = Pick<Batch, 'query' | 'options'>

// The first suggestions come from the device. Wait for a pause in typing
// before asking for numbered addresses and other places in Belgium.
export function useDestinations(active: boolean, text: string) {
  const query = active ? text.trim() : ''
  const worker = useRef<Worker | undefined>(undefined)
  const [batch, update] = useState<Batch>()
  useEffect(() => {
    if (!active) {
      if (!worker.current) return
      const idle = setTimeout(() => {
        worker.current?.terminate()
        worker.current = undefined
      }, 30000)
      return () => clearTimeout(idle)
    }
    if (!worker.current && typeof Worker !== 'undefined') {
      try {
        const index = new Worker(new URL('./destinations.worker.ts', import.meta.url), {
          type: 'module',
        })
        index.onerror = () => {
          index.terminate()
          worker.current = undefined
        }
        worker.current = index
      } catch {
        // The server also uses the local index if a WebView blocks workers.
      }
    }
  }, [active])
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = undefined
    },
    [],
  )
  useEffect(() => {
    if (query.length < 2) {
      update(undefined)
      return
    }
    const index = worker.current
    const c = new AbortController()
    let completed = false
    let failure: string | undefined
    const online = query.length >= 3 && navigator.onLine !== false
    const receive = ({ data }: MessageEvent<Result>) => {
      if (c.signal.aborted || completed || data.query !== query) return
      update({ ...data, busy: online && !failure, error: failure })
    }
    index?.addEventListener('message', receive)
    index?.postMessage(query)
    const timer = online
      ? setTimeout(async () => {
          try {
            const signal = AbortSignal.any([c.signal, AbortSignal.timeout(7000)])
            const mapbox = await requestMapService('search')
            if (c.signal.aborted) return
            const options = await api<Place[]>('search', { query, mapbox, language: language() }, signal)
            if (!c.signal.aborted) {
              completed = true
              update({ query, options, busy: false })
            }
          } catch (e) {
            if (c.signal.aborted) return
            failure = e instanceof Error ? e.message : tr('Recherche indisponible.')
            update((prev) => ({
              query,
              options: prev?.query === query ? prev.options : [],
              busy: false,
              error: failure,
            }))
          }
        }, 390)
      : undefined
    return () => {
      index?.removeEventListener('message', receive)
      clearTimeout(timer)
      c.abort()
    }
  }, [query])
  const found = batch?.query === query ? batch : undefined
  const busy = found?.busy ?? (query.length >= 3 && navigator.onLine !== false)
  const options = found?.options ?? []
  return {
    options: busy ? options.filter((p) => !p.approximate) : options,
    busy,
    error: found?.error,
  }
}
