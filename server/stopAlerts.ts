import { translator, type Language } from '../shared/i18n'
import { clamp } from '../shared/geo'
import type { Ride } from '../shared/journey'
import { passage, type Timetable, type Train, type Visit } from '../shared/metro'
import type { AlertMode, PushMessage } from '../shared/notifications'
import { rideProgress } from '../shared/tracking'

export type Cursor = {
  last: number
  delay?: number
}
export type Decision = Cursor & {
  message?: PushMessage
  done?: boolean
}
export function startCursor(ride: Ride): Cursor {
  // A single-stop ride can still get a warning just before arrival.
  return { last: ride.from.index - 1 }
}

function stopMessage(
  ride: Ride,
  stop: Visit,
  next: Visit | undefined,
  source: 'tec' | 'passed' | 'estimated',
  language: Language,
): PushMessage {
  const tr = translator(language)
  const title = ride.run.line + ' · ' + stop.station.name
  const estimated = source === 'estimated'
  const passed = source === 'passed'
  if (!next)
    return {
      title: estimated ? title + (' ' + tr('· Arrivée estimée')) : title,
      body: estimated
        ? tr('Vérifie le nom de la station avant de descendre.')
        : passed
          ? tr('La rame a dépassé ta station de descente. Vérifie ta position.')
          : tr('La rame est à ta destination. Descends ici.'),
      arrival: true,
    }
  const reminder = next.index === ride.to.index
  const detail = reminder
    ? tr('Prépare-toi à descendre à') + ' ' + next.station.name + '.'
    : tr('Prochain arrêt,') + ' ' + next.station.name + '.'
  return {
    title: estimated ? title + (' ' + tr('· Estimé')) : title,
    body: (passed ? tr('Arrêt dépassé.') + ' ' : '') + detail,
    arrival: reminder,
  }
}

export function decideStop(
  tt: Timetable,
  ride: Ride,
  train: Train | undefined,
  mode: AlertMode,
  previous: Cursor,
  now: number,
  language: Language = 'fr',
): Decision {
  const tr = translator(language)
  const cursor: Cursor = { last: previous.last, delay: previous.delay }
  const { from, to, run } = ride
  if (run.cancelled || from.skipped || to.skipped)
    return {
      ...cursor,
      done: true,
      message: {
        title:
          run.line + (run.cancelled ? ' ' + tr('· Course supprimée') : ' ' + tr('· Arrêt non desservi')),
        body: tr('Vérifie ton trajet dans Haltigo Maps. Les alertes de cette course s’arrêtent ici.'),
      },
    }
  const stops = run.visits.slice(from.index, to.index + 1).filter((s) => !s.skipped)
  const observation = train?.key === run.key && !train.inconsistent ? train.observation : undefined
  const fresh =
    observation &&
    now - observation.time <= 45 &&
    observation.time <= now + 5 &&
    observation.line === run.line &&
    observation.trip === run.trip.id &&
    (!observation.date || observation.date === run.date)
      ? observation
      : undefined
  const progress = fresh && rideProgress(tt, ride, now, undefined, fresh)
  let reached: Visit | undefined
  let source: 'tec' | 'passed' | 'estimated' = 'estimated'
  let delay = cursor.delay
  if (progress?.source === 'waiting') return cursor
  if (progress?.observed) {
    source = progress.current ? 'tec' : 'passed'
    reached = progress.current ?? progress.last
    // Carry a measured delay across a tunnel only for uncorrected times.
    if (reached.index > from.index || progress.measured >= from.departure)
      delay = clamp(progress.arrival - to.arrival + (to.departure - to.scheduled), -300, 1800)
    if (reached.index === from.index && (progress.current || progress.toNext > 700))
      return { ...cursor, delay }
  } else if (
    fresh &&
    train?.offset != null &&
    train.offset > tt.tracks[run.trip.pattern].offsets[to.index] + 100
  ) {
    source = 'passed'
    reached = to
  } else {
    // Use real Brussels service times, including corrections and identical
    // published minutes, even if a foreground GPS fix is no longer available.
    const expected = (s: Visit) => passage(s, run) + (s.updated ? 0 : (delay ?? 0))
    if (now < expected(from)) return cursor
    reached = stops.findLast((s) => expected(s) <= now)
    if (reached === from && (stops.length > 2 || now < expected(to) - 40)) return cursor
    if (reached && reached !== from && now - expected(reached) > 75)
      return { last: Math.max(cursor.last, reached.index), delay, done: reached === to }
  }
  if (!reached || reached.index <= cursor.last) return { ...cursor, delay }
  const next = stops.find((s) => s.index > reached.index)
  const result: Decision = { last: reached.index, delay, done: !next }
  if (reached.index === from.index) {
    if (next === to)
      result.message = {
        title:
          run.line +
          (source === 'estimated' ? ' ' + tr('· Arrivée estimée') : ' ' + tr('· Arrivée proche')),
        body: tr('Prépare-toi à descendre à') + ' ' + to.station.name + '.',
        arrival: true,
      }
  } else if (mode === 'all' || !next || next === to)
    result.message = stopMessage(ride, reached, next, source, language)
  return result
}
