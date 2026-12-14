import { useEffect, useRef } from 'react'
import { MapPin, LocateFixed, Radio, TramFront, TriangleAlert, Eye, Volume2 } from 'lucide-react'
import { requiresPreview, type Ride } from '../../shared/journey'
import { color, headsign, type Run, type Timetable, type Train, type Visit } from '../../shared/metro'
import { clock, dayLabel, duration } from '../../shared/time'
import { motionReduced } from '../motion'
import { ChoiceField } from './ChoiceField'
import { Badge, Header } from './Common'
import { AndroidJourney } from './AndroidJourney'

export function StopList({
  visits,
  highlight,
  passed,
  line,
  select,
  autoScroll = true,
}: {
  visits: Visit[]
  highlight?: number
  passed?: number
  line: string
  select?: (v: Visit) => void
  autoScroll?: boolean
}) {
  const active = useRef<HTMLButtonElement>(null)
  const previous = useRef(highlight)
  useEffect(() => {
    const changed = previous.current != null && previous.current !== highlight
    previous.current = highlight
    if (!active.current) return
    const row = active.current
    if (!row.getClientRects().length) return
    const panel = row.closest('[data-screen="panel"] .page')
    const root = panel ?? row.closest('.content-scroll')
    if (!root) return
    if (!autoScroll) {
      root.scrollTop = 0
      return
    }
    // On a phone the journey header, stops and actions share one scroll area.
    // Keep the summary visible until the rider starts reading the list.
    if (panel && !root.scrollTop) return
    const top = panel?.querySelector('.page-head')?.getBoundingClientRect().height ?? 0
    const bottom = panel?.querySelector('.bottom-actions')?.getBoundingClientRect().height ?? 0
    const node = row.getBoundingClientRect(),
      display = root.getBoundingClientRect()
    if (node.bottom > display.bottom - bottom || node.top < display.top + top)
      root.scrollTo({
        top: root.scrollTop + node.top - display.top - top - 65,
        behavior: changed && !motionReduced() ? 'smooth' : 'instant',
      })
  }, [highlight, autoScroll])
  return (
    <div className="stops" style={{ '--route': color(line) } as React.CSSProperties}>
      {visits.map((v) => (
        <button
          type="button"
          ref={highlight === v.index ? active : null}
          key={v.index}
          className={
            'stop-row' +
            (highlight === v.index ? ' active' : '') +
            (passed != null && v.index < passed ? ' passed' : '') +
            (v.skipped ? ' skipped' : '')
          }
          aria-current={highlight === v.index ? 'step' : undefined}
          onClick={() => select?.(v)}
        >
          <i />
          <span>{v.station.name}</span>
          {v.skipped ? (
            <small>Non desservi</small>
          ) : (
            <b>
              {v.updated && <Radio size={13} className="live-wave" />}
              {clock(v.departure)}
            </b>
          )}
        </button>
      ))}
    </div>
  )
}
export function RunTitle({ run }: { run: Run }) {
  return (
    <div className="run-title">
      <Badge line={run.line} />
      <h3>Vers {headsign(run.pattern)}</h3>
    </div>
  )
}
export function VoiceTrial({ start, line }: { start: () => void; line?: string }) {
  const suffix = line ? ' du ' + line : ''
  return (
    <button
      className="soft-btn guide-button"
      type="button"
      onClick={start}
      aria-label={'Tester le guide vocal' + suffix}
      title={'Tester le guide vocal' + suffix}
    >
      <Volume2 size={18} /> Essai vocal{suffix}
    </button>
  )
}

