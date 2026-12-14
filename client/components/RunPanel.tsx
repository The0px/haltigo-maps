import { tr } from '../../shared/i18n'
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
            <small>{tr('Non desservi')}</small>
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
      <h3>
        {tr('Vers')} {headsign(run.pattern)}
      </h3>
    </div>
  )
}
export function VoiceTrial({ start, line }: { start: () => void; line?: string }) {
  const label = line ? tr('Tester le guide vocal du {0}', line) : tr('Tester le guide vocal')
  return (
    <button
      className="soft-btn guide-button"
      type="button"
      onClick={start}
      aria-label={label}
      title={label}
    >
      <Volume2 size={18} /> {line ? tr('Essai vocal du {0}', line) : tr('Essai vocal')}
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
        title={tr('Détail du métro')}
        onMap={train ? () => focus() : undefined}
        onBack={back}
        actions={
          train && (
            <button className="icon-btn" onClick={() => focus()} aria-label={tr('Centrer sur le métro')}>
              <LocateFixed size={20} />
            </button>
          )
        }
      />
      <RunTitle run={run} />
      <div className="run-description">
        {dayLabel(run.date, now, true)} · {clock(run.first)} – {clock(run.last)}
        {platform && ' ' + tr('· Quai') + ' ' + platform}
      </div>
      {cancelled ? (
        <div className="note warning">
          <TriangleAlert size={18} />
          {run.cancelled ? tr('Course supprimée') : tr('Arrêt non desservi')}
        </div>
      ) : train ? (
        <div className="note full-width train-note">
          <TramFront size={20} />
          <span>
            <b>
              {obs
                ? tr('Signal TEC · il y a {0} s', Math.max(0, now - obs.time))
                : preview
                  ? tr('Aperçu selon les horaires')
                  : tr('Position estimée')}
            </b>
            {train.inconsistent ? (
              <small>{tr('Position et arrêt TEC incohérents')}</small>
            ) : estimatedStop ? (
              <small>
                {tr('Arrêt estimé ·')} {estimatedStop.station.name}
              </small>
            ) : train.current ? (
              <small>
                {obs ? tr('Dernier relevé à') + ' ' : tr('À') + ' '}
                {train.current.station.name}
              </small>
            ) : (
              next && (
                <small>
                  {tr('Prochain arrêt ·')} {next.station.name}
                </small>
              )
            )}
          </span>
        </div>
      ) : (
        <p className="note">
          {ended
            ? tr('Cette course est terminée.')
            : tr('Départ de') +
              ' ' +
              from.station.name +
              (' ' + tr('à') + ' ') +
              clock(from.departure) +
              '.'}
        </p>
      )}
      {!cancelled && (
        <div className="pick-stop">
          <small>{tr('Descendre à')}</small>
          <ChoiceField
            label={tr('Station de descente')}
            icon={MapPin}
            search={tr('Rechercher un arrêt')}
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
                {train ? tr('Vue cabine') : tr('Aperçu en cabine')}
              </button>
            )}
            <VoiceTrial start={testVoice} />
          </div>
          {!simulated && <AndroidJourney rides={[ride]} />}
          <button className="primary" onClick={simulated ? cabin : () => board(ride)}>
            {simulated ? <Eye size={18} /> : <TramFront size={18} />}
            {simulated ? tr('Aperçu en cabine') : tr('Suivre à bord')}
          </button>
        </div>
      )}
    </>
  )
}
