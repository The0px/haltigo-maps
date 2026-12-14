import { startLanguage, useLanguage } from '../language'
import { setLanguage, tr } from '../../shared/i18n'
import { searchRequest } from './protocol'
import { PlaceSearch } from './PlaceSearch'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MapPinned, TramFront, X } from 'lucide-react'
import type { Passage } from '../../shared/plans'
import { color } from '../../shared/metro'
import { clock, dayLabel, nowSeconds, today } from '../../shared/time'
import { bindGestures } from '../gestures'
import { api } from '../api'
import { openMap, type PlansMap } from './mapkit'
import '../fonts.css'
import './page.css'

const stopLanguage = startLanguage()
if (import.meta.hot) import.meta.hot.dispose(stopLanguage)
const unbind = bindGestures()
if (import.meta.hot) import.meta.hot.dispose(unbind)
const search = new URLSearchParams(location.search)
const stationId = search.get('station') ?? ''
const line = search.get('line') || undefined
const framed = window.self !== window.top

function Board() {
  const [rows, show] = useState<Passage[]>()
  const [offline, fail] = useState(false)
  useEffect(() => {
    let request: AbortController | undefined
    let timer: number
    async function update() {
      clearTimeout(timer)
      request?.abort()
      if (document.hidden) return
      const current = (request = new AbortController())
      timer = window.setTimeout(() => current.abort('timeout'), 11000)
      try {
        const data = await api<{ passages: Passage[] }>(
          'passages',
          { station: stationId, line },
          current.signal,
        )
        if (!current.signal.aborted) {
          show(data.passages)
          fail(false)
        }
      } catch {
        if (!current.signal.aborted || current.signal.reason === 'timeout') fail(true)
      } finally {
        if (current === request && (!current.signal.aborted || current.signal.reason === 'timeout')) {
          clearTimeout(timer)
          timer = window.setTimeout(update, 20000)
        }
      }
    }
    document.addEventListener('visibilitychange', update)
    void update()
    return () => {
      document.removeEventListener('visibilitychange', update)
      clearTimeout(timer)
      request?.abort()
    }
  }, [])
  const now = nowSeconds()
  return (
    <section className="board" aria-label={tr('Prochains passages')}>
      <h2>
        <TramFront size={17} />
        {tr('Prochains passages')} {line}
      </h2>
      {offline ? (
        <p>{tr('Horaires indisponibles pour le moment.')}</p>
      ) : !rows ? (
        <p>{tr('Chargement des horaires…')}</p>
      ) : rows.length === 0 ? (
        <p>{tr('Aucun départ annoncé.')}</p>
      ) : (
        rows.map((r, i) => (
          <div className="passage" key={i}>
            <b style={{ background: color(r.line), color: r.line === 'M3' ? '#181b24' : 'white' }}>
              {r.line}
            </b>
            <span>
              <strong>{r.destination}</strong>
              <small>
                {today(r.departure) !== today(now) && dayLabel(today(r.departure), now) + ' · '}
                {r.cancelled
                  ? tr('Supprimé')
                  : r.updated
                    ? tr('Horaire actualisé')
                    : tr('Horaire prévu')}
              </small>
            </span>
            <time className={r.cancelled ? 'cancelled' : ''}>{clock(r.departure)}</time>
          </div>
        ))
      )}
    </section>
  )
}

function Access({ map, index, select }: { map: PlansMap; index: number; select: (i: number) => void }) {
  const [street, label] = useState<string | null>()
  useEffect(() => {
    const work = new AbortController()
    label(undefined)
    const timer = window.setTimeout(() => work.abort('timeout'), 11000)
    void api<{ street: string | null }>('plans', { station: stationId, entry: index }, work.signal)
      .then((result) => {
        if (!work.signal.aborted) label(result.street)
      })
      .catch(() => {
        if (!work.signal.aborted || work.signal.reason === 'timeout') label(null)
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      work.abort()
    }
  }, [index])
  const multiple = map.entries.length > 1
  const hint = map.entries.length ? tr('Entrée piétonne') : tr('Point d’arrêt TEC')
  return (
    <section className="entrance" aria-label={tr('Accès au tram')}>
      <h2>
        <MapPinned size={18} />
        {multiple ? tr('Entrées piétonnes') : hint}
      </h2>
      {multiple && (
        <div className="choices">
          {map.entries.map((_, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={i === index}
              onClick={() => {
                map.highlight(i)
                select(i)
              }}
            >
              {tr('Entrée')} {i + 1}
            </button>
          ))}
        </div>
      )}
      <p aria-live="polite">
        {street === undefined
          ? tr('Localisation de la rue…')
          : street
            ? tr('Rue proche ·') + ' ' + street
            : map.entries.length
              ? tr('Entrée indiquée sur le plan.')
              : tr('Emplacement indicatif de l’arrêt.')}
      </p>
    </section>
  )
}

function Page() {
  useLanguage()
  const view = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<PlansMap>()
  const [problem, setProblem] = useState(false)
  const [selected, select] = useState(0)
  useEffect(() => {
    const work = new AbortController()
    const fail = () => {
      if (work.signal.aborted) return
      work.abort()
      setMap(undefined)
      setProblem(true)
    }
    const timer = window.setTimeout(fail, 18000)
    void openMap(view.current!, stationId, work.signal, fail, select)
      .then((ready) => {
        clearTimeout(timer)
        if (!work.signal.aborted) setMap(ready)
      })
      .catch(fail)
    return () => {
      clearTimeout(timer)
      work.abort()
    }
  }, [])

  return (
    <>
      {!framed && (
        <header>
          <MapPinned size={21} />
          <strong>{map ? tr('Accès ·') + ' ' + map.station.name : tr('Accès au tram')}</strong>
          <a href="/" aria-label={tr('Retour à Haltigo Maps')}>
            <X size={23} />
          </a>
        </header>
      )}
      <main>
        <section className="plan" aria-label={tr('Accès à la station sur Apple Plans')}>
          <div className="apple-view" data-map-surface="" ref={view} />
          {!map && (
            <div className="status" role="status">
              <MapPinned size={31} />
              {problem ? (
                <>
                  <strong>{tr('Apple Plans est indisponible')}</strong>
                  <span>{tr('Tu peux consulter les horaires ci-dessous.')}</span>
                  <button type="button" onClick={() => location.reload()}>
                    {tr('Réessayer')}
                  </button>
                </>
              ) : (
                <strong>{tr('Ouverture du plan d’accès…')}</strong>
              )}
            </div>
          )}
        </section>
        <div className="station-info">
          {map && <Access map={map} index={selected} select={select} />}
          <Board />
        </div>
      </main>
    </>
  )
}
const root = createRoot(document.getElementById('root')!)
if (search.get('search') === '1') {
  // Wait for the initiating app. Search text must never appear in a URL.
  function receive(event: MessageEvent) {
    if (
      framed ? event.origin !== location.origin || event.source !== window.parent : event.source !== null
    )
      return
    const config = searchRequest(event.data)
    if (!config) return
    window.removeEventListener('message', receive)
    clearTimeout(deadline)
    stopLanguage()
    setLanguage(config.language)
    document.documentElement.lang = config.language
    document.title = tr('Apple Plans')
    root.render(<PlaceSearch config={config} />)
  }
  window.addEventListener('message', receive)
  const deadline = window.setTimeout(
    () =>
      root.render(
        <header>
          {tr('Apple Plans est indisponible')}
          {!framed && (
            <a href="/" aria-label={tr('Retour à Haltigo Maps')}>
              <X size={23} />
            </a>
          )}
        </header>,
      ),
    6500,
  )
} else root.render(<Page />)
