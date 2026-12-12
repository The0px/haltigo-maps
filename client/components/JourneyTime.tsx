import { useLayoutEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, CircleCheck, Clock3, Radio, TriangleAlert } from 'lucide-react'
import { arrivalMinute, clock, dayLabel, duration, localTime, plusDay, today } from '../../shared/time'
import { Close } from './Common'

export function arrivalMargin(seconds: number) {
  if (seconds === 0) return 'Aucune marge à l’arrivée'
  if (Math.abs(seconds) < 60) return 'Moins de 1 min ' + (seconds < 0 ? 'de retard' : 'd’avance')
  if (seconds < 0) return duration(-seconds) + ' de retard'
  return duration(Math.floor(seconds / 60) * 60) + ' d’avance'
}

export function ArrivalStatus({
  arrival,
  deadline,
  onboard = false,
  arrived = false,
  transferAtRisk = false,
}: {
  arrival?: number
  deadline: number
  onboard?: boolean
  arrived?: boolean
  transferAtRisk?: boolean
}) {
  const slack = arrival == null ? undefined : deadline - arrival
  const warning = slack == null || slack < 60
  const Icon = warning ? TriangleAlert : CircleCheck
  return (
    <div
      className={'note arrival-status' + (warning ? ' warning' : '')}
      role={onboard ? undefined : 'status'}
    >
      <Icon size={20} />
      <span>
        {onboard && <small>Heure limite à destination · {clock(deadline)}</small>}
        {arrival != null && slack != null ? (
          <>
            {arrived ? 'Arrivée à ' : 'Arrivée prévue à '}
            <b>{clock(arrived ? arrival : arrivalMinute(arrival))}</b> · {arrivalMargin(slack)}
          </>
        ) : transferAtRisk ? (
          'Correspondance incertaine. Vérifie ton trajet.'
        ) : (
          'Heure d’arrivée à vérifier.'
        )}
      </span>
    </div>
  )
}

export type TimeMode = 'depart' | 'arrive'
export type TimeChoice = {
  now: number
  departure: number | null
  arriveBy?: number
  open: (mode: TimeMode) => void
}

function TimeModes({
  mode,
  select,
  compact = false,
}: {
  mode: TimeMode
  select: (m: TimeMode) => void
  compact?: boolean
}) {
  return (
    <div className="time-modes" role="group" aria-label="Type d’horaire">
      <button type="button" aria-pressed={mode === 'depart'} onClick={() => select('depart')}>
        {compact ? 'Départ' : 'Partir à'}
      </button>
      <button type="button" aria-pressed={mode === 'arrive'} onClick={() => select('arrive')}>
        {compact ? 'Arrivée' : 'Arriver avant'}
      </button>
    </div>
  )
}

export function JourneyTime({ choice }: { choice: TimeChoice }) {
  const { now, departure, arriveBy, open } = choice
  const mode = arriveBy == null ? 'depart' : 'arrive'
  const value = arriveBy ?? departure
  const label = value == null ? 'Maintenant' : dayLabel(today(value), now) + ' ' + clock(value)
  return (
    <div className="journey-time">
      <TimeModes mode={mode} select={open} compact />
      <button
        type="button"
        className="time-value"
        onClick={() => open(mode)}
        aria-label={
          value == null
            ? 'Départ maintenant'
            : (mode === 'depart' ? 'Départ' : 'Arrivée au plus tard') + ' · ' + label
        }
        aria-haspopup="dialog"
      >
        <Clock3 size={15} />
        <span>{label}</span>
        <ChevronDown size={14} />
      </button>
    </div>
  )
}

export type TimeDialog = { mode: TimeMode; panel: boolean }

