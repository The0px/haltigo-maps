import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpDown,
  Check,
  ChevronRight,
  Circle,
  CornerUpRight,
  Footprints,
  LocateFixed,
  MapPin,
  MapPinned,
  Navigation,
  Search,
  Star,
  TramFront,
  X,
} from 'lucide-react'
import type { Line, Place, Station, Walk, WalkingPace } from '../../shared/types'
import { normalize } from '../../shared/geo'
import { type Timetable } from '../../shared/metro'
import { api } from '../data'
import { route } from '../routing'
import { footPoint } from '../city/access'
import { phoneLayout } from '../mobile'
import { Badge, Lines } from './Common'
import { JourneyTime, type TimeChoice } from './JourneyTime'
export type Field = 'origin' | 'destination'
export type Fields = Partial<Record<Field, Place>>
export const stationPlace = (s: Station): Place => ({
  name: s.name,
  detail: s.city,
  coord: s.coord,
  station: s.id,
  source: 'station',
})
export function stationOptions(stations: Station[], query: string, favorites: string[]) {
  const q = normalize(query)
  const priority = (s: Station) =>
    (normalize(s.name) === q ? 100 : normalize(s.name).startsWith(q) && q ? 30 : 0) +
    (favorites.includes(s.id) ? 12 : 0) +
    s.lines.length +
    (s.name === 'Gare Centrale' ? 3 : 0)
  return stations
    .filter((s) =>
      q.split(' ').every((t) => normalize(s.name + ' ' + s.city + ' ' + s.lines.join(' ')).includes(t)),
    )
    .sort((a, b) => priority(b) - priority(a) || a.name.localeCompare(b.name, 'fr'))
}
type Props = {
  tt: Timetable
  fields: Fields
  line?: Line
  onLine: (line?: Line) => void
  onFields: (v: Fields) => void
  onChoose: (f: Field, v: Place) => void
  active?: Field
  setActive: (f?: Field) => void
  onPlan: () => void
  onWalk: (path: Walk) => void
  pace: WalkingPace
  timing: TimeChoice
  onPick: (f: Field) => void
  onGps: (f: Field) => void
  favorites: string[]
  recent: Place[]
  onClear: () => void
  requesting?: boolean
}
export function Planner({
  tt,
  fields,
  line,
  onLine,
  onFields,
  onChoose,
  active,
  setActive,
  onPlan,
  onWalk,
  pace,
  timing,
  onPick,
  onGps,
  favorites,
  recent,
  onClear,
  requesting,
}: Props) {
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<Place[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [choice, choose] = useState(-1)
  const box = useRef<HTMLDivElement>(null)
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({})
  const activate = (field?: Field) => {
    setQuery('')
    setOptions([])
    setError('')
    choose(-1)
    setActive(field)
  }
  useEffect(() => {
    if (!active) return
    inputs.current[active]?.focus()
    const outside = (ev: PointerEvent) => {
      if (!phoneLayout() && !box.current?.contains(ev.target as Node)) activate()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [active])
  useEffect(() => {
    const q = query.trim()
    setOptions([])
    setError('')
    choose(-1)
    if (q.length < 3 || !active) {
      setBusy(false)
      return
    }
    setBusy(true)
    const c = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const r = await api<Place[]>('search', { query: q }, c.signal)
        if (!c.signal.aborted) setOptions(r)
      } catch (e) {
        if (!c.signal.aborted) setError((e as Error).message)
      } finally {
        if (!c.signal.aborted) setBusy(false)
      }
    }, 480)
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [query, active])
  const stations = stationOptions(Object.values(tt.data.stations), query, favorites)
  const local = stations.slice(0, query ? 5 : 3).map(stationPlace)
  const results = query
    ? [...local, ...options]
    : [...recent.slice(0, 3), ...local.filter((s) => !recent.some((p) => s.station === p.station))]
  function take(p: Place) {
    if (!active) return
    onChoose(active, p)
    activate()
    inputs.current[active]?.blur()
  }
  function field(kind: Field) {
    const origin = kind === 'origin',
      open = active === kind
    const place = fields[kind]
    const label = origin ? 'Adresse de départ' : 'Adresse ou station d’arrivée'
    return (
      <div className={'place-input' + (open ? ' focused' : '')}>
        {origin ? (
          <Circle className="from-icon" size={15} strokeWidth={3.5} />
        ) : (
          <MapPin className="to-icon" size={19} strokeWidth={2.5} />
        )}
        <input
          ref={(input) => {
            inputs.current[kind] = input
          }}
          aria-label={label}
          autoComplete="off"
          enterKeyHint="search"
          spellCheck={false}
          role="combobox"
          aria-controls="suggestions"
          aria-expanded={open}
          aria-activedescendant={open && choice >= 0 ? 'option-' + choice : undefined}
          placeholder={origin ? 'Adresse de départ' : 'Où vas-tu ?'}
          value={open ? query : (place?.name ?? '')}
          maxLength={170}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              activate()
              e.currentTarget.blur()
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const i = Math.min(
                results.length - 1,
                Math.max(0, choice + (e.key === 'ArrowDown' ? 1 : -1)),
              )
              choose(i)
              document.getElementById('option-' + i)?.scrollIntoView({ block: 'nearest' })
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              if (!open) activate(kind)
              else if (results[choice < 0 ? 0 : choice] && (query || choice >= 0))
                take(results[choice < 0 ? 0 : choice])
              else if (query.length < 3) setError('Saisis une adresse ou une station.')
            }
          }}
          onFocus={() => {
            if (!open) activate(kind)
          }}
          onClick={() => {
            if (!open) activate(kind)
          }}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        {place || open ? (
          <button
            className="clear-input"
            aria-label={
              open
                ? query
                  ? 'Effacer la recherche'
                  : 'Fermer la recherche'
                : origin
                  ? 'Effacer le départ'
                  : 'Effacer l’arrivée'
            }
            onClick={() => {
              if (open && query) {
                activate(kind)
                inputs.current[kind]?.focus()
                return
              }
              if (!open) onFields({ ...fields, [kind]: undefined })
              activate()
            }}
          >
            <X size={16} />
          </button>
        ) : origin ? (
          <button
            aria-label="Utiliser ma position comme départ"
            title="Ma position"
            className="clear-input gps-quick"
            onClick={() => onGps(kind)}
          >
            <LocateFixed size={19} />
          </button>
        ) : null}
      </div>
    )
  }
  return (
    <div className="planner">
      <div className="fields-wrap" ref={box}>
        <div className="locations">
          {field('origin')}
          <span className="dash" />
          {field('destination')}
        </div>
        <button
          className="swap"
          title="Inverser le trajet"
          aria-label="Inverser le trajet"
          onClick={() => {
            activate()
            onFields({ origin: fields.destination, destination: fields.origin })
          }}
        >
          <ArrowUpDown size={18} />
        </button>
        {active && (
          <div
            className="suggestions"
            id="suggestions"
            role="listbox"
            aria-label="Résultats de recherche"
          >
            {!query && (
              <div className="quick-picks">
                <button onClick={() => onGps(active)}>
                  <Navigation size={16} />
                  {requesting ? 'Localisation…' : 'Ma position'}
                </button>
                <button onClick={() => onPick(active)}>
                  <MapPinned size={17} />
                  Sur la carte
                </button>
              </div>
            )}
            {!query && (
              <div className="suggest-label">
                {recent.length ? 'Récents et stations' : 'Stations populaires'}
                {recent.length > 0 && <button onClick={onClear}>Effacer</button>}
              </div>
            )}
            {results.map((p, i) => {
              const station = p.station ? tt.data.stations[p.station] : undefined
              return (
                <button
                  id={'option-' + i}
                  key={p.name + i}
                  role="option"
                  aria-selected={choice === i}
                  className="result"
                  onClick={() => take(p)}
                >
                  <span className="result-icon">
                    {station ? (
                      favorites.includes(station.id) ? (
                        <Star size={17} />
                      ) : (
                        <TramFront size={17} />
                      )
                    ) : (
                      <MapPin size={17} />
                    )}
                  </span>
                  <span className="result-copy">
                    <strong>{p.name}</strong>
                    <small>{p.detail}</small>
                  </span>
                  {station ? (
                    <div className="mini-badges">
                      {station.lines.map((l) => (
                        <Badge key={l} line={l} />
                      ))}
                    </div>
                  ) : (
                    <ChevronRight size={16} />
                  )}
                </button>
              )
            })}
            {busy && (
              <p className="search-status">
                <Search size={14} /> Recherche d’adresses…
              </p>
            )}
            {!busy && query && !results.length && !error && (
              <p className="search-status">
                {query.length < 3
                  ? 'Saisis au moins 3 caractères pour une adresse.'
                  : 'Aucun lieu trouvé. Essaie avec la commune.'}
              </p>
            )}
            {error && <p className="search-status">{error}</p>}
            {query && (
              <button className="from-map" onClick={() => onPick(active)}>
                <MapPinned size={16} />
                Choisir un point sur la carte
              </button>
            )}
          </div>
        )}
      </div>
      {!active && <JourneyTime choice={timing} />}
      <div className="line-picker">
        <span>Ligne</span>
        <Lines value={line} onChange={onLine} lines={tt.lines} />
      </div>
      <div className="plan-button">
        <button
          className="primary"
          onClick={() => {
            if (!fields.origin) {
              inputs.current.origin?.focus()
              return
            }
            if (timing.arriveBy != null && !fields.destination) {
              inputs.current.destination?.focus()
              return
            }
            onPlan()
          }}
        >
          {fields.origin && !fields.destination && timing.arriveBy == null ? (
            <>
              <MapPin size={18} />
              Trouver ma station
            </>
          ) : (
            <>
              <CornerUpRight size={19} strokeWidth={2.5} />
              Calculer l’itinéraire
            </>
          )}
        </button>
        {fields.origin && fields.destination && !active && (
          <DirectWalk from={fields.origin} to={fields.destination} pace={pace} open={onWalk} />
        )}
      </div>
      {fields.origin && !fields.destination && !active && timing.arriveBy == null && (
        <small className="helper">
          <Check size={14} /> Arrivée facultative pour rejoindre une station
        </small>
      )}
    </div>
  )
}

function DirectWalk({
  from,
  to,
  pace,
  open,
}: {
  from: Place
  to: Place
  pace: WalkingPace
  open: (walk: Walk) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController>(undefined)
  useEffect(() => {
    setBusy(false)
    setError('')
    return () => request.current?.abort()
  }, [from, to, pace])
  async function start() {
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    try {
      const result = await route(
        footPoint(from, to.coord),
        footPoint(to, from.coord),
        controller.signal,
        pace,
      )
      if (controller.signal.aborted) return
      if (result.distance < 1 || result.path.length < 2)
        setError('Les deux points rejoignent le même chemin. Choisis une autre adresse.')
      else open(result)
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Chemin indisponible.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <>
      <button className="walk-direct" type="button" disabled={busy} onClick={start}>
        <Footprints size={18} />
        {busy ? 'Calcul…' : 'Tout à pied'}
      </button>
      {error && (
        <span className="walk-direct-error" role="status">
          {error}
        </span>
      )}
    </>
  )
}
