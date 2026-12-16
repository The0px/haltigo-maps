import { LegDetails } from '../components/TripOptions'
import type { Preferences } from '../preferences'
import { useAndroid } from '../android'
import { followingOnDevice, TransitTracking } from './TransitTracking'
import type { TripSection, SegmentChoice } from '../../shared/segment'
import { useState, useEffect, type ReactNode } from 'react'
import { useStandard } from '../map/standard'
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
  Layers,
  Navigation,
  Route,
} from 'lucide-react'
import { tr } from '../../shared/i18n'
import { journeyPhase, positionLabel } from './live'
import { clock, dayLabel, duration, meters, today } from '../../shared/time'
import {
  serviceProgress,
  nextPassageTime,
  recentRoadEstimate,
  currentDeparture,
  displayedCoord,
  type MovingService,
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
  CallClock,
  LineBadge,
  TransportStop,
  operatorLabel,
  ServiceStatus,
  roadOutlook,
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
  return (
    <button className={'be-row be-departure ' + v.status} onClick={choose}>
      <LineBadge line={v.line} number={v.number} />
      <span className="be-copy">
        <strong>{v.destination}</strong>
        <ServiceStatus time={v} now={now} train={v.line.mode === 'train'} />
      </span>
      <CallClock call={v} now={now} />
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
  const departures = board.departures.filter((d) => currentDeparture(d, now))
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
      {departures.map((v) => (
        <DepartureRow v={v} key={v.day + v.ref + v.index} now={now} choose={() => open(v)} />
      ))}
      {!departures.length && (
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
// Keep the layer on the map when the phone sheet switches to its compact view.
export function useRoadLayer(available: boolean) {
  const view = useStandard()
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!active || !view || !available) return
    view.surface.setTraffic(true)
    return () => view.surface.setTraffic(false)
  }, [active, view, available])
  if (!view || !available) return null
  return (
    <button
      type="button"
      className="soft-btn"
      aria-label={tr('Trafic routier')}
      aria-pressed={active}
      onClick={() => setActive(!active)}
    >
      <Layers size={18} />
      {tr('Trafic')}
    </button>
  )
}

export function JourneyStops({
  underground,
  roadLayer,
  showInbound,
  section,
  toggleSection,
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
  underground: boolean
  roadLayer: ReactNode
  showInbound: () => void
  section: TripSection
  toggleSection: () => void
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
  const { from, to, departure: first, arrival: last, partial, playable } = section
  const onTrip = !partial || (now >= first && now <= last)
  const { ended, later, message } = journeyPhase(trip.line, section, current, now)
  const active = useAndroid()?.trip
  const tracking =
    !preview &&
    onTrip &&
    followingOnDevice(trip, active) &&
    active &&
    !active.away &&
    ['RIDE', 'ALIGHT'].includes(active.stage)
      ? active
      : undefined
  const position = tracking?.current ?? tracking?.index
  const activeIndex =
    position != null && trip.calls[position]
      ? position
      : current && !current.done && !current.waiting && !current.uncertainNext
        ? current.index
        : -1
  const focus = (preview || onTrip) && activeIndex >= from && activeIndex <= to ? activeIndex : -1
  const live =
    !preview &&
    onTrip &&
    !ended &&
    !later &&
    playable &&
    (current?.source === 'gps' || current?.source === 'network')
  const missing =
    !preview &&
    trip.line.operator === 'tec' &&
    !live &&
    !tracking &&
    !later &&
    !ended &&
    !current?.pendingDeparture
  const call = focus >= 0 && !missing ? trip.calls[focus] : undefined
  const departing = focus < to && !!(current?.atStop || current?.pendingDeparture)
  const passage =
    call && !preview && !ended && !later ? nextPassageTime(call, now, departing) : undefined
  const estimate = call && !preview ? recentRoadEstimate(call, now, !departing) : undefined
  const status = preview
    ? tr('Aperçu selon les horaires')
    : (message ??
      ((current?.source === 'gps' || current?.source === 'network') && trip.vehicle
        ? positionLabel(current.source, !!current.coast) +
          ' · ' +
          tr('Signal il y a {0} s', Math.max(0, now - trip.vehicle.time))
        : trip.line.operator === 'tec'
          ? tr('Position indisponible')
          : current?.source === 'updated'
            ? tr('Horaires actualisés') + ' · ' + tr('Position estimée')
            : tr('D’après les horaires') + ' · ' + tr('Position estimée')))
  return (
    <>
      <LineSummary
        line={partial ? { ...trip.line, title: tr('Vers') + ' ' + trip.destination } : trip.line}
        open={line}
        number={trip.number}
        otherNumber={trip.otherNumber}
      />
      <div
        className="be-summary"
        data-tunnel={underground || undefined}
        data-live={(live && !current?.coast) || undefined}
      >
        <div>
          <small>
            {underground && tr('Dans le tunnel') + ' · '}
            {tracking?.label || status}
          </small>
          {call ? (
            <>
              <span className="be-location">
                {tracking?.current != null
                  ? tr('Arrêt actuel')
                  : !tracking && current?.pendingDeparture
                    ? tr('Gare')
                    : !tracking && current?.atStop
                      ? live && !current.coast
                        ? tr('À l’arrêt')
                        : tr('Arrêt estimé')
                      : tr('Prochain arrêt')}
              </span>
              <strong>
                {call.stop.name}
                {passage != null && (
                  <time>
                    {call.estimated || (estimate?.delay ?? 0) >= 60 ? '≈ ' : ''}
                    {clock(passage)}
                  </time>
                )}
              </strong>
              {!preview && !ended && !later && (passage == null || estimate) && (
                <b className="be-road">
                  {passage == null ? tr('Horaire à confirmer') : roadOutlook(call, now, !departing)}
                </b>
              )}
            </>
          ) : missing && current && playable ? (
            <p>{tr('Retrouve les horaires ci-dessous. Le suivi reprendra au prochain signal.')}</p>
          ) : (
            partial && (
              <strong>
                {trip.calls[from].stop.name} → {trip.calls[to].stop.name}
              </strong>
            )
          )}
          <span>
            {(!later || preview) && dayLabel(today(first), now) + ' · '}
            {clock(first)} – {today(last) !== today(first) && dayLabel(today(last), now) + ' · '}
            {clock(last)}
            {trip.schematic || trip.line.mode === 'train' ? ' · ' + tr('Tracé indicatif') : ''}
          </span>
        </div>
      </div>
      {current && playable && !preview && partial && later && !current.waiting && !current.done && (
        <button className="be-inbound" type="button" onClick={showInbound}>
          <Crosshair size={17} />
          <span>
            {tr('Voir le véhicule')} · {trip.calls[current.index].stop.name}
          </span>
          <ChevronRight size={16} />
        </button>
      )}
      {current && playable && focus >= 0 && (
        <div className="be-views">
          <button type="button" className="soft-btn" onClick={follow} disabled={missing && !following}>
            {following ? <Map size={19} /> : <Crosshair size={19} />}
            <span>{following ? tr('Tout le trajet') : tr('Suivre sur la carte')}</span>
          </button>
          {roadLayer}
        </div>
      )}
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
          {current && (ended || later) && playable && (
            <button className="be-quiet" onClick={() => seek(first)}>
              <Eye size={16} />
              {tr('Aperçu du trajet')}
            </button>
          )}
          <TransitTracking trip={trip} now={now} selection={selection} preferences={preferences} />
        </>
      )}
      <Alerts data={trip} />
      {section.limited && (
        <button className="be-quiet" onClick={toggleSection}>
          <Route size={16} />{' '}
          {partial ? tr('Voir les {0} arrêts', trip.calls.length) : tr('Revenir à mon trajet')}
        </button>
      )}
      <div className="be-timeline" style={{ borderColor: trip.line.color }}>
        {trip.calls.map((c, i) =>
          i < from || i > to ? null : (
            <button
              className={
                'be-call ' + (focus === i ? 'current' : (focus > -1 ? i < focus : ended) ? 'past' : '')
              }
              key={i}
              onClick={() => open(c.stop)}
              aria-current={focus === i ? 'step' : undefined}
            >
              <CallClock call={c} arrival={i === to} estimateAt={preview ? undefined : now} />
              <i style={{ borderColor: trip.line.color }} />
              <span className="be-copy">
                <strong>{c.stop.name}</strong>
                {(c.platform ||
                  c.status !== 'planned' ||
                  (!preview && recentRoadEstimate(c, now, i === to))) && (
                  <ServiceStatus
                    time={c}
                    now={now}
                    preview={preview}
                    arrival={i === to}
                    train={trip.line.mode === 'train'}
                  />
                )}
              </span>
              <ChevronRight size={16} />
            </button>
          ),
        )}
      </div>
    </>
  )
}
export type WalkClick = (
  a: { coord: TransitStop['coord']; name: string },
  b: { coord: TransitStop['coord']; name: string },
  deadline?: number,
) => void
function street(stop: TransitStop, access?: TransitStop['coord']) {
  return { name: stop.name, coord: access ?? stop.coord }
}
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
  showVehicle,
  open,
  walk,
  from,
  to,
  now,
  footStatus,
}: {
  trip: Connection
  showVehicle: (v: MovingService) => void
  open: (s: RunInfo) => void
  walk: WalkClick
  from: Parameters<WalkClick>[0]
  to: Parameters<WalkClick>[1]
  now: number
  footStatus?: ReactNode
}) {
  const n = trip.legs.length - 1
  const walking = trip.walk || trip.legs.some((l) => l.walk)
  const day = today(trip.departure)
  return (
    <section className="be-result">
      <div className="be-connection">
        <span className="be-description">
          {dayLabel(day, now)} ·{' '}
          {!n ? tr('Trajet direct') : n === 1 ? tr('1 changement') : tr('{0} changements', n)} ·{' '}
          {Array.from(new Set(trip.legs.map((l) => operatorLabel(l.line.operator)))).join(' + ')} ·{' '}
          {duration(trip.arrival - trip.departure)}
        </span>
        {!!walking && (
          <strong>
            {clock(trip.departure)}
            <ArrowRight size={16} />
            {today(trip.arrival) !== day && dayLabel(today(trip.arrival), now) + ' '}
            {clock(trip.arrival)}
          </strong>
        )}
      </div>
      {!!trip.alerts?.length && <Alerts data={{ alerts: trip.alerts }} />}
      <div className="be-steps">
        {trip.legs.map((leg, i) => (
          <div key={i}>
            <WalkStep
              {...leg}
              open={() =>
                walk(
                  i ? trip.legs[i - 1].to.stop : from,
                  street(leg.from.stop, leg.access),
                  leg.from.departure,
                )
              }
            />
            <button className="be-leg" onClick={() => open(leg)}>
              <span>
                <CallClock call={leg.from} />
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
              </span>
              <span>
                <CallClock call={leg.to} arrival />
                <span className="be-copy">
                  <strong>{leg.to.stop.name}</strong>
                  {(leg.to.status === 'updated' || leg.to.plannedPlatform) && (
                    <ServiceStatus time={leg.to} arrival train={leg.line.mode === 'train'} />
                  )}
                </span>
              </span>
              {leg.updatedAt && now - leg.updatedAt < 300 && (
                <span className="be-updated">
                  <Clock3 size={14} />
                  {tr('Horaires actualisés à {0}', clock(leg.updatedAt))}
                </span>
              )}
              <LegDetails />
            </button>
            {leg.vehicle && displayedCoord(leg.vehicle, now) && (
              <button className="be-inbound" type="button" onClick={() => showVehicle(leg.vehicle!)}>
                <Crosshair size={17} />
                <span>
                  {tr('Voir le véhicule')}
                  <small>
                    {positionLabel(leg.vehicle.source, !!leg.vehicle.trace?.coast)} · {leg.vehicle.next}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            )}
          </div>
        ))}
        <WalkStep
          {...trip}
          open={() => walk(street(trip.legs.at(-1)!.to.stop, trip.access), to, trip.arrival)}
        />
        {footStatus}
      </div>
    </section>
  )
}
