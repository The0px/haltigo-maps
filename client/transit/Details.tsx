import type { Preferences } from '../preferences'
import { useAndroid } from '../android'
import { followingOnDevice, TransitTracking, type SegmentChoice } from './TransitTracking'
import { type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ChevronRight,
  Clock3,
  CornerUpRight,
  Crosshair,
  Eye,
  X,
  Footprints,
  Map,
  Navigation,
  Route,
} from 'lucide-react'
import { tr } from '../../shared/i18n'
import { clock, dayLabel, duration, meters, today } from '../../shared/time'
import {
  serviceProgress,
  type BoardResult,
  type TransitStop,
  type RunInfo,
  type TripResult,
  type LineInfo,
  type Connection,
  type Passage,
} from '../../shared/transit'
import {
  Alerts,
  minuteDifference,
  LineBadge,
  TransportTime,
  TransportStop,
  operatorLabel,
  ServiceStatus,
} from './common'
import { ChoiceField } from '../components/ChoiceField'

export function StopActions({ choose }: { choose: (side: 'from' | 'to') => void }) {
  return (
    <div className="be-actions">
      <button className="soft-btn" onClick={() => choose('from')}>
        <Navigation size={17} />
        {tr('Partir d’ici')}
      </button>
      <button className="primary" onClick={() => choose('to')}>
        <CornerUpRight size={18} />
        {tr('Aller ici')}
      </button>
    </div>
  )
}
export function LineSummary({
  line,
  open,
  number,
  otherNumber,
}: {
  line: LineInfo
  open?: () => void
  number?: string
  otherNumber?: string
}) {
  const body = (
    <>
      <LineBadge line={line} number={number} />
      <span className="be-copy">
        <strong>{line.title}</strong>
        <small>
          {operatorLabel(line.operator)}
          {otherNumber && ' · ' + line.name + ' ' + otherNumber}
        </small>
      </span>
    </>
  )
  return open ? (
    <button className="be-row" onClick={open}>
      {body}
      <ChevronRight size={16} />
    </button>
  ) : (
    <div className="be-row">{body}</div>
  )
}
export function DepartureRow({ v, now, choose }: { v: Passage; now: number; choose: () => void }) {
  const planned = v.status === 'planned'
  return (
    <button className={'be-row be-departure ' + v.status} onClick={choose}>
      <LineBadge line={v.line} number={v.number} />
      <span className="be-copy">
        <strong>{v.destination}</strong>
        <ServiceStatus time={v} train={v.line.mode === 'train'} />
      </span>
      <span className="be-clock">
        <TransportTime time={v.departure} now={now} />
        {!planned && minuteDifference(v) !== 0 && <s>{clock(v.scheduled)}</s>}
      </span>
      <ChevronRight size={15} />
    </button>
  )
}
export function Departures({
  board,
  now,
  select,
  open,
  paging,
  chooseLine,
  line,
  showTime,
  at,
  choose,
}: {
  board: BoardResult
  now: number
  select: (s: TransitStop) => void
  open: (v: RunInfo) => void
  paging: (t: number) => void
  chooseLine: (v?: LineInfo) => void
  line?: LineInfo
  at?: number
  showTime: () => void
  choose: (side: 'from' | 'to') => void
}) {
  return (
    <>
      <StopActions choose={choose} />
      <div className="be-toolbar">
        <button className="be-choice" onClick={showTime}>
          <Clock3 size={16} />
          {at ? dayLabel(today(at), now) + ' ' + clock(at) : tr('Maintenant')}
        </button>
        <ChoiceField
          compact
          label={tr('Lignes')}
          value={line?.id || ''}
          options={[
            { value: '', label: tr('Toutes les lignes') },
            ...board.lines.map((l) => ({ value: l.id, label: l.name, detail: l.title })),
          ]}
          onChange={(id) => chooseLine(board.lines.find((l) => l.id === id))}
          search={tr('Rechercher')}
        />
      </div>
      {line && <LineSummary line={line} />}
      <Alerts data={board} />
      <div className="be-heading">
        <h3>{tr('Prochains départs')}</h3>
        {board.time && !at && (
          <small>
            {tr('Actualisé à')} {clock(board.time)}
          </small>
        )}
      </div>
      {board.departures.map((v) => (
        <DepartureRow v={v} key={v.day + v.ref + v.index} now={now} choose={() => open(v)} />
      ))}
      {!board.departures.length && (
        <p className="be-notice">{tr('Aucun passage dans les prochaines 24 h.')}</p>
      )}
      {board.next && (
        <button className="soft-btn be-full" onClick={() => paging(board.next!)}>
          {tr('Plus tard')}
          <ArrowRight size={17} />
        </button>
      )}
      {!!board.nearby.length && (
        <>
          <h3>{tr('Autres arrêts proches')}</h3>
          {board.nearby.map((s) => (
            <TransportStop key={s.id} stop={s} choose={() => select(s)} />
          ))}
        </>
      )}
    </>
  )
}
export function JourneyStops({
  trip,
  now,
  open,
  follow,
  following,
  line,
  selection,
  previewAt,
  seek,
  preferences,
}: {
  selection: SegmentChoice
  previewAt?: number
  seek: (at?: number) => void
  preferences: Preferences
  trip: TripResult
  now: number
  open: (s: TransitStop) => void
  follow: () => void
  following: boolean
  line: () => void
}) {
  const current = serviceProgress(trip, previewAt ?? now)
  const preview = previewAt != null
  const first = trip.calls[0].departure
  const last = trip.calls.at(-1)!.arrival
  const active = useAndroid()?.trip
  const tracking =
    !preview &&
    followingOnDevice(trip, active) &&
    active &&
    !active.away &&
    ['RIDE', 'ALIGHT'].includes(active.stage)
      ? active
      : undefined
  const position = tracking?.current ?? tracking?.index
  const focus =
    position != null && trip.calls[position]
      ? position
      : current && !current.done && !current.waiting
        ? current.index
        : -1
  const status = preview
    ? tr('Aperçu selon les horaires')
    : !current
      ? tr('Course supprimée')
      : current.done
        ? tr('Cette course est terminée.')
        : current.waiting
          ? tr('Départ') + ' · ' + clock(trip.calls[0].departure)
          : current.source === 'gps'
            ? tr('Position transmise')
            : current.source === 'network'
              ? tr('Position du réseau')
              : current.source === 'updated'
                ? tr('Horaires actualisés') + ' · ' + tr('Position estimée')
                : tr('D’après les horaires')
  return (
    <>
      <LineSummary line={trip.line} open={line} number={trip.number} otherNumber={trip.otherNumber} />
      <div className="be-summary">
        <div>
          <small>{tracking?.label || status}</small>
          {focus >= 0 && (
            <strong>
              {tracking?.current != null
                ? tr('Arrêt actuel')
                : !tracking && current?.atStop
                  ? tr('Arrêt estimé')
                  : tr('Prochain arrêt')}{' '}
              · {trip.calls[focus].stop.name}
            </strong>
          )}
          <span>
            {dayLabel(trip.day, now)} · {clock(trip.calls[0].departure)} –{' '}
            {clock(trip.calls.at(-1)!.arrival)}
            {trip.schematic || trip.line.mode === 'train' ? ' · ' + tr('Tracé indicatif') : ''}
          </span>
        </div>
        {focus >= 0 && (
          <button
            className="icon-btn"
            onClick={follow}
            aria-pressed={following}
            aria-label={following ? tr('Voir le parcours en entier') : tr('Centrer sur le véhicule')}
            title={following ? tr('Voir le parcours en entier') : tr('Centrer sur le véhicule')}
          >
            {following ? <Map size={19} /> : <Crosshair size={19} />}
          </button>
        )}
      </div>
      {preview ? (
        <div className="be-preview">
          <time>{clock(previewAt)}</time>
          <input
            type="range"
            min={first}
            max={last}
            step={1}
            value={previewAt}
            aria-label={tr('Aperçu du trajet')}
            aria-valuetext={clock(previewAt)}
            onChange={(e) => seek(e.currentTarget.valueAsNumber)}
          />
          <button className="icon-btn" aria-label={tr('Fermer')} onClick={() => seek()}>
            <X size={17} />
          </button>
        </div>
      ) : (
        <>
          {current && (current.done || current.waiting) && first < last && (
            <button className="be-quiet" onClick={() => seek(first)}>
              <Eye size={16} />
              {tr('Aperçu du trajet')}
            </button>
          )}
          <TransitTracking trip={trip} now={now} selection={selection} preferences={preferences} />
        </>
      )}
      <Alerts data={trip} />
      <div className="be-timeline" style={{ borderColor: trip.line.color }}>
        {trip.calls.map((c, i) => (
          <button
            className={
              'be-call ' +
              (focus === i ? 'current' : (focus > -1 ? i < focus : current?.done) ? 'past' : '')
            }
            key={i}
            onClick={() => open(c.stop)}
            aria-current={focus === i ? 'step' : undefined}
          >
            <span className="be-clock">
              {clock(i === trip.calls.length - 1 ? c.arrival : c.departure)}
            </span>
            <i style={{ borderColor: trip.line.color }} />
            <span className="be-copy">
              <strong>{c.stop.name}</strong>
              {(c.platform || c.status !== 'planned') && (
                <ServiceStatus time={c} train={trip.line.mode === 'train'} />
              )}
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
    </>
  )
}
export type WalkClick = (
  a: { coord: TransitStop['coord']; name: string },
  b: { coord: TransitStop['coord']; name: string },
  deadline?: number,
) => void
function WalkStep({ metres, walk, open }: { metres: number; walk: number; open: () => void }) {
  if (!metres) return null
  return (
    <button onClick={open} className="be-row walk">
      <Footprints size={18} />
      <span className="be-copy">
        <strong>
          {tr('À pied')} · {meters(metres)}
        </strong>
        <small>
          {tr('Temps de marche estimé')} · {duration(walk)}
        </small>
      </span>
      <ChevronRight size={16} />
    </button>
  )
}
export function Proposal({
  trip,
  selected,
  choose,
  open,
  walk,
  from,
  to,
  now,
  footStatus,
}: {
  trip: Connection
  selected: boolean
  choose: () => void
  open: (s: RunInfo) => void
  walk: WalkClick
  from: Parameters<WalkClick>[0]
  to: Parameters<WalkClick>[1]
  now: number
  footStatus?: ReactNode
}) {
  const n = trip.legs.length - 1
  return (
    <section className={'be-result' + (selected ? ' selected' : '')}>
      <button className="be-connection" onClick={choose} aria-expanded={selected}>
        <strong>
          <TransportTime now={now} time={trip.departure} />
          <ArrowRight size={18} />
          <TransportTime now={now} time={trip.arrival} />
          <small>{duration(trip.arrival - trip.departure)}</small>
        </strong>
        <span className="be-lines">
          {trip.legs.map((l, i) => (
            <LineBadge key={i} line={l.line} />
          ))}
        </span>
        <span className="be-description">
          {!n ? tr('Trajet direct') : n === 1 ? tr('1 changement') : tr('{0} changements', n)} ·{' '}
          {Array.from(new Set(trip.legs.map((l) => operatorLabel(l.line.operator)))).join(' + ')}
        </span>
      </button>
      {selected && (
        <div className="be-steps">
          {trip.legs.map((leg, i) => (
            <div key={i}>
              <WalkStep
                {...leg}
                open={() => walk(i ? trip.legs[i - 1].to.stop : from, leg.from.stop, leg.from.departure)}
              />
              <button className="be-leg" onClick={() => open(leg)}>
                <span>
                  <b>{clock(leg.from.departure)}</b>
                  <strong>{leg.from.stop.name}</strong>
                </span>
                <span>
                  <ArrowDown size={17} />
                  <span className="be-copy">
                    <span>
                      <LineBadge line={leg.line} number={leg.number} /> {leg.destination}
                    </span>
                    <ServiceStatus time={leg.from} train={leg.line.mode === 'train'} />
                  </span>
                  <ChevronRight size={18} />
                </span>
                <span>
                  <b>{clock(leg.to.arrival)}</b>
                  <strong>{leg.to.stop.name}</strong>
                </span>
              </button>
            </div>
          ))}
          <WalkStep {...trip} open={() => walk(trip.legs.at(-1)!.to.stop, to, trip.arrival)} />
          {footStatus}
          <button className="be-quiet" onClick={choose}>
            <Route size={16} />
            {tr('Montrer sur la carte')}
          </button>
        </div>
      )}
    </section>
  )
}
