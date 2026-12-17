import { clamp, distance } from './geo'
import type { Coord } from './types'

export const gpsLifetime = 36

export function correctionSeconds(metres: number, rate: number) {
  const ordinary = 0.35 + Math.abs(metres) / rate
  return clamp(ordinary - Math.max(0, ordinary - 5.2) * 0.55, 0.6, 14)
}

export function validObservation(
  source: 'gps' | 'network',
  time: number,
  now: number,
  unchangedSince?: number,
) {
  const age = now - time
  return (
    age >= -15 &&
    age < (source === 'gps' ? gpsLifetime : 90) &&
    (unchangedSince == null || now - unchangedSince < gpsLifetime)
  )
}

type Reading = { coord: Coord; time: number; speed?: number; unchangedSince?: number }

// Use only points from one dated trip. A clock refresh in a tunnel is not
// evidence of movement. A confirmed platform dwell can last indefinitely.
export function movementEvidence(last: Reading | undefined, point: Reading, stopped: boolean) {
  if (!last || point.time <= last.time) return {}
  const elapsed = point.time - (last.unchangedSince ?? last.time)
  const metres = distance(last.coord, point.coord)
  if (metres === 0 && !stopped) return { unchangedSince: last.unchangedSince ?? last.time }
  if (elapsed < gpsLifetime && metres > 45 + 36 * elapsed) return { jump: true }
  if (
    !stopped &&
    point.time - last.time <= gpsLifetime &&
    metres >= 3 &&
    metres <= 40 &&
    last.speed != null &&
    last.speed < 0.6 &&
    (point.speed ?? 0) >= 0.6
  )
    return { previousStop: last.coord }
  return {}
}

// Display only. Never feed projected metres into boarding, arrival, or notifications.
export interface Coast {
  speed: number
  limit: number
}

// Slow down as the last report ages and brake to a halt before the next
// platform. This is shared by the local trams, national fleet and cabs.
export function coastDistance({ speed, limit }: Coast, seconds: number) {
  const remaining = Math.min(300, limit)
  if (!(remaining > 0) || !(speed >= 0.6) || !(seconds > 0)) return 0
  const age = Math.min(46, seconds)
  const elapsed = age <= 12 ? age : 12 + (age - 12) * 0.75 * (1 - (age - 12) / 68)
  const projected = elapsed * Math.min(speed, 20)
  const braking = Math.min(65, remaining / 2, speed * 3)
  const cruise = remaining - braking
  if (projected <= cruise) return projected
  const rest = Math.max(0, 1 - (projected - cruise) / (2 * braking))
  return remaining - braking * rest * rest
}
