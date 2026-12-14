import { useState } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { tr } from '../../shared/i18n'
import {
  modes,
  operatorModes,
  operators,
  type Mode,
  type Operator,
  type TransitFilter,
} from '../../shared/transit'
import type { Line, Place } from '../../shared/types'
import { Lines } from '../components/Common'
import { Modal, useModal } from '../components/Modal'
import type { TimeMode } from '../components/JourneyTime'
import { modesUI, modeLabel, operatorLabel } from './common'

export type TripDraft = {
  from?: Place
  to?: Place
  at?: number
  mode?: TimeMode
  planning?: boolean
  saved?: boolean
}
export const charleroi: TransitFilter = { operator: 'tec', mode: 'metro' }
export const localOnly = (f: TransitFilter) =>
  f.operator === charleroi.operator && f.mode === charleroi.mode

type Filters = {
  filter: TransitFilter
  change: (filter: TransitFilter) => void
  lines: Line[]
  metro: (line?: Line) => void
  line?: Line
  loading?: boolean
}

function FilterDialog({ filter, change, lines, line, metro, close }: Filters & { close: () => void }) {
  const control = useModal(close)
  const [draft, setDraft] = useState(filter)
  const [localLine, setLocalLine] = useState(line)
  const local = localOnly(draft)
  const set = (next: TransitFilter) => {
    setDraft(next)
    if (!localOnly(next)) setLocalLine(undefined)
  }
  function selectOperator(v: Operator) {
    const operator = v === draft.operator ? undefined : v
    const mode =
      operator && draft.mode && !operatorModes[operator].includes(draft.mode) ? undefined : draft.mode
    set({ operator, mode })
  }
  function selectMode(v: Mode) {
    const mode = draft.mode === v ? undefined : v
    const operator =
      mode && draft.operator && !operatorModes[draft.operator].includes(mode)
        ? undefined
        : draft.operator
    set({ operator, mode })
  }
  const apply = () => control.finish(() => (local ? metro(localLine) : change(draft)))
  return (
    <Modal
      title={tr('Filtres')}
      icon={SlidersHorizontal}
      control={control}
      className="network-filters"
      footer={
        <>
          <button className="soft-btn" onClick={() => set({})}>
            {tr('Réinitialiser')}
          </button>
          <button className="primary" onClick={apply}>
            {tr('Valider')}
          </button>
        </>
      }
    >
      <div className="be-filters">
        <h3>{tr('Réseaux')}</h3>
        <div role="group" aria-label={tr('Réseaux')} className="be-operators">
          {operators.map((o) => (
            <button
              type="button"
              key={o}
              onClick={() => selectOperator(o)}
              aria-pressed={draft.operator === o}
              className={o}
            >
              <i />
              {operatorLabel(o)}
            </button>
          ))}
        </div>
        <h3>{tr('Modes de transport')}</h3>
        <div role="group" aria-label={tr('Modes de transport')} className="be-modes">
          {modes.map((m) => {
            const Icon = modesUI[m]
            return (
              <button
                key={m}
                type="button"
                onClick={() => selectMode(m)}
                aria-pressed={m === draft.mode}
              >
                <Icon size={20} />
                {modeLabel(m)}
              </button>
            )
          })}
        </div>
      </div>
      <div className="local-choice">
        <h3>{tr('Métro léger de Charleroi')}</h3>
        <Lines
          lines={lines}
          value={localLine}
          all={local && !localLine}
          onChange={(v) => {
            setDraft(charleroi)
            setLocalLine(v)
          }}
        />
      </div>
    </Modal>
  )
}

export function FilterButton(props: Filters) {
  const [open, show] = useState(false)
  const label = tr('Filtres')
  return (
    <>
      <button
        className="network-filter"
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={props.loading}
        onClick={() => show(true)}
      >
        <SlidersHorizontal size={17} />
      </button>
      {open && <FilterDialog {...props} close={() => show(false)} />}
    </>
  )
}

export function NetworkLines({ nearMetro, ...props }: Filters & { nearMetro: boolean }) {
  const { filter, change, metro, lines } = props
  const { operator, mode } = filter
  const active = operator || mode
  const quick = nearMetro && !active
  if (quick)
    return (
      <Lines lines={lines} onChange={(v) => (v ? metro(v) : change({}))}>
        <FilterButton {...props} />
      </Lines>
    )
  return (
    <div className="lines network-lines" role="group" aria-label={tr('Modes de transport')}>
      <button className="all-lines" aria-pressed={!active} onClick={() => change({})}>
        {tr('Toutes')}
      </button>
      {operator && (
        <button
          className={'carrier-filter ' + operator}
          onClick={() => change({ mode })}
          aria-label={tr('Effacer') + ' · ' + operatorLabel(operator)}
        >
          <i />
          {operatorLabel(operator)}
          <X size={14} />
        </button>
      )}
      {(!active ? modes : mode ? [mode] : []).map((m) => {
        const Icon = modesUI[m]
        return (
          <button
            key={m}
            type="button"
            className="quick-mode"
            title={modeLabel(m)}
            aria-label={modeLabel(m)}
            aria-pressed={m === mode}
            onClick={() => change({ operator, mode: m === mode ? undefined : m })}
          >
            <Icon size={17} />
            {m === mode && (
              <>
                {modeLabel(m)}
                <X size={13} />
              </>
            )}
          </button>
        )
      })}
      <FilterButton {...props} />
    </div>
  )
}
