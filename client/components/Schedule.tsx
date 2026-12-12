import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  LocateFixed,
  MapPinned,
  Search,
  Star,
  TramFront,
} from 'lucide-react'
import { clock, dayLabel, today } from '../../shared/time'
import { headsign, type Timetable, type Departure } from '../../shared/metro'
import type { Line, Station } from '../../shared/types'
import { Badge, DepartureRow, Favorite, Header, Lines, StationPicker } from './Common'
import { stationOptions } from './Planner'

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
        title={onlySaved ? 'Mes favoris' : 'Stations'}
        onBack={back}
        actions={
          <button
            className="icon-btn"
            aria-label="Uniquement mes favoris"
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
          aria-label="Rechercher une station"
          placeholder="Station ou commune"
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
            <h3>{onlySaved ? 'Aucun favori ici' : 'Aucune station trouvée'}</h3>
            {onlySaved && (
              <>
                <p>Utilise l’étoile d’une station pour la retrouver ici.</p>
                <button
                  className="soft-btn"
                  onClick={() => {
                    setOnlySaved(false)
                    setFilter(undefined)
                    setQuery('')
                  }}
                >
                  Voir toutes les stations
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
  const [dateMin, dateMax] = [tt.days[0], tt.days.at(-1)]
  useEffect(() => {
    container.current?.scrollTo(0, 0)
  }, [line, day, direction, all])
  useEffect(() => {
    setDirection('')
    setAll(false)
  }, [station.id, line])
  return (
    <>
      <Header
        title="Tous les horaires"
        onBack={onBack}
        actions={<Favorite active={favorite} onClick={toggle} />}
      />
      <div className="schedule-station">
        <div>
          <StationPicker station={station} onClick={onChoose} />
          <p>{station.city}</p>
        </div>
        <button
          className="icon-btn"
          title="Centrer sur la station"
          aria-label="Centrer sur la station"
          onClick={onFocus}
        >
          <LocateFixed size={19} />
        </button>
      </div>
      <div className="sub-filters">
        <Lines value={line} lines={station.lines} onChange={onLine} />
        <div className="quick-picks">
          <button onClick={onFrom}>
            <MapPinned size={16} />
            Partir d’ici
          </button>
          <button onClick={onTo}>
            <ArrowRight size={16} />Y aller
          </button>
        </div>
        <div className="date-direction">
          <label className="select-wrap">
            <CalendarDays size={16} />
            <input
              type="date"
              aria-label="Jour des horaires"
              min={dateMin}
              max={dateMax}
              value={day}
              onChange={(e) => {
                if (e.target.value) {
                  setDay(e.target.value)
                  setDirection('')
                  setAll(false)
                }
              }}
            />
          </label>
          <label className="select-wrap">
            <select
              aria-label="Direction"
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
            >
              <option value="">Tous les sens</option>
              {[...directions].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </label>
        </div>
      </div>
      <div className="sub-heading">
        <strong>
          {dayLabel(day, now, true)} · {filtered.length} départ{filtered.length !== 1 ? 's' : ''}
        </strong>
        {day === today(at) && (
          <button onClick={() => setAll(!all)}>{all ? 'À venir' : 'Journée entière'}</button>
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
            <h3>Aucun départ à afficher</h3>
            {next && (
              <button
                className="soft-btn"
                onClick={() => {
                  setDay(next.run.date)
                  setAll(true)
                }}
              >
                Prochain passage · {dayLabel(next.run.date, now)} {clock(next.visit.departure)}
                <ChevronRight size={16} />
              </button>
            )}
          </div>
        )}
        {filtered.some((d) => d.run.cancelled) && (
          <p className="hint">
            <CircleAlert size={14} /> Les courses supprimées sont exclues des itinéraires.
          </p>
        )}
      </div>
    </>
  )
}
