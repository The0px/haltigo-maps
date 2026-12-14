import { tr } from './i18n'
import type { Alert } from './types'
import { covers, type Timetable } from './metro'
import type { Ride } from './journey'
import { today } from './time'

export function concerns(tt: Timetable, now: number) {
  const items = tt.alerts.filter((alert) => {
    if (!covers(alert, now, Infinity)) return false
    if (!alert.trips.length) return true
    return alert.trips.some((t) => {
      const run = tt.day(t.date || today(now)).find((r) => r.trip.id === t.id)
      return !run || run.last >= now - 120
    })
  })
  const known = new Set(
    items
      .filter((a) => a.cancelled)
      .flatMap((a) => a.trips.map((t) => (t.date ?? today(now)) + ':' + t.id)),
  )
  // A cancellation can be issued via trip updates before it appears in the alert feed.
  for (const run of tt.upcoming(now)) {
    if (!run.cancelled || run.last < now - 120 || known.has(run.key)) continue
    items.push({
      id: run.key,
      lines: [run.line],
      stations: [],
      trips: [{ date: run.date, id: run.trip.id }],
      title: tr('Course supprimée'),
      detail: '',
      periods: [],
      cancelled: true,
    })
  }
  return items
}

export function concernsRide(a: Alert, r: Ride) {
  if (!a.lines.includes(r.run.line) || !covers(a, r.from.departure, r.to.arrival)) return false
  if (
    a.trips.length &&
    !a.trips.some((t) => t.id === r.run.trip.id && (!t.date || t.date === r.run.date))
  )
    return false
  if (
    a.stations.length &&
    !r.run.visits.some(
      (v) => v.index >= r.from.index && v.index <= r.to.index && a.stations.includes(v.station.id),
    )
  )
    return false
  return true
}