export function TimeMenu({
  days,
  choice,
  initial,
  suggestedArrival,
  close,
  select,
}: {
  days: string[]
  choice: TimeChoice
  initial: TimeDialog
  suggestedArrival?: number
  close: () => void
  select: (v: number | null, mode?: TimeMode) => void
}) {
  const { now, departure, arriveBy } = choice
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  const [mode, setMode] = useState(initial.mode)
  const arriving = mode === 'arrive'
  const suggested =
    arriveBy ??
    arrivalMinute(
      [suggestedArrival, departure].find((t) => t != null && t > now) ??
        Math.ceil((now + 1800) / 300) * 300,
    )
  const value = initial.mode === 'arrive' ? suggested : (departure ?? now)
  const [day, setDay] = useState(today(value))
  const [time, setTime] = useState(clock(value))
  const [edited, setEdited] = useState(false)
  const min = arriving && today(now) > days[0] ? today(now) : days[0]
  const max = days.at(-1)!
  const valid = !!time && !!day && day >= min && day <= max
  const timestamp = valid ? localTime(day, time) : undefined
  const invalidTime = timestamp != null && (today(timestamp) !== day || clock(timestamp) !== time)
  const past = arriving && !!day && (day < today(now) || (timestamp != null && timestamp <= now))
  const issue = invalidTime
    ? 'Cette heure n’existe pas à Bruxelles ce jour-là.'
    : past
      ? 'Choisis une heure d’arrivée à venir.'
      : !valid
        ? 'Choisis une date et une heure couvertes par les horaires.'
        : ''
  function changeMode(next: TimeMode) {
    if (!edited) {
      const target = next === 'arrive' ? suggested : (departure ?? now)
      setDay(today(target))
      setTime(clock(target))
    }
    setMode(next)
  }
  return (
    <dialog ref={dialog} className="time-dialog" onCancel={close} aria-label="Date et heure du trajet">
      <button
        type="button"
        className="curtain"
        tabIndex={-1}
        aria-label="Fermer le choix de l’heure"
        onClick={close}
      />
      <section className={'time-menu card' + (initial.panel ? ' panel-time' : '')}>
        <header className="sub-heading">
          <h3>Date et heure</h3>
          <Close onClick={close} />
        </header>
        <TimeModes mode={mode} select={changeMode} />
        <div className="quick-days">
          {[today(now), plusDay(today(now))].map((d) => (
            <button
              type="button"
              key={d}
              disabled={d < min || d > max}
              aria-pressed={d === day}
              onClick={() => {
                setDay(d)
                setEdited(true)
              }}
            >
              {dayLabel(d, now)}
            </button>
          ))}
          <small>Heure de Bruxelles</small>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!issue && timestamp != null) select(timestamp, mode)
          }}
        >
          <div className="date-direction">
            <label className="select-wrap">
              <CalendarDays size={16} />
              <input
                type="date"
                aria-label={arriving ? 'Date d’arrivée' : 'Date de départ'}
                value={day}
                min={min}
                max={max}
                required
                onChange={(e) => {
                  setEdited(true)
                  setDay(e.target.value)
                }}
              />
            </label>
            <label className="select-wrap">
              <Clock3 size={16} />
              <input
                type="time"
                aria-label={arriving ? 'Heure d’arrivée' : 'Heure de départ'}
                value={time}
                required
                onChange={(e) => {
                  setEdited(true)
                  setTime(e.target.value)
                }}
              />
            </label>
          </div>
          <p className={'hint' + (issue ? ' time-problem' : '')} role="status">
            {issue ||
              (arriving
                ? 'MyTEC cherche le dernier départ qui te permet d’arriver à temps, marche comprise.'
                : 'Les rames de l’aperçu sont positionnées d’après les horaires.')}
          </p>
          <button className="primary" type="submit" disabled={!!issue}>
            {arriving ? 'Valider l’arrivée' : 'Voir les horaires'}
          </button>
        </form>
        <button className="soft-btn full-width" type="button" onClick={() => select(null)}>
          <Radio size={17} />
          En direct · {clock(now)}
        </button>
      </section>
    </dialog>
  )
}
