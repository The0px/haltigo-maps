import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { inBelgium } from '../../shared/geo'
import { tr, language } from '../../shared/i18n'
import type { Place } from '../../shared/types'
import { linkFrame, type Update } from '../google/channel'
import { requestMapService, useStandard, type StandardView } from '../map/standard'
import './google-places.css'

type Props = { query: string; choose: (place: Place) => void }
export function GooglePlaces({ query, choose }: Props) {
  const view = useStandard()
  const text = query.trim().replace(/\s+/g, ' ')
  if (!view || text.length < 3 || text.length > 175) return null
  return <Results key={language()} view={view} query={text} choose={choose} />
}

function Results({ view, query, choose }: Props & { view: StandardView }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const link = useRef<ReturnType<typeof linkFrame>>(undefined)
  const active = useRef<{ id: number; query: string }>(undefined)
  const [results, update] = useState<{ query: string; height: number }>()
  const receive = useEffectEvent((event: Update) => {
    const task = active.current
    if (!task || query !== task.query) return
    if (event.type === 'unavailable') {
      update(undefined)
      return
    }
    if (!('id' in event) || event.id !== task.id) return
    if (event.type === 'results' && Number.isFinite(event.height)) {
      update({ query, height: Math.max(0, Math.min(350, event.height)) })
    }
    // Keep the selected coordinates and the rider's own text only for this
    // trip. The Places component owns its content, branding and attribution.
    if (event.type === 'place' && inBelgium(event.point)) {
      choose({ source: 'google', coord: event.point, name: query, detail: tr('Lieu choisi') })
    }
  })
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(async () => {
      if (
        document.hidden ||
        cancelled ||
        !(await requestMapService('search')) ||
        cancelled ||
        !frame.current
      )
        return
      const id = (active.current?.id ?? -1) + 1
      active.current = { id, query }
      if (!link.current) {
        link.current = linkFrame(
          frame.current,
          view.display.android,
          { kind: 'search', key: view.display.key, language: language(), query },
          receive,
        )
      } else link.current.send({ type: 'search', query, id })
    }, 720)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [view, query])
  useEffect(
    () => () => {
      link.current?.close()
      link.current = undefined
      active.current = undefined
    },
    [],
  )
  const height = results?.query === query ? results.height : 0
  return (
    <iframe
      ref={frame}
      className="google-places"
      aria-hidden={!height}
      tabIndex={height ? 0 : -1}
      title={tr('Adresses et lieux') + ' · Google Maps'}
      style={{ height: height || 1, visibility: height ? 'visible' : 'hidden' }}
    />
  )
}
