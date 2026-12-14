import { tr } from '../../shared/i18n'
import { MapAction } from '../mobile'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  CircleAlert,
  LocateFixed,
  MapPinned,
  Search,
  SlidersHorizontal,
  Star,
  TramFront,
} from 'lucide-react'
import { clock, dayLabel, today } from '../../shared/time'
import { headsign, type Timetable, type Departure } from '../../shared/metro'
import type { Line, Station } from '../../shared/types'
import { Badge, DepartureRow, Favorite, Header, Lines, StationPicker } from './Common'
import { DateField } from './Calendar'
import { ChoiceField } from './ChoiceField'
import { stationOptions } from './Planner'
import { PlansButton } from './PlansButton'

export function Stations({
  tt,
  saved,
  favorites,
  select,
  back,
  toggle,
}: {
  tt: Timetable
  saved: boolean
  favorites: string[]
  select: (s: Station) => void
  back: () => void
  toggle: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [onlySaved, setOnlySaved] = useState(saved)
  const [filter, setFilter] = useState<Line>()
  const stations = stationOptions(Object.values(tt.data.stations), query, favorites).filter(
    (s) => (!onlySaved || favorites.includes(s.id)) && (!filter || s.lines.includes(filter)),
  )
  return (
    <>
      <Header
        title={onlySaved ? tr('Mes favoris') : tr('Stations')}
        onBack={back}
        actions={
          <button
            className="icon-btn"
            aria-label={tr('Uniquement mes favoris')}
            aria-pressed={onlySaved}
            onClick={() => setOnlySaved(!onlySaved)}
          >
            <Star size={20} fill={onlySaved ? 'var(--yellow)' : 'none'} />
          </button>
        }
      />
      <div className="filter-field">
        <Search size={17} />
        <input
          aria-label={tr('Rechercher une station')}
          placeholder={tr('Station ou commune')}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </div>
      <div className="sub-filters">
        <Lines value={filter} lines={tt.lines} onChange={setFilter} />
      </div>
      <div className="content-scroll">
        {stations.map((s) => (
          <div key={s.id} className="station-choice">
            <button className="result" onClick={() => select(s)}>
              <span className="result-copy">
                <strong>{s.name}</strong>
                <small>{s.city}</small>
              </span>
              <div className="mini-badges">
                {s.lines.map((l) => (
                  <Badge key={l} line={l} />
                ))}
              </div>
            </button>
            <Favorite active={favorites.includes(s.id)} onClick={() => toggle(s.id)} />
          </div>
        ))}
        {!stations.length && (
          <div className="empty">
            <Star />
            <h3>{onlySaved ? tr('Aucun favori ici') : tr('Aucune station trouvée')}</h3>
            {onlySaved && (
              <>
                <p>{tr('Utilise l’étoile d’une station pour la retrouver ici.')}</p>
                <button
                  className="soft-btn"
                  onClick={() => {
                    setOnlySaved(false)
                    setFilter(undefined)
                    setQuery('')
                  }}
                >
                  {tr('Voir toutes les stations')}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </>
  )
}

type ScheduleProps = {
  tt: Timetable
  station: Station
  at: number
  now: number
  line?: Line
  favorite: boolean
  toggle: () => void
  onLine: (l?: Line) => void
  onChoose: () => void
  onDepart: (d: Departure) => void
  onBack: () => void
  onTo: () => void
  onFrom: () => void
  onFocus: () => void
}
export function Schedule({
  tt,
  station,
  at,
  now,
  line,
  favorite,
  toggle,
  onLine,
  onChoose,
  onDepart,
  onBack,
  onTo,
  onFrom,
  onFocus,
}: ScheduleProps) {
  const mobileMap = useContext(MapAction)
  const [filters, setFilters] = useState(false)
  const star = <Favorite active={favorite} onClick={toggle} />
  const [day, setDay] = useState(() => tt.nextAt(station.id, at, line, 1)[0]?.run.date ?? today(at))
  const [direction, setDirection] = useState('')
  const [all, setAll] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const departures = useMemo(() => tt.atStation(station.id, day, line), [station.id, day, line, tt])
  const directions = new Map(departures.map((d) => [d.run.pattern.destination, headsign(d.run.pattern)]))
  const matching = departures.filter((d) => !direction || direction === d.run.pattern.destination)
  const future = matching.filter((d) => d.visit.departure >= at - 10)
  const filtered = all || day !== today(at) ? matching : future
  const next = tt
    .nextAt(station.id, at, line, 2, direction)
    .find((d) => d.visit.board && !d.run.cancelled)
  useEffect(() => {
    container.current?.scrollTo(0, 0)
  }, [line, day, direction, all])
  useEffect(() => {
    setDirection('')
    setAll(false)
  }, [station.id, line])
  useEffect(() => setFilters(false), [station.id])
  return (
    <>
      <Header title={tr('Tous les horaires')} onBack={onBack} actions={star} onMap={onFocus} />
      <div className="schedule-station">
        <div>
          <StationPicker station={station} onClick={onChoose} />
          <p className="station-area">
            {station.city}
            <PlansButton station={station} line={line || undefined} />
          </p>
        </div>
        {mobileMap ? (
          star
        ) : (
          <button
            className="icon-btn"
            title={tr('Centrer sur la station')}
            aria-label={tr('Centrer sur la station')}
            onClick={onFocus}
          >
            <LocateFixed size={19} />
          </button>
        )}
      </div>
      <div className="sub-filters">
        <div className="quick-picks">
          <button onClick={onFrom}>
            <MapPinned size={16} />
            {tr('Partir d’ici')}
          </button>
          <button onClick={onTo}>
            <ArrowRight size={16} />
            {tr('Y aller')}
          </button>
          {mobileMap && (
            <button
              aria-expanded={filters}
              aria-controls="schedule-filters"
              onClick={() => setFilters(!filters)}
              aria-label={tr('Filtres des horaires')}
            >
              <SlidersHorizontal size={17} /> {tr('Filtres')}
            </button>
          )}
        </div>
        {mobileMap && !filters && (line || direction) && (
          <div className="active-filters">
            {line && <Badge line={line} />}
            <span>
              {direction ? tr('Vers') + ' ' + directions.get(direction) : tr('Toutes les directions')}
            </span>
          </div>
        )}
        <div id="schedule-filters" className="schedule-filters" hidden={!!mobileMap && !filters}>
          <Lines value={line} lines={station.lines} onChange={onLine} />
          <div className="date-direction">
            <DateField
              label={tr('Jour des horaires')}
              day={day}
              min={tt.days[0]}
              max={tt.days.at(-1)!}
              now={now}
              onChange={(date) => {
                setDay(date)
                setDirection('')
                setAll(false)
              }}
            />
            <ChoiceField
              label={tr('Direction')}
              value={direction}
              onChange={setDirection}
              options={[
                { value: '', label: tr('Tous les sens') },
                ...[...directions].map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
        </div>
      </div>
      <div className="sub-heading">
        <strong>
          {dayLabel(day, now, true)} · {filtered.length}{' '}
          {tr(filtered.length === 1 ? 'départ' : 'départs')}
        </strong>
        {day === today(at) && (
          <button onClick={() => setAll(!all)}>{all ? tr('À venir') : tr('Journée entière')}</button>
        )}
      </div>
      <div className="content-scroll" ref={container}>
        {filtered.map((d) => (
          <DepartureRow
            key={d.run.key + d.visit.index}
            item={d}
            onClick={() => onDepart(d)}
            at={at}
            now={now}
            full
          />
        ))}
        {!filtered.length && (
          <div className="empty">
            <TramFront size={27} />
            <h3>{tr('Aucun départ à afficher')}</h3>
            {next && (
              <button
                className="soft-btn"
                onClick={() => {
                  setDay(next.run.date)
                  setAll(true)
                }}
              >
                {tr('Prochain passage ·')} {dayLabel(next.run.date, now)} {clock(next.visit.departure)}
                <ChevronRight size={16} />
              </button>
            )}
          </div>
        )}
        {filtered.some((d) => d.run.cancelled) && (
          <p className="hint">
            <CircleAlert size={14} /> {tr('Les courses supprimées sont exclues des itinéraires.')}
          </p>
        )}
      </div>
    </>
  )
}
