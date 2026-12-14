import { placeLabels } from '../../shared/address'
import { tr, locale, localizedMessage } from '../../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpDown,
  Building2,
  GraduationCap,
  Hospital,
  Landmark,
  Map,
  ShoppingBag,
  Store,
  Trees,
  Utensils,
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
import { useDestinations } from '../useDestinations'
import { route } from '../routing'
import { footPoint } from '../city/access'
import { phoneLayout } from '../mobile'
import { Badge, Lines } from './Common'
import { JourneyTime, type TimeChoice } from './JourneyTime'
export type Field = 'origin' | 'destination'
export type Fields = Partial<Record<Field, Place>>
export function placeDetail(place: Place) {
  if (!place.kind || place.station) return place.detail
  const parts = place.detail.split(' · ')
  if (parts[0] === 'Numéro non localisé') parts[0] = tr('Numéro non localisé')
  else if (parts[0] === placeLabels[place.kind]) parts[0] = localizedMessage(parts[0])
  return parts.map((part) => part.replace(/^Près de /, tr('Près de') + ' ')).join(' · ')
}
export const stationPlace = (s: Station): Place => ({
  name: s.name,
  detail: s.city,
  coord: s.coord,
  station: s.id,
  source: 'station',
})
export function stationOptions(stations: Station[], query: string, favorites: string[]) {
  const q = normalize(query)
  const terms = q.split(' ')
  const priority = (s: Station) =>
    (normalize(s.name) === q ? 100 : normalize(s.name).startsWith(q) && q ? 30 : 0) +
    (favorites.includes(s.id) ? 12 : 0) +
    s.lines.length +
    (s.name === 'Gare Centrale' ? 3 : 0)
  return stations
    .filter((s) => {
      // A two-letter prefix like "Ri" should not bury Rive Gauche under
      // stations that happen to contain those letters inside a word.
      const fields = ' ' + normalize(s.name + ' ' + s.city + ' ' + s.lines.join(' '))
      return terms.every((t) => fields.includes(/^[a-z]{1,2}$/.test(t) ? ' ' + t : t))
    })
    .sort((a, b) => priority(b) - priority(a) || a.name.localeCompare(b.name, locale()))
}
const placeIcons = {
  mall: ShoppingBag,
  shop: Store,
  street: Map,
  address: MapPin,
  building: Building2,
  health: Hospital,
  food: Utensils,
  culture: Landmark,
  education: GraduationCap,
  civic: Landmark,
  sport: Building2,
  landmark: Landmark,
  transport: MapPin,
  park: Trees,
  locality: MapPin,
}
function placeKey(p: Place) {
  return p.station || p.name + '|' + p.coord.join(',')
}
type Props = {
  tt: Timetable
  fields: Fields
  line?: Line
  filters?: React.ReactNode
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
export function PlaceIcon({ origin }: { origin: boolean }) {
  return origin ? (
    <Circle className="from-icon" size={15} strokeWidth={3.5} />
  ) : (
    <MapPin className="to-icon" size={19} strokeWidth={2.5} />
  )
}
export function RouteFields({
  box,
  from,
  to,
  swap,
  children,
}: {
  box?: React.RefObject<HTMLDivElement | null>
  from: React.ReactNode
  to: React.ReactNode
  swap: () => void
  children?: React.ReactNode
}) {
  return (
    <div className="fields-wrap" ref={box}>
      <div className="locations">
        {from}
        <span className="dash" />
        {to}
      </div>
      <button
        className="swap"
        title={tr('Inverser le trajet')}
        aria-label={tr('Inverser le trajet')}
        onClick={swap}
      >
        <ArrowUpDown size={18} />
      </button>
      {children}
    </div>
  )
}
export function Planner({
  tt,
  fields,
  line,
  filters,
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
  const { options, busy, error } = useDestinations(!!active, query)
  const [selected, select] = useState<string>()
  const box = useRef<HTMLDivElement>(null)
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({})
  const activate = (field?: Field) => {
    setQuery('')
    select(undefined)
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
  const stations = stationOptions(Object.values(tt.data.stations), query, favorites)
  const searching = !!query.trim()
  const local = stations.slice(0, searching ? 5 : 3).map(stationPlace)
  const matches = options.filter(
    (p) => p.kind !== 'transport' || !local.some((s) => normalize(s.name) === normalize(p.name)),
  )
  const results = searching
    ? [...local, ...matches]
    : [...recent.slice(0, 3), ...local.filter((s) => !recent.some((p) => s.station === p.station))]
  const choice = selected ? results.findIndex((p) => placeKey(p) === selected) : -1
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
    const label = origin ? tr('Adresse de départ') : tr('Adresse ou station d’arrivée')
    return (
      <div className={'place-input' + (open ? ' focused' : '')}>
        <PlaceIcon origin={origin} />
        <input
          ref={(input) => {
            inputs.current[kind] = input
          }}
          aria-label={label}
          autoComplete="off"
          enterKeyHint="search"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="list"
          aria-controls={open ? 'suggestions' : undefined}
          aria-expanded={open}
          aria-activedescendant={open && choice >= 0 ? 'option-' + choice : undefined}
          placeholder={origin ? tr('Adresse de départ') : tr('Où vas-tu ?')}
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
              select(results[i] ? placeKey(results[i]) : undefined)
              document.getElementById('option-' + i)?.scrollIntoView({ block: 'nearest' })
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              if (!open) activate(kind)
              else if (choice >= 0) take(results[choice])
              else if (!selected && searching && results[0]) take(results[0])
            }
          }}
          onFocus={() => {
            if (!open) activate(kind)
          }}
          onClick={() => {
            if (!open) activate(kind)
          }}
          onChange={(e) => {
            select(undefined)
            setQuery(e.currentTarget.value)
          }}
        />
        {place || open ? (
          <button
            className="clear-input"
            aria-label={
              open
                ? query
                  ? tr('Effacer la recherche')
                  : tr('Fermer la recherche')
                : origin
                  ? tr('Effacer le départ')
                  : tr('Effacer l’arrivée')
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
            aria-label={tr('Utiliser ma position comme départ')}
            title={tr('Ma position')}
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
      <RouteFields
        box={box}
        from={field('origin')}
        to={field('destination')}
        swap={() => {
          activate()
          onFields({ origin: fields.destination, destination: fields.origin })
        }}
      >
        {active && (
          <div
            className="suggestions"
            id="suggestions"
            role="listbox"
            aria-label={tr('Résultats de recherche')}
          >
            {!searching && (
              <div className="quick-picks">
                <button onClick={() => onGps(active)}>
                  <Navigation size={16} />
                  {requesting ? tr('Localisation…') : tr('Ma position')}
                </button>
                <button onClick={() => onPick(active)}>
                  <MapPinned size={17} />
                  {tr('Sur la carte')}
                </button>
              </div>
            )}
            {!searching && (
              <div className="suggest-label">
                {recent.length ? tr('Récents et stations') : tr('Stations populaires')}
                {recent.length > 0 && <button onClick={onClear}>{tr('Effacer')}</button>}
              </div>
            )}
            {results.map((p, i) => {
              const station = p.station ? tt.data.stations[p.station] : undefined
              const Icon = p.kind ? (placeIcons[p.kind] ?? MapPin) : MapPin
              return (
                <button
                  id={'option-' + i}
                  key={placeKey(p)}
                  role="option"
                  aria-selected={choice === i}
                  className="result"
                  onClick={() => take(p)}
                >
                  <span className={'result-icon' + (p.kind === 'mall' ? ' shopping' : '')}>
                    {station ? (
                      favorites.includes(station.id) ? (
                        <Star size={17} />
                      ) : (
                        <TramFront size={17} />
                      )
                    ) : (
                      <Icon size={17} />
                    )}
                  </span>
                  <span className="result-copy">
                    <strong>{p.name}</strong>
                    <small>{placeDetail(p).replace(/\b(\d{4}) /g, '$1\u00a0')}</small>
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
            {busy && !results.length && (
              <p className="search-status" role="status">
                <Search size={14} />{' '}
                {/\b\d{1,3}[a-z]?\b/i.test(query)
                  ? tr('Vérification du numéro…')
                  : tr('Recherche d’adresses et de lieux…')}
              </p>
            )}
            {!busy && searching && !results.length && !error && (
              <p className="search-status">
                {query.trim().length < 3
                  ? tr('Continue à écrire pour élargir la recherche.')
                  : tr('Aucun lieu trouvé. Essaie avec la commune.')}
              </p>
            )}
            {error && !local.length && (
              <p className="search-status" role="status">
                {matches.length ? tr('Suggestions locales uniquement.') : error}
              </p>
            )}
            {searching && (
              <button className="from-map" onClick={() => onPick(active)}>
                <MapPinned size={16} />
                {tr('Choisir un point sur la carte')}
              </button>
            )}
          </div>
        )}
      </RouteFields>
      {!active && <JourneyTime choice={timing} />}
      <div className="line-picker">
        <span>{tr('Ligne')}</span>
        <Lines value={line} onChange={onLine} lines={tt.lines}>
          {filters}
        </Lines>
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
              {tr('Trouver ma station')}
            </>
          ) : (
            <>
              <CornerUpRight size={19} strokeWidth={2.5} />
              {tr('Calculer l’itinéraire')}
            </>
          )}
        </button>
        {fields.origin && fields.destination && !active && (
          <DirectWalk from={fields.origin} to={fields.destination} pace={pace} open={onWalk} />
        )}
      </div>
      {fields.origin && !fields.destination && !active && timing.arriveBy == null && (
        <small className="helper">
          <Check size={14} /> {tr('Arrivée facultative pour rejoindre une station')}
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
        setError(tr('Les deux points rejoignent le même chemin. Choisis une autre adresse.'))
      else open(result)
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : tr('Chemin indisponible.'))
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <>
      <button className="walk-direct" type="button" disabled={busy} onClick={start}>
        <Footprints size={18} />
        {busy ? tr('Calcul…') : tr('Tout à pied')}
      </button>
      {error && (
        <span className="walk-direct-error" role="status">
          {error}
        </span>
      )}
    </>
  )
}
