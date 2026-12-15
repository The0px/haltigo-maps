import type { Connection, JourneyResult, Operator } from '../../shared/transit'
import { tr } from '../../shared/i18n'

export function positionLabel(source: string, projected: boolean) {
  if (!projected && source === 'gps') return tr('Position transmise')
  if (!projected && source === 'network') return tr('Position du réseau')
  return tr('Position estimée')
}

// Clocks and platforms can change between polls. Keep a rider's choice by
// service day, run and boarding points, not by its rank in the search.
export function connectionKey(journey: Connection) {
  return JSON.stringify(
    journey.legs.map((l) => [
      l.line.operator,
      l.day,
      l.ref,
      l.start,
      l.end,
      l.from.stop.id,
      l.to.stop.id,
    ]),
  )
}

export function journeyChoice(result?: JourneyResult, preferred?: string) {
  const list = result?.journeys
  const match = preferred && list ? list.findIndex((j) => connectionKey(j) === preferred) : 0
  const index = Math.max(0, match)
  const journey = list?.[index]
  return { index, journey, key: journey && connectionKey(journey), changed: !!journey && match < 0 }
}

export function liveWindow(at: number | undefined, now: number) {
  return !at || (at >= now - 3600 && at <= now + 3 * 3600)
}
export function serviceInterval(operator: Operator, focused: boolean) {
  if (operator === 'tec') return focused ? 5000 : 7500
  if (operator === 'sncb' && focused) return 5000
  return operator === 'stib' ? 15000 : 30000
}

export function areaInterval(operator: Operator | undefined, radius: number, preview: boolean) {
  if (preview) return 0
  if (operator && operator !== 'tec') return serviceInterval(operator, false)
  return radius <= 6300 ? 5000 : 10000
}

// Keep a steady start-to-start interval on a slow connection. Never issue
// overlapping requests or a burst of catch-up work after reconnecting.
export function pollAfter(interval: number, elapsed: number, failed: boolean) {
  if (failed) return Math.max(interval, 10000)
  return Math.max(1000, interval - Math.max(0, elapsed))
}
