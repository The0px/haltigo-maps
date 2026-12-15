import { useState } from 'react'
import { ArrowRight, Check, ChevronDown, ChevronRight, Pencil, ListOrdered } from 'lucide-react'
import { tr } from '../../shared/i18n'
import { arrivalMinute, clock, dayLabel, duration, today } from '../../shared/time'
import { JourneyTime, type TimeChoice } from './JourneyTime'
import './trip-options.css'

export function LegDetails() {
  return (
    <span className="leg-details">
      <ListOrdered size={16} />
      {tr('Arrêts et horaires')}
      <ChevronRight size={15} />
    </span>
  )
}

export function TripHeader({
  from,
  to,
  timing,
  edit,
}: {
  from: string
  to?: string
  timing: TimeChoice
  edit: () => void
}) {
  return (
    <div className="trip-header">
      <button type="button" className="trip-pair" onClick={edit} title={tr('Modifier le trajet')}>
        <strong>{from}</strong>
        {to && (
          <>
            <ArrowRight size={15} />
            <strong>{to}</strong>
          </>
        )}
        <span>
          <Pencil size={14} />
          {tr('Modifier')}
        </span>
      </button>
      <JourneyTime choice={timing} compact />
    </div>
  )
}

type Option = { departure: number; arrival: number; lines: string[]; via: string }
export function TripOptions({
  options,
  selected,
  select,
  now,
}: {
  options: Option[]
  selected: number
  select: (index: number) => void
  now: number
}) {
  const [more, show] = useState(false)
  if (options.length < 2) return null
  const expanded = more
  const order = options.map((_, i) => i)
  const slots = expanded
    ? order
    : [...order.slice(0, 2), ...(options.length > 2 ? [Math.max(2, selected)] : [])]
  const day = today(options[0].departure)
  return (
    <section className="trip-options" aria-label={tr('Choisis ton départ')}>
      <div>
        <strong>{tr('Choisis ton départ')}</strong>
        {options.length > 3 && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => {
              show(!expanded)
            }}
          >
            {expanded ? tr('Réduire') : tr('Tous les départs ({0})', options.length)}{' '}
            <ChevronDown size={14} />
          </button>
        )}
      </div>
      <div className="trip-slots" data-pair={slots.length === 2 || undefined}>
        {slots.map((index) => {
          const { departure, arrival, lines, via } = options[index]
          const end = arrivalMinute(arrival)
          const dayTag = day !== today(departure) || today(departure) !== today(end)
          return (
            <button
              type="button"
              key={index}
              aria-pressed={index === selected}
              onClick={() => select(index)}
            >
              <span>
                <b>{clock(departure)}</b>
                <ArrowRight size={12} />
                <b>{clock(end)}</b>
              </span>
              <span>
                {index === selected && <Check size={13} />}
                <strong>{lines.join(' + ')}</strong> · {duration(arrival - departure)}
              </span>
              <small>{dayTag ? dayLabel(today(departure), now) : via}</small>
            </button>
          )
        })}
      </div>
    </section>
  )
}
