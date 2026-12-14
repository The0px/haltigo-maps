import type { Timetable } from '../../shared/metro'
import type { Coord } from '../../shared/types'

// Walk a single real pattern. Opposite directions on the M3 serve different
// stops, so merging them or sorting stations by distance invents connections.
export function stationSequence(tt: Timetable, center: Coord, line?: string, selected?: string) {
  const { stations, platforms, patterns } = tt.data
  const stop = selected ? stations[selected] : undefined
  const start = stop && (!line || stop.lines.includes(line)) ? stop : tt.closest(center, line)[0]
  if (!start) return
  const route = line ?? start.lines[0]
  const choices = patterns.filter(
    (p) => p.line === route && p.stops.some((id) => platforms[id].station === start.id),
  )
  const score = (stops: string[]) =>
    stops.length + (platforms[stops[0]].station === 'gs:tec:p_MCEN' ? 0.5 : 0)
  const pattern = choices.sort((a, b) => score(b.stops) - score(a.stops))[0]
  if (!pattern) return
  const stops = pattern.stops.map((id) => stations[platforms[id].station])
  return { stops, index: stops.indexOf(start), line: route, filter: line }
}
