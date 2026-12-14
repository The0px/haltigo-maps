import { tr } from '../../shared/i18n'
import { useState } from 'react'
import { CalendarClock, ChevronDown, CircleCheck, Clock3, Radio, TriangleAlert } from 'lucide-react'
import { arrivalMinute, clock, dayLabel, duration, today } from '../../shared/time'
import { journeyMoment } from '../calendar'
import { Calendar } from './Calendar'
import { Modal, useModal } from './Modal'
import { TimeEditor } from './TimeEditor'

export function arrivalMargin(seconds: number) {
  if (seconds === 0) return tr('Aucune marge à l’arrivée')
  if (Math.abs(seconds) < 60)
    return tr('Moins de 1 min') + ' ' + (seconds < 0 ? tr('de retard') : tr('d’avance'))
  if (seconds < 0) return duration(-seconds) + (' ' + tr('de retard'))
  return duration(Math.floor(seconds / 60) * 60) + (' ' + tr('d’avance'))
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
        {onboard && (
          <small>
            {tr('Heure limite à destination ·')} {clock(deadline)}
          </small>
        )}
        {arrival != null && slack != null ? (
          <>
            {arrived ? tr('Arrivée à') + ' ' : tr('Arrivée prévue à') + ' '}
            <b>{clock(arrived ? arrival : arrivalMinute(arrival))}</b> · {arrivalMargin(slack)}
          </>
        ) : transferAtRisk ? (
          tr('Correspondance incertaine. Vérifie ton trajet.')
        ) : (
          tr('Heure d’arrivée à vérifier.')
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

function TimeModes({ mode, select }: { mode: TimeMode; select: (m: TimeMode) => void }) {
  return (
    <div className="time-modes" role="group" aria-label={tr('Type d’horaire')}>
      <button type="button" aria-pressed={mode === 'depart'} onClick={() => select('depart')}>
        {tr('Partir à')}
      </button>
      <button type="button" aria-pressed={mode === 'arrive'} onClick={() => select('arrive')}>
        {tr('Arriver avant')}
      </button>
    </div>
  )
}

export function JourneyTime({ choice, compact = false }: { choice: TimeChoice; compact?: boolean }) {
  const { now, departure, arriveBy, open } = choice
  const mode = arriveBy == null ? 'depart' : 'arrive'
  const value = arriveBy ?? departure
  const label = value == null ? tr('Maintenant') : dayLabel(today(value), now) + ' ' + clock(value)
  if (compact)
    return (
      <button type="button" className="trip-time" onClick={() => open(mode)} aria-haspopup="dialog">
        <Clock3 size={16} />
        <span>
          {mode === 'arrive' ? tr('Arriver avant') : tr('Départ')} · <strong>{label}</strong>
        </span>
        <ChevronDown size={16} />
      </button>
    )
  return (
    <div className="journey-time" role="group" aria-label={tr('Horaire du trajet')}>
      {(['depart', 'arrive'] as const).map((option) => {
        const selected = option === mode
        const title = option === 'depart' ? tr('Départ') : tr('Arriver avant')
        return (
          <button
            key={option}
            type="button"
            className="time-value"
            onClick={() => open(option)}
            data-selected={selected || undefined}
            aria-label={selected ? title + ' · ' + label : title + (' ' + tr('· Choisir l’heure'))}
            aria-haspopup="dialog"
          >
            <span>
              <small>{title}</small>
              <strong>{selected ? label : tr('Choisir l’heure')}</strong>
            </span>
            {selected ? <ChevronDown size={16} /> : <Clock3 size={16} />}
          </button>
        )
      })}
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
      title={tr('Date et heure')}
      icon={CalendarClock}
      className="time-modal"
      control={modal}
      footer={
        <>
          <button className="soft-btn" type="button" onClick={() => modal.finish(() => select(null))}>
            <Radio size={17} /> {tr('En direct')}
          </button>
          <button className="primary" type="button" disabled={!!issue} onClick={apply}>
            {arriving ? tr('Valider l’arrivée') : tr('Voir les horaires')}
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
          label={arriving ? tr('Heure d’arrivée') : tr('Heure de départ')}
          value={time}
          onChange={(value) => {
            setTime(value)
            setEdited(true)
          }}
        />
        <button type="submit" hidden>
          {tr('Valider')}
        </button>
      </form>
      <p className={'time-hint' + (issue ? ' has-error' : '')} role="status">
        {issue || (
          <>
            <b>
              {dayLabel(day, now, true)} {tr('à')} {complete}
            </b>
            {arriving ? ' ' + tr('· Marche finale comprise') : ' ' + tr('· Aperçu des horaires')}
          </>
        )}
      </p>
    </Modal>
  )
}
