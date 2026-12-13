import { useState } from 'react'
import { CalendarClock, ChevronDown, CircleCheck, Clock3, Radio, TriangleAlert } from 'lucide-react'
import { arrivalMinute, clock, dayLabel, duration, today } from '../../shared/time'
import { journeyMoment } from '../calendar'
import { Calendar } from './Calendar'
import { Modal, useModal } from './Modal'
import { TimeEditor } from './TimeEditor'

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
      <span className="time-label">Horaire</span>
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
        <span>
          <span className="time-prefix">{mode === 'arrive' ? 'Arriver avant' : 'Départ'} · </span>
          {label}
        </span>
        <ChevronDown size={14} />
      </button>
    </div>
  )
}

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
  initial: TimeMode
  suggestedArrival?: number
  close: () => void
  select: (v: number | null, mode?: TimeMode) => void
}) {
  const { now, departure, arriveBy } = choice
  const modal = useModal(close)
  const [mode, setMode] = useState(initial)
  const arriving = mode === 'arrive'
  const suggested =
    arriveBy ??
    arrivalMinute(
      [suggestedArrival, departure].find((t) => t != null && t > now) ??
        Math.ceil((now + 1800) / 300) * 300,
    )
  const value = initial === 'arrive' ? suggested : (departure ?? now)
  const [day, setDay] = useState(today(value))
  const [time, setTime] = useState(clock(value))
  const [edited, setEdited] = useState(false)
  const min = arriving && today(now) > days[0] ? today(now) : days[0]
  const max = days.at(-1)!
  const { complete, timestamp, issue } = journeyMoment(day, time, { min, max, now, arriving })
  function changeMode(next: TimeMode) {
    if (!edited) {
      const target = next === 'arrive' ? suggested : (departure ?? now)
      setDay(today(target))
      setTime(clock(target))
    }
    setMode(next)
  }
  function apply() {
    if (!issue && timestamp != null) void modal.finish(() => select(timestamp, mode))
  }
  return (
    <Modal
      title="Date et heure"
      icon={CalendarClock}
      className="time-modal"
      control={modal}
      footer={
        <>
          <button className="soft-btn" type="button" onClick={() => modal.finish(() => select(null))}>
            <Radio size={17} /> En direct
          </button>
          <button className="primary" type="button" disabled={!!issue} onClick={apply}>
            {arriving ? 'Valider l’arrivée' : 'Voir les horaires'}
          </button>
        </>
      }
    >
      <TimeModes mode={mode} select={changeMode} />
      <Calendar
        compact
        day={day}
        now={now}
        min={min}
        max={max}
        onChange={(date) => {
          setDay(date)
          setEdited(true)
        }}
      />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          apply()
        }}
      >
        <TimeEditor
          label={arriving ? 'Heure d’arrivée' : 'Heure de départ'}
          value={time}
          onChange={(value) => {
            setTime(value)
            setEdited(true)
          }}
        />
        <button type="submit" hidden>
          Valider
        </button>
      </form>
      <p className={'time-hint' + (issue ? ' has-error' : '')} role="status">
        {issue || (
          <>
            <b>
              {dayLabel(day, now, true)} à {complete}
            </b>
            {arriving ? ' · Marche finale comprise' : ' · Aperçu des horaires'}
          </>
        )}
      </p>
    </Modal>
  )
}
