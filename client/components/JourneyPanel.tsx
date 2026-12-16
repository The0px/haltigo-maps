import { ProgressWave } from './ProgressWave'
import { WalkingNotice } from './WalkingNotice'
import { tr, locale } from '../../shared/i18n'
import { motionReduced } from '../motion'
import type { OpenWalk, Leg } from '../walk/course'
import { LegDetails, TripHeader, TripOptions } from './TripOptions'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock3,
  Footprints,
  LocateFixed,
  MapPin,
  Navigation,
  ScanEye,
  Route,
  TriangleAlert,
  TramFront,
  X,
} from 'lucide-react'
import type { Line, Walk } from '../../shared/types'
import { arrivalMinute, clock, dayLabel, duration, meters, today } from '../../shared/time'
import { color, headsign, type Departure, type Timetable } from '../../shared/metro'
import { concernsRide } from '../../shared/alerts'
import type { RouteState } from '../routing'
import { recentRides, requiresPreview, type Ride, stepText } from '../../shared/journey'
import { ChoiceField } from './ChoiceField'
import { VoiceTrial } from './RunPanel'
import { AndroidResume } from './AndroidControls'
import { androidAvailable, AndroidJourney } from './AndroidJourney'
import { MarginPicker } from './Preferences'
import { Badge, DepartureRow, Header, Lines } from './Common'
import type { Fields } from './Planner'
import { ArrivalStatus, type TimeChoice } from './JourneyTime'

