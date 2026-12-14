import { X } from 'lucide-react'
import { tr } from '../../shared/i18n'
import { modes, operators, type TransitFilter } from '../../shared/transit'
import type { Line, Place } from '../../shared/types'
import { Lines } from '../components/Common'
import type { TimeMode } from '../components/JourneyTime'
import { modesUI, modeLabel, operatorLabel } from './common'
import { localOnly, showLines, toggleFilter } from './filtering'

export type TripDraft = {
  from?: Place
  to?: Place
  at?: number
  mode?: TimeMode
  planning?: boolean
  saved?: boolean
}
type Filters = {
  filter: TransitFilter
  change: (filter: TransitFilter) => void
  lines: Line[]
  metro: (line?: Line) => void
  line?: Line
  nearMetro: boolean
  loading?: boolean
}
export function NetworkLines({ nearMetro, filter, change, metro, lines, line, loading }: Filters) {
  const active = !!(filter.mode || filter.operator)
  const apply = (v: TransitFilter) => (localOnly(v) ? metro() : change(v))
  return (
    <div className="be-filters" aria-busy={loading}>
      <div className="filter-heading">
        <strong>{tr('Transports')}</strong>
        {active ? (
          <button type="button" onClick={() => change({})} disabled={loading}>
            <X size={14} />
            {tr('Tout afficher')}
          </button>
        ) : (
          <span>{tr('Tous les réseaux')}</span>
        )}
      </div>
      <div role="group" aria-label={tr('Réseaux')} className="be-operators">
        {operators.map((operator) => (
          <button
            type="button"
            key={operator}
            disabled={loading}
            onClick={() => apply(toggleFilter(filter, { operator }))}
            aria-pressed={filter.operator === operator}
            className={operator}
          >
            <i />
            {operatorLabel(operator)}
          </button>
        ))}
      </div>
      <div role="group" aria-label={tr('Modes de transport')} className="be-modes">
        {modes.map((mode) => {
          const Icon = modesUI[mode]
          return (
            <button
              key={mode}
              type="button"
              disabled={loading}
              onClick={() => apply(toggleFilter(filter, { mode }))}
              aria-pressed={filter.mode === mode}
            >
              <Icon size={17} />
              {modeLabel(mode)}
            </button>
          )
        })}
      </div>
      {showLines(filter, nearMetro) && (
        <fieldset className="metro-shortcuts" disabled={loading}>
          <legend>{tr('Métro léger de Charleroi')}</legend>
          <Lines
            lines={lines}
            value={line}
            all={localOnly(filter) && !line}
            onChange={(v) => metro(line === v ? undefined : v)}
          />
        </fieldset>
      )}
    </div>
  )
}
