import { isLanguage, type Language } from '../../shared/i18n'
import { modes, operators, type TransitFilter } from '../../shared/transit'
import { isHomeCity, type HomeCity } from '../regions'

export const searchPage = '/plans.html?search=1'
export type PlansSearch = TransitFilter & {
  type: 'plansSearch'
  query: string
  language: Language
  city: HomeCity
  local?: boolean
  line?: string
}

export function searchRequest(data: unknown): PlansSearch | undefined {
  if (typeof data === 'string') {
    if (data.length > 2048) return
    try {
      data = JSON.parse(data)
    } catch {
      return
    }
  }
  if (!data || typeof data !== 'object') return
  const p = data as Partial<PlansSearch>
  if (
    p.type !== 'plansSearch' ||
    typeof p.query !== 'string' ||
    p.query.length > 120 ||
    !isLanguage(p.language) ||
    !isHomeCity(p.city) ||
    (p.operator !== undefined && !operators.includes(p.operator)) ||
    (p.mode !== undefined && !modes.includes(p.mode)) ||
    (p.local !== undefined && typeof p.local !== 'boolean') ||
    (p.line !== undefined && (typeof p.line !== 'string' || !/^M[1-9]$/.test(p.line)))
  )
    return
  return {
    type: p.type,
    query: p.query,
    language: p.language,
    city: p.city,
    operator: p.operator,
    mode: p.mode,
    local: p.local,
    line: p.line,
  }
}

export type PlansStop = { type: 'plansStop'; id: string }
export function stopResponse(data: unknown): data is PlansStop {
  if (!data || typeof data !== 'object') return false
  const { type, id } = data as Partial<PlansStop>
  return (
    type === 'plansStop' &&
    Object.keys(data).length === 2 &&
    typeof id === 'string' &&
    id.length <= 400 &&
    !/[\u0000-\u001f\u007f]/.test(id) &&
    operators.some((o) => id.startsWith(o + ':') && id.slice(o.length + 1).trim().length > 0)
  )
}
