import { tr } from '../../shared/i18n'
import { useId, useRef } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { phoneLayout } from '../mobile'
import { padTime, pastedTime } from '../calendar'

type TimeProps = { label: string; value: string; onChange: (next: string) => void }

export function TimeEditor({ label, value, onChange }: TimeProps) {
  const title = useId()
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const parts = value.split(':')
  function setPart(i: number, s: string) {
    const next = [...parts]
    next[i] = s
    onChange(next.join(':'))
  }
  function shift(i: number, by: number) {
    const limit = i ? 60 : 24
    setPart(i, padTime((Number(parts[i]) + by + limit) % limit))
  }
  function part(i: number) {
    const name = i ? tr('Minutes') : tr('Heures')
    const max = i ? 59 : 23
    const text = parts[i]
    return (
      <div className="time-part">
        <button
          type="button"
          aria-label={i ? tr('Augmenter les minutes') : tr('Augmenter les heures')}
          onClick={() => shift(i, 1)}
        >
          <ChevronUp size={18} />
        </button>
        <input
          type="text"
          inputMode="numeric"
          enterKeyHint={i ? 'done' : 'next'}
          role="spinbutton"
          ref={(node) => {
            inputs.current[i] = node
          }}
          aria-label={name}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={text ? +text : undefined}
          aria-invalid={!text || +text > max}
          placeholder="00"
          autoComplete="off"
          value={text}
          onFocus={(e) => e.currentTarget.select()}
          onClick={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            const raw = e.currentTarget.value
            if (/^\d$/.test(raw)) setPart(i, padTime(+raw))
          }}
          onPaste={(e) => {
            const time = pastedTime(e.clipboardData.getData('text'))
            if (time) {
              e.preventDefault()
              onChange(time)
            }
          }}
          onChange={(e) => {
            const raw = e.target.value
            const time = pastedTime(raw)
            if (time) {
              onChange(time)
              return
            }
            if (!/^\d{0,2}$/.test(raw)) return
            if (!i && (raw.length === 2 || +raw > 2) && +raw <= max) {
              setPart(i, padTime(+raw))
              inputs.current[1]?.focus()
              inputs.current[1]?.select()
            } else setPart(i, raw)
          }}
          onKeyDown={(e) => {
            const step = i ? 5 : 1
            if (!i && e.key === 'Enter' && phoneLayout()) inputs.current[1]?.focus()
            else if (e.key === 'ArrowUp') shift(i, 1)
            else if (e.key === 'ArrowDown') shift(i, -1)
            else if (e.key === 'PageUp') shift(i, step)
            else if (e.key === 'PageDown') shift(i, -step)
            else if (e.key === 'Home') setPart(i, '00')
            else if (e.key === 'End') setPart(i, String(max))
            else if (!i && (e.key === 'ArrowRight' || e.key === ':' || e.key === 'h'))
              inputs.current[1]?.focus()
            else if (i && (e.key === 'ArrowLeft' || (e.key === 'Backspace' && !text)))
              inputs.current[0]?.focus()
            else return
            e.preventDefault()
            if (document.activeElement === e.currentTarget) e.currentTarget.select()
          }}
        />
        <button
          type="button"
          aria-label={i ? tr('Diminuer les minutes') : tr('Diminuer les heures')}
          onClick={() => shift(i, -1)}
        >
          <ChevronDown size={18} />
        </button>
      </div>
    )
  }
  return (
    <div className="time-editor" role="group" aria-labelledby={title}>
      <div>
        <h3 id={title}>{label}</h3>
        <small>{tr('Heure de Bruxelles')}</small>
      </div>
      <div className="time-digits">
        {part(0)}
        <b aria-hidden>:</b>
        {part(1)}
      </div>
    </div>
  )
}