type Common = { tt: Timetable; now: number; at: number }
type Props = Common & {
  state: RouteState
  line?: Line
  fields: Fields
  onLine: (v?: Line) => void
  back: () => void
  openRide: (ride: Ride) => void
  openRun: (dep: Departure) => void
  walking: boolean
  beginWalk: () => void
  openWalk: OpenWalk
  gpsError: string
  viewSchedule: (id: string) => void
  setMargin: (seconds: number) => void
  margin: number
  traffic: () => void
  focusWalk: (walk: Walk, reveal?: boolean) => void
  timing: TimeChoice
  board: (ride: Ride) => void
  testVoice: (ride: Ride) => void
  preview: boolean
}
function Loading() {
  return (
    <div className="empty" role="status">
      <ProgressWave />
      <h3>{tr('Calcul du trajet…')}</h3>
      <p>{tr('Comparaison des chemins à pied et des prochains départs.')}</p>
    </div>
  )
}
export function WalkLeg({
  path,
  from,
  to,
  focus,
  active,
  progress,
  stationArrival,
  leg: direction,
  openWalk,
  canStart,
}: {
  leg: Leg
  openWalk: OpenWalk
  canStart?: boolean
  path: Walk
  from: string
  to: string
  focus: (w: Walk, reveal?: boolean) => void
  active: boolean
  progress?: RouteState['walkState']
  stationArrival?: number
}) {
  const [expanded, setExpanded] = useState(false)
  const leg = useRef<HTMLDivElement>(null)
  const reveal = useRef(false)
  useEffect(() => {
    if (!expanded || !reveal.current) return
    reveal.current = false
    const node = leg.current
    const panel = node?.closest('[data-screen="panel"] .page')
    if (!panel || !node) return
    const end =
      panel.querySelector('.bottom-actions')?.getBoundingClientRect().top ??
      panel.getBoundingClientRect().bottom
    if (node.getBoundingClientRect().bottom > end)
      node.scrollIntoView({ block: 'start', behavior: motionReduced() ? 'instant' : 'smooth' })
  }, [expanded])
  const gps = progress?.source === 'gps' ? progress : undefined
  useEffect(() => {
    if (active) setExpanded(true)
  }, [active])
  return (
    <div className="walk-leg" ref={leg}>
      <button
        className="leg-toggle"
        onClick={() => {
          reveal.current = !expanded
          if (!expanded) focus(path)
          setExpanded(!expanded)
        }}
        aria-expanded={expanded}
      >
        <span className="walk-icon">
          <Footprints size={21} />
        </span>
        <div>
          <strong>
            {duration(gps?.duration ?? path.duration)} {tr('à pied ·')}{' '}
            {meters(gps?.remaining ?? path.distance)}
          </strong>
          <small>
            {from} → {to}
            {stationArrival != null && ' · ' + clock(arrivalMinute(stationArrival))}
          </small>
        </div>
        <ChevronDown size={16} />
      </button>
      <WalkingNotice walk={path} />
      {path.distance > 0 && path.path.length > 1 && (
        <div className="walk-launch">
          <button
            onClick={() => openWalk(direction, active)}
            aria-label={
              (active
                ? tr('Reprendre la vue à pied vers') + ' '
                : tr('Aperçu à pied en 3D vers') + ' ') + to
            }
          >
            <ScanEye size={17} /> {active ? tr('Reprendre la vue 3D') : tr('Aperçu à pied en 3D')}
          </button>
          {canStart && (
            <button onClick={() => openWalk(direction, true)}>
              <Navigation size={16} /> {tr('Démarrer')}
            </button>
          )}
        </div>
      )}
      {expanded && (
        <div className="instructions">
          <button className="text-button" onClick={() => focus(path, true)}>
            <LocateFixed size={14} />
            {tr('Voir le chemin sur la carte')}
          </button>
          {path.startGap != null && path.startGap > 30 && (
            <p className="hint">
              {tr('Le chemin commence à')} {meters(path.startGap)} {tr('du point de départ.')}
            </p>
          )}
          <ol>
            {path.steps.map((s, i) => (
              <li aria-current={gps?.index === i ? 'step' : undefined} key={i}>
                <span>{stepText(s)}</span>
                {s.distance > 0 && <b>{meters(s.distance)}</b>}
              </li>
            ))}
          </ol>
          {path.endGap != null && path.endGap > 30 && (
            <p className="hint">
              {tr('Le chemin s’arrête à')} {meters(path.endGap)}{' '}
              {tr('du point d’arrivée. Vérifie l’accès sur place.')}
            </p>
          )}
          <a
            className="walking-credit"
            href="https://www.openstreetmap.org/fixthemap"
            target="_blank"
            rel="noreferrer"
          >
            {path.source === 'local' ? 'Haltigo Maps' : 'OSRM'}{' '}
            {tr('· © OpenStreetMap · Corriger la carte')} <ArrowUpRight size={12} />
          </a>
        </div>
      )}
    </div>
  )
}
function JourneyLeg({ leg, open, tt }: { leg: Ride; open: () => void; tt: Timetable }) {
  const { run, from, to } = leg
  const platform = tt.data.platforms[from.platform].label
  const count = run.visits.slice(from.index + 1, to.index + 1).filter((v) => !v.skipped).length
  return (
    <button className="ride-leg" onClick={open}>
      <div className="ride-leg-title">
        <Badge line={run.line} />
        <strong>
          {tr('Vers')} {headsign(run.pattern)}
        </strong>
      </div>
      <div className="leg-segment" style={{ '--route': color(run.line) } as React.CSSProperties}>
        <div className="segment-stop">
          <b>{from.station.name}</b>
          <b>{clock(from.departure)}</b>
        </div>
        <small>
          {platform ? tr('Quai') + ' ' + platform + ' · ' : ''}
          {count} {tr(count === 1 ? 'arrêt' : 'arrêts')} · {duration(to.arrival - from.departure)}
          {from.updated ? ' ' + tr('· Actualisé') : ''}
        </small>
        <div className="segment-stop">
          <b>{to.station.name}</b>
          <b>{clock(to.arrival)}</b>
        </div>
      </div>
      <LegDetails />
    </button>
  )
}
function StationChoice({
  state,
  line,
  walking,
  fields,
  tt,
  optional = false,
}: Props & { optional?: boolean }) {
  const start = fields.origin
  if (!state.pair || !start || (walking && optional)) return null
  const known = state.candidates ?? state.pair.start
  const pinned = start.station && (!line || tt.data.stations[start.station].lines.includes(line))
  if (optional && pinned) return null
  const others =
    pinned || walking
      ? []
      : tt
          .closest(start.coord, line)
          .filter((s) => !known.some((k) => k.station.id === s.id))
          .sort((a, b) => a.name.localeCompare(b.name, locale()))
  const id = state.stationId || (!optional ? state.accessPoint?.station.id : '')
  const toggle = optional && !walking && !pinned
  const auto = !state.stationId ? state.accessPoint?.station.id : undefined
  const nearby = known.filter((a) => a.station.id !== auto)
  const manual = nearby.find((a) => a.station.id === id)
  const quick = (manual ? [manual, ...nearby.filter((a) => a !== manual)] : nearby).slice(0, 2)
  const more = others.length > 0 || known.length > quick.length
  return (
    <div className="pick-stop">
      <div className="stop-heading">
        <small>{line ? tr('Station du {0}', line) : tr('Station de départ')}</small>
        {(!toggle || more) && (
          <ChoiceField
            compact={toggle}
            trigger={toggle ? tr('Plus d’arrêts') : undefined}
            label={toggle ? tr('Plus d’arrêts') : tr('Station à rejoindre')}
            icon={MapPin}
            value={id ?? ''}
            disabled={walking}
            onChange={state.selectStation}
            search={tr('Rechercher une station')}
            options={[
              ...(optional || state.stationId
                ? [
                    {
                      value: '',
                      label: tr('Automatique'),
                      detail: !id ? state.accessPoint?.station.name : undefined,
                    },
                  ]
                : []),
              ...known.map((v) => ({
                value: v.station.id,
                label: v.station.name,
                detail: v.duration ? duration(v.duration) + (' ' + tr('à pied')) : undefined,
                group: others.length ? tr('À proximité') : undefined,
              })),
              ...others.map((s) => ({
                value: s.id,
                label: s.name,
                group: tr('Autres stations'),
                detail: s.city,
              })),
            ]}
          />
        )}
      </div>
      {toggle && (
        <div role="group" aria-label={tr('Station à rejoindre')} className="boarding-options">
          <button type="button" aria-pressed={!id} onClick={() => state.selectStation('')}>
            <strong>{auto ? state.accessPoint?.station.name : tr('Automatique')}</strong>
            {auto && <span>{tr('Automatique')}</span>}
          </button>
          {quick.map((v) => (
            <button
              type="button"
              key={v.station.id}
              aria-pressed={id === v.station.id}
              onClick={() => state.selectStation(v.station.id === id ? '' : v.station.id)}
            >
              <strong>{v.station.name}</strong>
              {v.duration > 0 && (
                <span>
                  <Footprints size={12} />
                  {duration(v.duration)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
function WalkingGuide({ state, now, gpsError }: { state: RouteState; now: number; gpsError: string }) {
  const p = state.walkState
  if (!p || p.source !== 'gps')
    return (
      <p
        role="status"
        className={
          'note ' + (gpsError || p?.source === 'poor' || p?.source === 'stale' ? 'warning' : '')
        }
      >
        <Navigation size={17} />
        {gpsError || p?.message || tr('Recherche de ta position…')}
      </p>
    )
  return (
    <div className="walk-guide" role="status">
      <Navigation size={21} />
      <div>
        <strong>{p.message}</strong>
        <small>
          {state.accessPoint?.station.name && state.accessPoint.station.name + ' · '}
          {p.atStation
            ? tr('à proximité')
            : meters(p.remaining) + (' ' + tr('· arrivée vers') + ' ') + clock(now + p.duration)}{' '}
          {p.accuracy > 50 ? ' · ' + tr('Position approximative') : null}
        </small>
      </div>
    </div>
  )
}
function AccessOnly(props: Props) {
  const { tt, state, at, now, line, openRun, viewSchedule, fields, walking, focusWalk } = props
  const { accessPoint: s, details } = state
  if (!s) return null
  const ready = at + s.duration
  const deps = tt
    .nextAt(s.station.id, ready, line, 5)
    .filter((d) => !d.run.cancelled && d.visit.board)
    .slice(0, 5)
  return (
    <>
      <div className="time-summary">
        <div>
          <small>{tr('À la station à')}</small>
          <h2>{clock(ready)}</h2>
        </div>
        <strong>
          {s.duration ? duration(s.duration) + (' ' + tr('à pied')) : tr('Déjà sur place')}
        </strong>
      </div>
      <StationChoice {...props} />
      {details?.toStation && !state.atStation && (
        <WalkLeg
          leg="toStation"
          openWalk={props.openWalk}
          path={details.toStation}
          from={fields.origin!.name}
          to={s.station.name}
          focus={focusWalk}
          active={walking}
          progress={state.walkState}
        />
      )}
      <div className="sub-heading">
        <strong>{tr('Départs accessibles')}</strong>
        {deps.length > 0 && <small>{dayLabel(today(deps[0].visit.departure), now)}</small>}
      </div>
      {deps.map((d) => (
        <DepartureRow key={d.run.key} item={d} now={now} at={at} onClick={() => openRun(d)} />
      ))}
      {!deps.length && <p className="hint">{tr('Aucun départ publié à cette heure.')}</p>}
      <button className="board-more full-width" onClick={() => viewSchedule(s.station.id)}>
        <CalendarDays size={16} />
        {tr('Tous les horaires')}
        <ChevronRight size={16} />
      </button>
    </>
  )
}
export function JourneyPanel(props: Props) {
  const {
    state,
    fields,
    tt,
    at,
    now,
    openRide,
    back,
    focusWalk,
    walking,
    beginWalk,
    gpsError,
    margin,
    setMargin,
    timing,
    board,
    preview,
  } = props
  const { selected: j, details, error, loading } = state
  const native = androidAvailable() && !walking && !preview && !state.detailError && !error && !loading
  const { arriveBy } = timing
  const dest = fields.destination
  const start = fields.origin!
  const first = j?.rides[0]
  const stationChoice = (dest || error) && <StationChoice {...props} optional />
  const alerts = j ? tt.alerts.filter((a) => j.rides.some((r) => concernsRide(a, r))) : []
  const reachable = j && j.board >= at && j.board - at <= 300
  const recent =
    !preview && state.pair && dest?.station
      ? recentRides(tt, now, state.pair.start, state.pair.end, props.line, arriveBy).filter(
          (r) => arriveBy == null || r.to.station.id === dest.station,
        )
      : []
  const content = useRef<HTMLDivElement>(null)
  function showSummary() {
    content.current?.scrollTo(0, 0)
    content.current?.closest('.page')?.scrollTo(0, 0)
  }
  const timeId = (arriveBy != null ? 'arrive' : 'depart') + (arriveBy ?? timing.departure ?? '')
  const lastTime = useRef(timeId)
  useEffect(() => {
    if (lastTime.current !== timeId) showSummary()
    lastTime.current = timeId
  }, [timeId])
  return (
    <>
      <Header title={dest ? tr('Mon itinéraire') : tr('Rejoindre une station')} onBack={back} />
      <div className="content-scroll journey-body" ref={content}>
        <AndroidResume />
        {walking && (
          <div className="directions-now">
            <WalkingGuide {...{ state, now, gpsError }} />
          </div>
        )}
        {!walking && (
          <>
            <TripHeader from={start.name} to={dest?.name} timing={timing} edit={back} />
            <div className="result-lines">
              <Lines
                lines={tt.lines}
                value={props.line}
                onChange={(v) => props.onLine(v && v === props.line ? undefined : v)}
              />
            </div>
          </>
        )}
        {stationChoice}
        {!error && !loading && state.accessPoint && state.detailError && (
          <div className="note warning" role="status">
            <TriangleAlert size={18} />
            <span>
              {state.detailError}
              <button type="button" className="text-button" onClick={state.retry}>
                {tr('Réessayer la marche')}
              </button>
            </span>
          </div>
        )}
        {recent.length > 0 && (
          <div className="recent-rides">
            <strong>{tr('Déjà à bord ?')}</strong>
            {recent.slice(0, 2).map((r) => (
              <button key={r.run.key} className="alternative" onClick={() => board(r)}>
                <Badge line={r.run.line} />
                <span className="result-copy">
                  <strong>
                    {tr('Départ de')} {r.from.station.name} {tr('à')} {clock(r.from.departure)}
                  </strong>
                  <small>
                    {tr('Suivre jusqu’à')} {r.to.station.name}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        )}
        {error ? (
          <div className="empty">
            <TriangleAlert />
            <h3>{tr('Trajet indisponible')}</h3>
            <p>{error}</p>
            <button className="soft-btn" onClick={state.retry}>
              {tr('Réessayer')}
            </button>
          </div>
        ) : loading ? (
          <Loading />
        ) : !dest ? (
          <AccessOnly {...props} />
        ) : j && first ? (
          <>
            {!walking && (
              <TripOptions
                now={now}
                options={state.routes.map((r) => ({
                  departure: r.leave,
                  arrival: r.arrival,
                  lines: r.rides.map((l) => l.run.line),
                  via: r.start.station.name,
                }))}
                selected={state.routes.indexOf(j)}
                select={(index) => {
                  state.selectJourney(state.routes[index].id)
                  showSummary()
                }}
              />
            )}
            <div className="time-summary">
              <div>
                <small>
                  {dayLabel(today(j.leave), now, true)} ·{' '}
                  {arriveBy == null
                    ? tr('Départ') + ' ' + clock(j.leave)
                    : walking
                      ? j.start.station.name
                      : j === state.routes[0]
                        ? tr('Départ conseillé')
                        : tr('Départ choisi')}
                </small>
                <h2>
                  {arriveBy == null
                    ? tr('Arrivée à') + ' ' + clock(arrivalMinute(j.arrival))
                    : walking
                      ? tr('Métro à') + ' ' + clock(j.board)
                      : tr('Pars à') + ' ' + clock(j.leave)}
                </h2>
              </div>
              <strong>{duration(j.arrival - j.leave)}</strong>
            </div>
            {arriveBy != null && <ArrivalStatus arrival={j.arrival} deadline={arriveBy} />}
            {alerts.length > 0 && (
              <button className="note warning full-width" onClick={props.traffic}>
                <TriangleAlert size={18} />
                <span>
                  {tr('Info trafic sur ton trajet ·')} {alerts[0].title}
                </span>
                <ChevronRight size={16} />
              </button>
            )}
            {!!j.start.duration && !walking && arriveBy == null && (
              <div className="note">
                <Footprints size={19} />
                <span>
                  {tr('Pars à')} <b>{clock(j.leave)}</b> {tr('pour arriver à')} {j.start.station.name}{' '}
                  {tr('à')} <b>{clock(arrivalMinute(j.leave + j.start.duration))}</b>.
                </span>
              </div>
            )}
            {details?.toStation && !state.atStation && (
              <WalkLeg
                leg="toStation"
                openWalk={props.openWalk}
                path={details.toStation}
                from={start.name}
                to={j.start.station.name}
                stationArrival={arriveBy != null && !walking ? j.leave + j.start.duration : undefined}
                focus={focusWalk}
                active={walking}
                progress={state.walkState}
              />
            )}
            {j.rides.map((ride, i) => (
              <div key={ride.run.key}>
                {i > 0 && (
                  <div className="change">
                    <Clock3 size={14} />
                    {tr('Correspondance ·')} {duration(ride.from.departure - j.rides[i - 1].to.arrival)}
                  </div>
                )}
                <JourneyLeg leg={ride} open={() => openRide(ride)} tt={tt} />
                {!walking && !ride.run.cancelled && !ride.from.skipped && !ride.to.skipped && (
                  <VoiceTrial line={ride.run.line} start={() => props.testVoice(ride)} />
                )}
              </div>
            ))}
            {details?.fromStation && (
              <WalkLeg
                leg="fromStation"
                openWalk={props.openWalk}
                path={details.fromStation}
                from={j.end.station.name}
                to={dest.name}
                focus={focusWalk}
                active={false}
              />
            )}
            {!!j.start.duration && <MarginPicker {...{ margin, setMargin }} />}
          </>
        ) : arriveBy != null ? (
          <>
            {state.pair?.start.some((s) => s.duration > 0) && (
              <MarginPicker {...{ margin, setMargin }} />
            )}
            <div className="empty" role="status">
              <Clock3 size={26} />
              <h3>{arriveBy <= now ? tr('Heure d’arrivée dépassée') : tr('Aucun trajet à temps')}</h3>
              <p>
                {arriveBy <= now
                  ? tr('Choisis une nouvelle heure d’arrivée.')
                  : tr(
                      'Aucun départ encore accessible{0} ne permet d’arriver au plus tard à {1} ce jour-là, marche comprise.',
                      props.line ? ' ' + tr('sur le') + ' ' + props.line : '',
                      clock(arriveBy),
                    )}
              </p>
            </div>
          </>
        ) : (
          <div className="empty">
            <Route size={26} />
            <h3>{tr('Aucun trajet disponible')}</h3>
            <p>{tr('Vérifie les stations, la ligne choisie et la date de départ.')}</p>
            <p>{tr('Reviens en arrière pour modifier ton trajet.')}</p>
          </div>
        )}
      </div>
      {(walking || (!error && !loading && (first || details?.toStation))) && (
        <div className="bottom-actions">
          {native && (
            <AndroidJourney
              rides={j?.rides}
              before={details?.toStation}
              after={details?.fromStation}
              deadline={arriveBy}
            />
          )}
          {(walking || details?.toStation) && (
            <button className={walking || native ? 'soft-btn' : 'primary'} onClick={beginWalk}>
              {walking ? (
                <>
                  <X size={16} />
                  {tr('Arrêter le suivi à pied')}
                </>
              ) : (
                <>
                  <Navigation size={17} />
                  {tr('Démarrer la marche')}
                </>
              )}
            </button>
          )}
          {first && !error && (!native || !details?.toStation) && (
            <button
              className={native || (details?.toStation && !state.atStation) ? 'soft-btn' : 'primary'}
              onClick={() => board(first)}
            >
              <TramFront size={18} />
              {requiresPreview(first, now, preview)
                ? tr('Aperçu du suivi à bord')
                : reachable
                  ? tr('Je suis à bord')
                  : tr('Suivre ce métro')}
            </button>
          )}
        </div>
      )}
    </>
  )
}
