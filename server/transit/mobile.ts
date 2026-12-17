import { fleetFor } from '../../shared/fleet'
import { serviceCourse } from '../../shared/serviceCourse'
import { match, alignSpans, type Span } from '../../shared/railSurvey'
import { tunnelProfile } from '../../shared/tunnelProfile'
import {
  mapVehicle,
  rideClock,
  movingService,
  serviceProgress,
  traceOf,
  pinName,
  type MovingService,
  type TripResult,
  type AreaResult,
} from '../../shared/transit'
import { trackLegs } from '../../shared/trackLeg'
import type { Coord } from '../../shared/types'
import { hasAlignment } from '../../shared/routeShape'

const covered = new WeakMap<Coord[], Span[]>()

function nativeVehicle(v: MovingService) {
  const path = traceOf(v)
  const parts = path && trackLegs(path)
  const turns = parts && parts.length > 1 ? parts.slice(1).map((leg) => leg.from) : undefined
  return { ...v, family: fleetFor(v.line), turns }
}
export function nativeArea(result: AreaResult) {
  return {
    ...result,
    stops: result.stops.map((stop) => (stop.short ? stop : { ...stop, short: pinName(stop) })),
    vehicles: result.vehicles.map(nativeVehicle),
  }
}

// Compute the profile only for an opened service. Clients keep metre ranges
// for offline use. The live polling response doesn't repeat the long shape.
function sections(trip: TripResult) {
  const prior = covered.get(trip.path)
  if (prior) return prior
  if (!hasAlignment(trip)) return []
  const route = serviceCourse(trip)
  if (!route) return []
  const spans: Span[] = []
  const end = route.path.total
  const survey =
    trip.line.mode === 'metro' && trip.line.operator === 'tec'
      ? match(
          trip.line.name,
          trip.calls.map((c) => c.stop),
          route.stops,
        )
      : undefined
  if (survey) {
    spans.push(...alignSpans(survey.offsets, route.stops, survey.tunnels))
  } else {
    // Limit the work for intercity journeys. Each detected entrance is
    // resolved by the same 3 m scan and alignment guard as the cab view.
    const profile = tunnelProfile(trip, route)
    const stride = Math.max(12, end / 7000)
    for (let s = 0; s < end; s += stride) {
      const field = profile.section(s)?.tunnels
      if (!field) continue
      for (const [a, b] of field) {
        const last = spans.at(-1)
        if (last && a <= last[1]) last[1] = Math.max(last[1], b)
        else spans.push([a, b])
      }
      if (field.length) s = Math.max(s, field.at(-1)![1] - stride * 0.5)
    }
  }
  covered.set(trip.path, spans)
  return spans
}

// Same timetable, live timestamp, dwell at stops and geometry on all clients.
// Neither a playback nor a rider contribution can enter this public response.
export function nativeDisplay(trip: TripResult, at: number, full: boolean) {
  const progress = serviceProgress(trip, at)
  const privateClock =
    trip.line.operator === 'tec' &&
    progress &&
    (progress.source === 'planned' || progress.source === 'updated')
  const motion = privateClock ? undefined : mapVehicle(movingService(trip, at, progress))
  return {
    at,
    family: fleetFor(trip.line),
    index: progress?.uncertainNext ? undefined : progress?.index,
    stopped: progress?.atStop,
    done: progress?.done,
    waiting: progress?.waiting,
    pending: progress?.pendingDeparture,
    offset: progress?.routeOffset,
    motion: motion ? nativeVehicle(motion) : undefined,
    // Optional on-board time samples. These contain no observation and
    // must not be used by the public map, sharing, or arrival alerts.
    rideClock: privateClock
      ? rideClock(trip, at, progress, trip.line.mode === 'metro' ? 150 : 40)
      : undefined,
    tunnels: full ? sections(trip) : undefined,
  }
}
