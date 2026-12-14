import { operatorModes, type TransitFilter, type Operator, type Mode } from '../../shared/transit'

export const charleroi: TransitFilter = { operator: 'tec', mode: 'metro' }
export function localOnly({ operator, mode }: TransitFilter) {
  return operator === charleroi.operator && mode === charleroi.mode
}

export function toggleFilter(
  current: TransitFilter,
  choice: { operator: Operator } | { mode: Mode },
): TransitFilter {
  let { operator, mode } = current
  if ('operator' in choice) {
    operator = choice.operator === operator ? undefined : choice.operator
    if (operator && mode && !operatorModes[operator].includes(mode)) mode = undefined
  } else {
    mode = choice.mode === mode ? undefined : choice.mode
    if (mode && operator && !operatorModes[operator].includes(mode)) operator = undefined
  }
  return { operator, mode }
}

export function showLines({ operator, mode }: TransitFilter, nearMetro: boolean) {
  return nearMetro && (!operator || operator === 'tec') && (!mode || mode === 'metro')
}
