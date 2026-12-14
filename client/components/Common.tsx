import { tr } from '../../shared/i18n'
import { useContext, type ReactNode } from 'react'
import { MapAction } from '../mobile'
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Clock3,
  Map as MapIcon,
  Radio,
  Star,
  X,
} from 'lucide-react'
import { clock, dayLabel, minutes, today } from '../../shared/time'
import { color, headsign, type Departure } from '../../shared/metro'
import type { Line, Station } from '../../shared/types'

export function Badge({ line }: { line: Line }) {
  return (
    <span className={'line-badge ' + line} style={{ backgroundColor: color(line) }}>
      {line}
    </span>
  )
}
export function Lines({
  lines,
  value,
  onChange,
  children,
  all = !value,
}: {
  all?: boolean
  children?: ReactNode
  lines: Line[]
  value?: Line
  onChange: (l?: Line) => void
}) {
  return (
    <div className="lines" role="group" aria-label={tr('Choisir la ligne')}>
      <button className="all-lines" aria-pressed={all} onClick={() => onChange()}>
        {tr('Toutes')}
      </button>
      {lines.map((l) => (
        <button
          key={l}
          className={'line-button ' + l}
          aria-pressed={value === l}
          aria-label={tr('Ligne') + ' ' + l}
          title={tr('Uniquement la ligne') + ' ' + l}
          style={{ '--route': color(l) } as React.CSSProperties}
          onClick={() => onChange(l)}
        >
          {l}
        </button>
      ))}
      {children}
    </div>
  )
}
export function Header({
  title,
  onBack,
  actions,
  onMap,
}: {
  title: ReactNode
  onBack: () => void
  actions?: ReactNode
  onMap?: () => void
}) {
  const map = useContext(MapAction)
  return (
    <header className="page-head">
      <button className="icon-btn" onClick={onBack} aria-label={tr('Retour')}>
        <ArrowLeft size={21} />
      </button>
      <h2 tabIndex={-1}>{title}</h2>
      {(!map || !onMap) && actions}
      {map && (
        <button
          className="map-button"
          type="button"
          onClick={onMap ?? map}
          aria-label={tr('Voir la carte')}
        >
          <MapIcon size={18} />
          <span>{tr('Carte')}</span>
        </button>
      )}
    </header>
  )
}
export function Favorite({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      className="icon-btn star"
      onClick={onClick}
      aria-label={active ? tr('Retirer des favoris') : tr('Ajouter aux favoris')}
      aria-pressed={active}
    >
      <Star size={20} fill={active ? '#ffcd24' : 'none'} />
    </button>
  )
}
export function Close({ onClick }: { onClick: () => void }) {
  return (
    <button className="icon-btn" aria-label={tr('Fermer')} onClick={onClick}>
      <X size={20} />
    </button>
  )
}
export function StationPicker({
  station,
  onClick,
}: {
  station: Pick<Station, 'name'>
  onClick: () => void
}) {
  return (
    <button
      className="station-select"
      onClick={onClick}
      aria-label={tr('Changer de station,') + ' ' + station.name}
    >
      <h2>{station.name}</h2>
      <ChevronDown size={17} strokeWidth={2.5} />
    </button>
  )
}
export function DepartureRow({
  item,
  onClick,
  at,
  now,
  full = false,
  following,
}: {
  item: Departure
  onClick: () => void
  at: number
  now: number
  full?: boolean
  following?: Departure
}) {
  const { run, visit: v } = item
  const cancelled = run.cancelled || v.skipped
  const difference = Math.round((v.departure - v.scheduled) / 60)
  const when = minutes(v.departure - at)
  const countdown = !full && when < 60 && today(at) === today(v.departure)
  const delayed = !cancelled && difference !== 0
  const isNextDay = today(v.departure) !== today(at)
  return (
    <button
      className={'dep-row' + (cancelled ? ' cancelled' : '') + (full ? ' all-dep' : '')}
      onClick={onClick}
    >
      <Badge line={run.line} />
      <div className="dep-dest">
        <strong>{headsign(run.pattern)}</strong>
        <span>
          {cancelled ? (
            v.skipped ? (
              tr('Arrêt non desservi')
            ) : (
              tr('Supprimé')
            )
          ) : delayed ? (
            <span className={difference > 0 ? 'late' : 'early'}>
              {difference > 0 ? '+' : ''}
              {difference} {tr('min · prévu à')} {clock(v.scheduled)}
            </span>
          ) : isNextDay ? (
            dayLabel(today(v.departure), now)
          ) : following ? (
            tr('Puis') + ' ' + clock(following.visit.departure)
          ) : v.updated ? (
            tr('Horaire actualisé')
          ) : full ? null : (
            tr('Horaire prévu')
          )}
        </span>
      </div>
      <div className="dep-when">
        <strong>
          {v.updated && !cancelled && <Radio className="live-wave" size={14} />}
          {countdown && !cancelled ? (
            <>
              {when === 0 ? tr('Imminent') : when} {when > 0 && <small>{tr('min')}</small>}
            </>
          ) : (
            clock(v.departure)
          )}
        </strong>
        {countdown && !cancelled && <span>{clock(v.departure)}</span>}
      </div>
      <ChevronRight className="row-chevron" size={16} />
    </button>
  )
}
export function TimeChip({
  compact,
  at,
  now,
  preview,
  connected,
  offline,
  onClick,
}: {
  at: number
  now: number
  compact?: boolean
  preview: boolean
  connected: boolean
  offline: boolean
  onClick?: () => void
}) {
  const contents = (
    <>
      {preview ? (
        <>
          <Clock3 size={18} />
          <span>
            <b>{compact ? tr('Aperçu du trajet') : tr('Aperçu')}</b>
            {!compact && (
              <>
                <em>·</em>
                {dayLabel(today(at), now)} {clock(at)}
              </>
            )}
          </span>
        </>
      ) : (
        <>
          <span className={'signal ' + (connected ? 'online' : '')} />
          <span>
            <b>{offline ? tr('Hors ligne') : connected ? tr('En direct') : tr('Sans direct')}</b>
            <em>·</em>
            {clock(at)}
          </span>
        </>
      )}
    </>
  )
  return onClick ? (
    <button className="time-chip" onClick={onClick} aria-label={tr('Modifier la date et l’heure')}>
      {contents}
      <ChevronDown size={16} />
    </button>
  ) : (
    <div className="time-chip">{contents}</div>
  )
}
