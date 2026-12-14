import type { Station } from './types'
import { headsign, type Timetable } from './metro'

export type AppleSession = { station: Station; token: string }
export type Passage = {
  line: string
  destination: string
  departure: number
  updated: boolean
  cancelled: boolean
}
export function nextTrams(tt: Timetable, station: Station, now: number, line?: string): Passage[] {
  return tt
    .nextAt(station.id, now, line, 4)
    .filter(({ visit }) => visit.board || visit.skipped)
    .slice(0, 4)
    .map(({ run, visit }) => ({
      line: run.line,
      destination: headsign(run.pattern),
      departure: visit.departure,
      updated: visit.updated,
      cancelled: run.cancelled || visit.skipped,
    }))
}

export function plansPath(id: string, line?: string) {
  const search = new URLSearchParams({ station: id })
  if (line) search.set('line', line)
  return '/plans.html?' + search
}
