import type { Connection, JourneyResult, Operator } from '../../shared/transit'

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
  if (operator === 'tec') return focused ? 5000 : 15000
  return operator === 'stib' ? 15000 : 30000
}
