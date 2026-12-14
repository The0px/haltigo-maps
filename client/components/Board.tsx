import { tr } from '../../shared/i18n'
import { CalendarDays, ChevronRight, Clock3 } from 'lucide-react'
import type { Station } from '../../shared/types'
import { type Departure, type Timetable } from '../../shared/metro'
import { today, dayLabel } from '../../shared/time'
import { DepartureRow, Favorite, StationPicker } from './Common'

export function Board({
  tt,
  station,
  at,
  now,
  line,
  selectStation,
  showSchedule,
  openRun,
  favorite,
  toggleFavorite,
}: {
  tt: Timetable
  station: Station
  at: number
  now: number
  line?: string
  selectStation: () => void
  showSchedule: () => void
  openRun: (dep: Departure) => void
  favorite: boolean
  toggleFavorite: () => void
}) {
  const list = tt.nextAt(station.id, at, line, 8).filter((v) => !v.run.cancelled && v.visit.board)
  const picks: Departure[] = []
  for (const dep of list) {
    if (picks.length === 3) break
    if (
      picks.every((d) =>
        line ? d.run.pattern.destination !== dep.run.pattern.destination : d.run.line !== dep.run.line,
      )
    )
      picks.push(dep)
  }
  for (const dep of list) {
    if (picks.length === 3) break
    if (!picks.includes(dep)) picks.push(dep)
  }
  picks.sort((a, b) => a.visit.departure - b.visit.departure)
  const day = picks.length ? today(picks[0].visit.departure) : today(at)
  return (
    <BoardCard {...{ station, selectStation, showSchedule, day, now, favorite, toggleFavorite }}>
      {picks.map((d) => (
        <DepartureRow
          key={d.run.key}
          item={d}
          at={at}
          now={now}
          onClick={() => openRun(d)}
          following={list.find(
            (item) =>
              item.run.line === d.run.line &&
              item.run.pattern.destination === d.run.pattern.destination &&
              item.visit.departure > d.visit.departure &&
              today(item.visit.departure) === today(d.visit.departure),
          )}
        />
      ))}
      {!picks.length && (
        <p className="hint">
          {today(now) > tt.days.at(-1)!
            ? tr('Les horaires locaux ont expiré. Vérifie ta connexion et actualise les données.')
            : tr('Aucun départ publié pour cette sélection.')}
        </p>
      )}
    </BoardCard>
  )
}

export function BoardCard({
  station,
  selectStation,
  showSchedule,
  day,
  now,
  favorite,
  toggleFavorite,
  children,
}: {
  station: Pick<Station, 'name'>
  selectStation: () => void
  showSchedule: () => void
  day?: string
  now: number
  favorite: boolean
  toggleFavorite?: () => void
  children: React.ReactNode
}) {
  return (
    <section className="card board">
      <div className="board-head">
        <div>
          <div className="eyebrow">
            <Clock3 size={14} /> {tr('Prochains départs')}
            {day && day !== today(now) && <span>· {dayLabel(day, now)}</span>}
          </div>
          <StationPicker station={station} onClick={selectStation} />
        </div>
        {toggleFavorite && <Favorite active={favorite} onClick={toggleFavorite} />}
      </div>
      <div className="dep-list">{children}</div>
      <button className="board-more" onClick={showSchedule}>
        <CalendarDays size={17} />
        {tr('Voir tous les départs')}
        <ChevronRight size={17} />
      </button>
    </section>
  )
}