export function RunPanel({
  tt,
  ride,
  at,
  now,
  back,
  train,
  estimatedStop,
  board,
  chooseRide,
  cabin,
  testVoice,
  focus,
  preview,
}: {
  tt: Timetable
  ride: Ride
  at: number
  now: number
  back: () => void
  train?: Train
  estimatedStop?: Visit
  board: (r: Ride) => void
  chooseRide: (r: Ride) => void
  cabin: () => void
  testVoice: () => void
  focus: (v?: Visit) => void
  preview: boolean
}) {
  const { run, from, to } = ride
  const cancelled = run.cancelled || from.skipped || to.skipped
  const platform = tt.data.platforms[from.platform]?.label
  const ended = run.last < at
  const simulated = requiresPreview(ride, now, preview)
  const next = train?.next
  const obs = train?.observation
  const step = train?.inconsistent ? undefined : (estimatedStop ?? train?.current ?? next)?.index
  return (
    <>
      <Header
        title="Détail du métro"
        onMap={train ? () => focus() : undefined}
        onBack={back}
        actions={
          train && (
            <button className="icon-btn" onClick={() => focus()} aria-label="Centrer sur le métro">
              <LocateFixed size={20} />
            </button>
          )
        }
      />
      <RunTitle run={run} />
      <div className="run-description">
        {dayLabel(run.date, now, true)} · {clock(run.first)} – {clock(run.last)}
        {platform && ' · Quai ' + platform}
      </div>
      {cancelled ? (
        <div className="note warning">
          <TriangleAlert size={18} />
          {run.cancelled ? 'Course supprimée' : 'Arrêt non desservi'}
        </div>
      ) : train ? (
        <div className="note full-width train-note">
          <TramFront size={20} />
          <span>
            <b>
              {obs
                ? 'Signal TEC · il y a ' + Math.max(0, now - obs.time) + ' s'
                : preview
                  ? 'Aperçu selon les horaires'
                  : 'Position estimée'}
            </b>
            {train.inconsistent ? (
              <small>Position et arrêt TEC incohérents</small>
            ) : estimatedStop ? (
              <small>Arrêt estimé · {estimatedStop.station.name}</small>
            ) : train.current ? (
              <small>
                {obs ? 'Dernier relevé à ' : 'À '}
                {train.current.station.name}
              </small>
            ) : (
              next && <small>Prochain arrêt · {next.station.name}</small>
            )}
          </span>
        </div>
      ) : (
        <p className="note">
          {ended
            ? 'Cette course est terminée.'
            : 'Départ de ' + from.station.name + ' à ' + clock(from.departure) + '.'}
        </p>
      )}
      {!cancelled && (
        <div className="pick-stop">
          <small>Descendre à</small>
          <ChoiceField
            label="Station de descente"
            icon={MapPin}
            search="Rechercher un arrêt"
            value={to.index}
            onChange={(index) => chooseRide({ ...ride, to: run.visits[index] })}
            options={run.visits
              .filter((v) => v.index > from.index && v.alight)
              .map((v) => ({ value: v.index, label: v.station.name, detail: clock(v.arrival) }))}
          />
        </div>
      )}
      <div className="content-scroll">
        <StopList
          visits={run.visits}
          line={run.line}
          highlight={train?.inconsistent ? undefined : (step ?? from.index)}
          passed={step}
          select={(v) => focus(v)}
        />
      </div>
      {!cancelled && (
        <div className="bottom-actions">
          <div className="sub-heading">
            <span>
              {from.station.name} → {to.station.name}
            </span>
            <b>{duration(to.arrival - from.departure)}</b>
          </div>
          <div className="preview-actions">
            {!simulated && (
              <button className="soft-btn open-cab" type="button" onClick={cabin}>
                <Eye size={18} />
                {train ? 'Vue cabine' : 'Aperçu en cabine'}
              </button>
            )}
            <VoiceTrial start={testVoice} />
          </div>
          {!simulated && <AndroidJourney rides={[ride]} />}
          <button className="primary" onClick={simulated ? cabin : () => board(ride)}>
            {simulated ? <Eye size={18} /> : <TramFront size={18} />}
            {simulated ? 'Aperçu en cabine' : 'Suivre à bord'}
          </button>
        </div>
      )}
    </>
  )
}
