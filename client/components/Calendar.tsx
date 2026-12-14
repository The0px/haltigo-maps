import { tr, locale } from '../../shared/i18n'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { dayLabel, plusDay, today } from '../../shared/time'
import { calendarMonth, clampDay, longDate, moveDay, shiftMonth, shortDate } from '../calendar'
import { useSlide } from '../motion'
import { Modal, useModal } from './Modal'

type DateProps = {
  day: string
  now: number
  min: string
  max: string
  onChange: (day: string) => void
}

export function Calendar({
  day,
  now,
  min,
  max,
  onChange,
  compact = false,
}: DateProps & { compact?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const id = useId()
  const [cursor, setCursor] = useState(day)
  const focused = useRef<HTMLButtonElement>(null)
  const moving = useRef(false)
  const active = clampDay(cursor, min, max)
  const month = useMemo(() => calendarMonth(active), [active.slice(0, 7), locale()])
  const grid = useSlide<HTMLDivElement>(month.start)
  const current = today(now)
  useLayoutEffect(() => setCursor(day), [day])
  useLayoutEffect(() => {
    if (moving.current) {
      focused.current?.focus()
      moving.current = false
    }
  }, [active, expanded])
  const pick = (date: string) => {
    setCursor(date)
    onChange(date)
    if (expanded) {
      setExpanded(false)
      toggle.current?.focus({ preventScroll: true })
    }
  }
  const shortcuts = [current, plusDay(current)]
  return (
    <div className={'calendar' + (compact ? ' compact-calendar' : '')} data-expanded={expanded}>
      <div id={id} className="month">
        <div className="calendar-nav">
          <h3 aria-live="polite">{month.title}</h3>
          <button
            type="button"
            className="icon-btn"
            aria-label={tr('Mois précédent')}
            disabled={month.start <= min}
            onClick={() => setCursor(clampDay(shiftMonth(active, -1), min, max))}
          >
            <ChevronLeft size={19} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={tr('Mois suivant')}
            disabled={month.end >= max}
            onClick={() => setCursor(clampDay(shiftMonth(active, 1), min, max))}
          >
            <ChevronRight size={19} />
          </button>
        </div>
        <div className="calendar-grid" role="grid" aria-label={month.title} ref={grid}>
          <div className="calendar-row day-names" role="row">
            {[tr('Lu'), tr('Ma'), tr('Me'), tr('Je'), tr('Ve'), tr('Sa'), tr('Di')].map((name) => (
              <span key={name} role="columnheader">
                {name}
              </span>
            ))}
          </div>
          {month.weeks.map((week) => (
            <div className="calendar-row" role="row" key={week[0]}>
              {week.map((date) => {
                const other = date < month.start || date > month.end
                return (
                  <div key={date} role="gridcell" aria-selected={date === day && !other}>
                    {other ? (
                      <span className="outside-month" aria-hidden>
                        {Number(date.slice(-2))}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="calendar-day"
                        ref={date === active ? focused : undefined}
                        tabIndex={date === active ? 0 : -1}
                        aria-current={date === current ? 'date' : undefined}
                        aria-label={longDate(date)}
                        aria-pressed={date === day}
                        disabled={date < min || date > max}
                        onKeyDown={(e) => {
                          const target = moveDay(date, e.key)
                          if (!target) return
                          e.preventDefault()
                          const next = clampDay(target, min, max)
                          if (next !== active) {
                            moving.current = true
                            setCursor(next)
                          }
                        }}
                        onClick={() => pick(date)}
                      >
                        {Number(date.slice(-2))}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="date-shortcuts">
        {shortcuts.map((date) => (
          <button
            type="button"
            key={date}
            disabled={date < min || date > max}
            aria-pressed={date === day}
            onClick={() => pick(date)}
          >
            {dayLabel(date, now)}
          </button>
        ))}
        {compact && (
          <button
            className="other-day"
            type="button"
            ref={toggle}
            aria-controls={id}
            aria-expanded={expanded}
            aria-pressed={!shortcuts.includes(day)}
            onClick={(event) => {
              moving.current = !expanded && event.detail === 0
              setExpanded(!expanded)
            }}
          >
            {shortcuts.includes(day) ? tr('Autre date') : shortDate(day)}
            <ChevronDown size={15} />
          </button>
        )}
      </div>
    </div>
  )
}

export function DateField(props: DateProps & { label: string }) {
  const [open, setOpen] = useState(false)
  const modal = useModal(() => setOpen(false))
  const { label, day, onChange } = props
  return (
    <>
      <button
        className="picker-field"
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-description={longDate(day)}
        onClick={() => setOpen(true)}
      >
        <CalendarDays size={16} />
        <span>{shortDate(day)}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <Modal title={label} icon={CalendarDays} control={modal} className="date-modal">
          <Calendar {...props} onChange={(date) => modal.finish(() => onChange(date))} />
        </Modal>
      )}
    </>
  )
}
