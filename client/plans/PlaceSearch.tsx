import type { SearchAutocompleteResult } from 'apple-mapkit'
import { ArrowLeft, ChevronRight, MapPin, MapPinned, Search, X } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { tr } from '../../shared/i18n'
import { meters } from '../../shared/time'
import { cities, cityIds, cityName, localMap } from '../regions'
import { operatorLabel, serviceLabel } from '../transit/common'
import { openPlaceMap, type PlaceMap } from './mapkit'
import { nearbyStops, type NearbyStop } from './placeStops'
import type { PlansSearch } from './protocol'
import './places.css'

const framed = window.self !== window.top
function close() {
  if (framed) window.parent.postMessage('plansClose', location.origin)
  else location.replace('/')
}
type Result =
  { choices: SearchAutocompleteResult[] } | { stops: NearbyStop[] } | 'empty' | 'error' | 'loading'

export function PlaceSearch({ config }: { config: PlansSearch }) {
  const view = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [map, ready] = useState<PlaceMap>()
  const [offline, fail] = useState(false)
  const [query, write] = useState(config.query)
  const [selected, select] = useState<SearchAutocompleteResult>()
  const [result, display] = useState<Result>('empty')
  const [cursor, highlight] = useState(-1)
  const [attempt, retry] = useState(0)
  const term = query.trim()
  const choices = typeof result === 'object' && 'choices' in result ? result.choices : []
  const stops = typeof result === 'object' && 'stops' in result ? result.stops : []
  const selectPin = useEffectEvent((index: number) => {
    if (!selected && choices[index]) choose(choices[index])
    else if (selected && stops[index]) {
      const row = document.getElementById('stop-' + index)
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    }
  })
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) field.current?.focus()
  }, [])
  useEffect(() => {
    const session = new AbortController()
    const { signal } = session
    const unavailable = () => {
      if (signal.aborted) return
      session.abort()
      fail(true)
      ready(undefined)
      select(undefined)
      display('empty')
    }
    const timer = window.setTimeout(unavailable, 18000)
    const center = localMap(config, config.city)
    const city = cityName(cityIds.find((id) => cities[id].coord === center) ?? config.city)
    void openPlaceMap(view.current!, center, city, signal, unavailable, selectPin)
      .then((instance) => {
        if (!signal.aborted) ready(instance)
      })
      .catch(unavailable)
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      session.abort()
    }
  }, [config, attempt])
  useEffect(() => {
    highlight(-1)
    list.current?.scrollTo(0, 0)
    if (!map || term.length < 3) {
      display('empty')
      return
    }
    const task = new AbortController()
    const { signal } = task
    display('loading')
    let timeout: number
    const run = async () => {
      timeout = window.setTimeout(() => {
        task.abort()
        display('error')
      }, 12000)
      try {
        if (!selected) {
          const choices = await map.complete(term, signal)
          if (!signal.aborted) display({ choices })
          return
        }
        const at = await map.locate(selected, signal)
        if (!at) {
          if (!signal.aborted) display('empty')
          return
        }
        const stops = await nearbyStops(config, at, signal)
        if (!signal.aborted) {
          map.stops(stops)
          display({ stops })
        }
      } catch {
        if (!signal.aborted) display('error')
      } finally {
        clearTimeout(timeout)
      }
    }
    const timer = window.setTimeout(run, selected ? 0 : 400)
    return () => {
      clearTimeout(timer)
      clearTimeout(timeout)
      task.abort()
    }
  }, [map, term, selected, config])
  useEffect(() => {
    if (cursor >= 0) document.getElementById('place-' + cursor)?.scrollIntoView({ block: 'nearest' })
  }, [cursor])
  function edit() {
    select(undefined)
    map?.clear()
    requestAnimationFrame(() => field.current?.focus())
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (selected) edit()
        else close()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [selected, map])
  function choose(choice: SearchAutocompleteResult) {
    field.current?.blur()
    display('loading')
    select(choice)
  }
  const label = tr('Adresse ou lieu en Belgique')
  function status() {
    if (offline) return tr('Apple Plans est indisponible')
    if (!map) return tr('Chargement…')
    if (result === 'error') return tr('La recherche a échoué. Réessaie dans un instant.')
    if (result === 'loading')
      return selected ? tr('Recherche des arrêts proches…') : tr('Recherche d’adresses et de lieux…')
    if (term.length < 3)
      return tr('Écris au moins 3 caractères pour trouver un lieu, puis choisis un arrêt proche.')
    if (result === 'empty' || (!selected && !choices.length))
      return tr('Aucun lieu trouvé. Essaie avec la commune.')
    if (selected && !stops.length) return tr('Aucun arrêt à moins de 3 km avec ce choix de transport.')
  }
  const hint = status()
  return (
    <>
      {!framed && (
        <header>
          <MapPinned size={21} />
          <strong>{tr('Apple Plans')}</strong>
          <a href="/" aria-label={tr('Retour à Haltigo Maps')}>
            <X size={23} />
          </a>
        </header>
      )}
      <section className="apple-places" aria-label={tr('Apple Plans')}>
        <div className="place-bar">
          {selected ? (
            <button className="place-selected" type="button" onClick={edit}>
              <ArrowLeft size={21} aria-label={tr('Retour')} />
              <span>
                <strong>{selected.displayLines[0]}</strong>
                <small>{selected.displayLines.slice(1).join(', ')}</small>
              </span>
            </button>
          ) : (
            <div className="place-field">
              <Search size={20} aria-hidden />
              <input
                ref={field}
                type="search"
                role="combobox"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                inputMode="search"
                maxLength={120}
                value={query}
                aria-label={label}
                placeholder={label}
                enterKeyHint="search"
                aria-expanded={!!choices.length}
                aria-controls={choices.length ? 'apple-list' : undefined}
                aria-autocomplete="list"
                aria-activedescendant={cursor >= 0 && choices[cursor] ? 'place-' + cursor : undefined}
                onChange={(e) => {
                  if (e.target.value.trim() !== term) {
                    map?.clear()
                    display('empty')
                    highlight(-1)
                  }
                  write(e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || !choices.length) return
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    choose(choices[cursor] ?? choices[0])
                  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault()
                    highlight((i) =>
                      e.key === 'ArrowDown'
                        ? (i + 1) % choices.length
                        : i <= 0
                          ? choices.length - 1
                          : i - 1,
                    )
                  }
                }}
              />
              {query && (
                <button
                  aria-label={tr('Effacer la recherche')}
                  onClick={() => {
                    map?.clear()
                    write('')
                    field.current?.focus()
                  }}
                >
                  <X size={18} />
                </button>
              )}
            </div>
          )}
        </div>
        <div className="plan place-map" aria-label={tr('Apple Plans')}>
          <div ref={view} className="apple-view" data-map-surface="" />
          {(!map || offline) && (
            <div className="place-placeholder">
              <MapPinned size={32} />
            </div>
          )}
        </div>
        <div className="place-list" ref={list}>
          <div role="status">
            {hint && (
              <div className="place-hint">
                {hint}
                {(result === 'error' || offline) && (
                  <button
                    type="button"
                    onClick={() => {
                      fail(false)
                      ready(undefined)
                      retry((i) => i + 1)
                    }}
                  >
                    {tr('Réessayer')}
                  </button>
                )}
              </div>
            )}
          </div>
          {map && !selected && !!choices.length && (
            <div role="listbox" id="apple-list" aria-label={tr('Résultats de recherche')}>
              {choices.map((choice, i) => (
                <button
                  key={i}
                  className="place-option"
                  role="option"
                  id={'place-' + i}
                  aria-selected={cursor === i}
                  type="button"
                  onClick={() => choose(choice)}
                >
                  <b aria-hidden>{choice.coordinate ? i + 1 : <MapPin size={16} />}</b>
                  <span>
                    <strong>{choice.displayLines[0]}</strong>
                    <small>{choice.displayLines.slice(1).join(', ')}</small>
                  </span>
                  <ChevronRight size={17} aria-hidden />
                </button>
              ))}
            </div>
          )}
          {map && selected && !!stops.length && (
            <>
              <h2>{tr('Choisis un arrêt proche')}</h2>
              <p>{tr('Distances à vol d’oiseau')}</p>
              {stops.map((s, i) => (
                <a
                  key={s.id}
                  id={'stop-' + i}
                  className="place-option"
                  href={framed ? '#' : '/plans-stop?stop=' + encodeURIComponent(s.id)}
                  onClick={(e) => {
                    if (!framed) return
                    e.preventDefault()
                    window.parent.postMessage({ type: 'plansStop', id: s.id }, location.origin)
                  }}
                >
                  <b aria-hidden>{i + 1}</b>
                  <span>
                    <strong>{s.name}</strong>
                    <small>
                      {operatorLabel(s.operator)} ·{' '}
                      {config.line ?? s.modes.map((m) => serviceLabel(m, s.operator)).join(' · ')}
                    </small>
                  </span>
                  <em>{meters(s.metres)}</em>
                  <ChevronRight size={16} aria-hidden />
                </a>
              ))}
            </>
          )}
          {!selected && !offline && (
            <p className="place-privacy">
              {tr('Apple reçoit ta recherche. Seul l’arrêt choisi sert au trajet.')}
            </p>
          )}
        </div>
      </section>
    </>
  )
}
