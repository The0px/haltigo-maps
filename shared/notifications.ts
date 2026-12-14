import type { Language } from './i18n'
import type { Ride } from './journey'
import type { Timetable } from './metro'

export type AlertMode = 'all' | 'arrival'
export const testDelay = 15
export type PushMessage = {
  language?: Language
  title: string
  body: string
  arrival?: boolean
  test?: boolean
}
export function identifyRide(ride: Ride) {
  return {
    key: ride.run.key,
    from: ride.from.index,
    to: ride.to.index,
    origin: ride.from.station.id,
    destination: ride.to.station.id,
  }
}
export type RideRef = ReturnType<typeof identifyRide>
export type WatchInfo = { ride: RideRef; mode: AlertMode; expires: number }
export type WatchStatus = { active?: WatchInfo }

// Only accept a real run in our own timetable. Keep the two station IDs in
// addition to the indices so a changed stopping pattern cannot retarget alerts.
export function resolveRide(tt: Timetable, ref: RideRef | undefined): Ride | undefined {
  if (
    !ref ||
    typeof ref.key !== 'string' ||
    ref.key.length > 300 ||
    !Number.isInteger(ref.from) ||
    !Number.isInteger(ref.to) ||
    ref.from < 0 ||
    ref.from >= ref.to
  )
    return
  const day = ref.key.slice(0, 10)
  if (!Object.hasOwn(tt.data.calendar, day)) return
  const run = tt.day(day).find((r) => r.key === ref.key)
  if (!run) return
  const from = run.visits[ref.from],
    to = run.visits[ref.to]
  if (!from || !to || from.station.id !== ref.origin || to.station.id !== ref.destination) return
  return { run, from, to }
}
