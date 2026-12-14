import { served, type TripResult } from '../../shared/transit'
import { departureAt, passageAt } from '../../shared/passage'
import { cutShape } from '../../shared/routeShape'
import { distance } from '../../shared/geo'

export type SegmentChoice = { index?: number; start?: number; end?: number }

// Keep the feed's absolute indices. A service can call at the same stop twice,
// and the tracker and live updates always refer to the full sequence.
export function tripSection(trip: TripResult, selection: SegmentChoice = {}, whole = false) {
  const { calls } = trip
  const terminal = calls.length - 1
  const boarding = selection.start ?? (selection.index === terminal ? undefined : selection.index)
  const start = boarding ?? 0
  const end = selection.end ?? terminal
  const valid =
    Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start < end && end <= terminal
  const limited = valid && (start > 0 || end < terminal)
  const partial = limited && !whole
  const from = partial ? start : 0
  const to = partial ? end : terminal
  const first = !whole && boarding !== undefined ? from : calls.findIndex(served)
  const last = !whole && selection.end !== undefined ? to : calls.findLastIndex(served)
  const departure = calls[first] ? departureAt(calls, first, served) : (calls[from]?.departure ?? 0)
  const arrival = calls[last] ? passageAt(calls, last, served) : (calls[to]?.arrival ?? 0)
  const playable =
    (whole || valid) &&
    first >= from &&
    first < last &&
    last <= to &&
    served(calls[first]) &&
    served(calls[last]) &&
    departure < arrival
  return { from, to, limited, partial, first, last, departure, arrival, playable }
}
export type TripSection = ReturnType<typeof tripSection>

export function sectionGeometry(trip: TripResult, from: number, to: number, surveyed = false) {
  const { calls, path, offsets } = trip
  const stops = calls.slice(from, to + 1).map((c) => c.stop)
  const anchors =
    trip.line.mode === 'bus'
      ? undefined
      : stops.map((stop, i) => {
          const rail = path[offsets[from + i]]
          return rail && (surveyed || distance(stop.coord, rail) < 140) ? rail : stop.coord
        })
  return {
    stops,
    anchors,
    ...cutShape(trip, offsets[from], offsets[to]),
  }
}
