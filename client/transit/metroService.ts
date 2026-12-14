import type { Timetable } from '../../shared/metro'
import type { TripResult } from '../../shared/transit'
import { distance } from '../../shared/geo'
import type { RailNetwork } from '../map/railNetwork'

export function isCharleroi(trip: TripResult | undefined) {
  return trip?.line.operator === 'tec' && trip.line.mode === 'metro'
}

// A platform change or a replacement bus must not inherit the surveyed
// track. Compare the original feed coordinates before moving any markers.
export function metroService(trip: TripResult | undefined, tt: Timetable, rails: RailNetwork) {
  if (!trip || !isCharleroi(trip) || !rails.tracks.length) return
  const run = tt.day(trip.day).find((run) => run.trip.id === trip.ref && run.line === trip.line.name)
  if (!run || run.visits.length !== trip.calls.length) return
  const rail = rails.tracks[run.trip.pattern]
  if (!rail?.survey || rail.offsets.length !== run.visits.length) return
  for (const [i, v] of run.visits.entries()) {
    const original = tt.data.platforms[v.platform]
    if (!original || distance(original.coord, trip.calls[i].stop.coord) > 25) return
  }
  const offsets = rail.offsets.map((s) => rail.path.lowerBound(s))
  if (offsets.some((idx, i) => rail.path.lengths[idx] !== rail.offsets[i])) return
  return { run, rail, tt, offsets }
}
export type MetroService = NonNullable<ReturnType<typeof metroService>>
