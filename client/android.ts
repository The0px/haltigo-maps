import { stopResponse, type PlansSearch, type PlansStop } from './plans/protocol'
import { receiveNativeLanguage } from './language'
import { languages, type Language, type LanguageSetting } from '../shared/i18n'
import { useSyncExternalStore } from 'react'
import { stepText, type Ride } from '../shared/journey'
import type { Timetable } from '../shared/metro'
import type { Fix, Progress } from '../shared/tracking'
import type { Walk } from '../shared/types'
import { walkCourse } from '../shared/walking'
import type { Preferences } from './preferences'
import type { Operator, TripResult } from '../shared/transit'

type NativeChannel = {
  postMessage: (message: string) => void
  onmessage: ((event: MessageEvent<string>) => void) | null
}
declare global {
  interface Window {
    HaltigoNative?: NativeChannel
  }
}
export type NativeTrip = {
  stage: 'WALK' | 'WAIT' | 'RIDE' | 'ALIGHT' | 'DONE'
  title: string
  detail: string
  source: 'PHONE' | 'TEC' | 'USER' | 'SENSOR' | 'CLOCK' | 'WAIT' | 'STALE'
  label: string
  action?: string
  warning?: string
  progress: number
  eta?: number
  arrival?: number
  deadline?: number
  index?: number
  current?: number
  measured?: number
  away?: boolean
  fix?: Fix
  ride?: {
    operator?: Operator
    trip: string
    date: string
    from: number
    to: number
    line: string
    key: string
  }
}
export type NativeUpdate = {
  phase: 'IDLE' | 'CHECKING' | 'DOWNLOADING' | 'VERIFYING' | 'READY'
  version?: string
  percent?: number
  message?: string
  permitted: boolean
}

type NativeState = {
  type: 'state'
  language?: LanguageSetting
  systemLanguage?: Language
  version: string
  update: NativeUpdate
  locate: boolean
  motion: boolean
  notify: boolean
  promotion: string
  tracking: boolean
  starting?: boolean
  trip?: NativeTrip
}
type Command =
  | {
      type:
        | 'ready'
        | 'exit'
        | 'check'
        | 'downloadUpdate'
        | 'cancelUpdate'
        | 'allowUpdates'
        | 'installUpdate'
        | 'settings'
        | 'notifications'
        | 'request'
        | 'stop'
        | 'undo'
    }
  | ReturnType<typeof transitCommand>
  | { type: 'permission'; permission: 'locate' | 'motion' | 'notify' }
  | { type: 'language'; setting: LanguageSetting }
  | PlansSearch
  | { type: 'plans'; station: string; line?: string }
  | { type: 'wake'; enabled: boolean }
  | { type: 'preferences'; voice?: boolean; sensors?: boolean; stops?: boolean }
  | { type: 'confirm'; stage: NativeTrip['stage'] }
  | { type: 'correct'; key: string; index: number }

export function isAndroid() {
  return (
    typeof window !== 'undefined' &&
    window.location?.origin === 'https://haltigo.app' &&
    window.location.pathname === '/android' &&
    typeof window.HaltigoNative?.postMessage === 'function'
  )
}

let state: NativeState | undefined
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function useAndroid() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => undefined,
  )
}

function transmit(payload: string) {
  if (!isAndroid() || payload.length > 480000) return false
  try {
    window.HaltigoNative!.postMessage(payload)
    return true
  } catch {
    return false
  }
}
export function android(command: Command) {
  return transmit(JSON.stringify(command))
}

function back() {
  const panel = document.querySelector<HTMLElement>('.modal-layer:not([inert]) [role="dialog"]')
  const target = panel ?? document.activeElement ?? document
  const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  if (target.dispatchEvent(key) && !panel) android({ type: 'exit' })
}

export function connectAndroid() {
  if (!isAndroid()) return
  window.HaltigoNative!.onmessage = (event) => {
    let message: NativeState | PlansStop | { type: 'back' | 'showTrip' }
    try {
      message = JSON.parse(event.data)
    } catch {
      return
    }
    if (stopResponse(message))
      window.dispatchEvent(new CustomEvent('haltigo-plans-stop', { detail: message }))
    if (message?.type === 'back') back()
    if (message?.type === 'showTrip') window.dispatchEvent(new Event('haltigo-trip'))
    if (message?.type !== 'state') return
    receiveNativeLanguage(message.language, message.systemLanguage)
    state = message
    for (const listener of listeners) listener()
  }
  android({ type: 'ready' })
}

export type AndroidRequest = { rides?: Ride[]; before?: Walk; after?: Walk; deadline?: number }

function foot(walk?: Walk) {
  if (!walk || walk.path.length < 2 || walk.distance < 1) return
  const { offsets } = walkCourse(walk)
  return {
    path: walk.path,
    duration: Math.max(1, Math.round(walk.duration)),
    cues: walk.steps.map((step, i) => ({
      at: offsets[i],
      text: stepText(step),
      // A language change while walking must also reach the locked-screen service.
      labels: Object.fromEntries(languages.map((code) => [code, stepText(step, code)])),
    })),
  }
}

// Only transfer the rider's selected itinerary to this app's own native process.
export function androidJourney(
  { rides = [], before, after, deadline }: AndroidRequest,
  options?: { aboard?: boolean; voice?: boolean; sensors?: boolean; stops?: boolean },
) {
  const plan = {
    type: 'journey.v1',
    ...options,
    rides: rides.map(({ run, from, to }) => ({
      trip: run.trip.id,
      date: run.date,
      line: run.line,
      from: from.index,
      to: to.index,
      start: from.station.id,
      end: to.station.id,
    })),
    before: foot(before),
    after: foot(after),
    deadline,
  }
  const payload = JSON.stringify(plan)
  // Very long walks can approach the native bridge limit. Preserve the route
  // and current-language cues instead of rejecting an otherwise valid trip.
  return payload.length <= 480000
    ? payload
    : JSON.stringify(plan, (key, value) => (key === 'labels' ? undefined : value))
}

// No shape, origin address, location fix or notification text is sent across
// the bridge. The Android service resolves this public segment independently.
export function transitCommand(
  trip: TripResult,
  from: number,
  to: number,
  settings: Pick<Preferences, 'voice' | 'sensors' | 'alertMode'>,
  aboard: boolean,
) {
  return {
    type: 'transit.v1' as const,
    operator: trip.line.operator,
    ref: trip.ref,
    day: trip.day,
    from,
    to,
    start: trip.calls[from].stop.id,
    end: trip.calls[to].stop.id,
    aboard,
    voice: settings.voice,
    sensors: settings.sensors,
    stops: settings.alertMode === 'all',
  }
}
export function trackAndroid(request: AndroidRequest, settings: Preferences, aboard = false) {
  if (!isAndroid()) return false
  return transmit(
    androidJourney(request, {
      aboard,
      voice: settings.voice,
      sensors: settings.sensors,
      stops: settings.alertMode === 'all',
    }),
  )
}

export function changeDeparture(ride: Ride) {
  return transmit(androidJourney({ rides: [ride] }))
}

export function activeRide(tt: Timetable, trip?: NativeTrip): Ride | undefined {
  const ref = trip?.ride
  if (!ref || ref.operator) return
  const run = tt
    .day(ref.date)
    .find((r) => r.key === ref.key && r.line === ref.line && r.trip.id === ref.trip)
  if (!run || ref.from < 0 || ref.to >= run.visits.length || ref.from >= ref.to) return
  return { run, from: run.visits[ref.from], to: run.visits[ref.to] }
}

// Use the service's stop and confidence after a screen lock. Along-track metres
// are mapped between the same two platforms, even on a curved section.
export function androidProgress(tt: Timetable, ride: Ride, trip?: NativeTrip): Progress | undefined {
  if (
    !trip ||
    !trip.ride ||
    !['RIDE', 'ALIGHT'].includes(trip.stage) ||
    trip.ride.key !== ride.run.key ||
    trip.ride.from !== ride.from.index ||
    trip.ride.to !== ride.to.index
  )
    return
  const { run, from, to } = ride
  const { path, offsets } = tt.tracks[run.trip.pattern]
  const current = trip.current != null ? run.visits[trip.current] : undefined
  const last = current ?? run.visits[trip.index ?? from.index]
  if (!last || last.index < from.index || last.index > to.index) return
  const rest = run.visits.slice(last.index + 1, to.index + 1).filter((v) => !v.skipped)
  const next = rest[0]
  const low = offsets[from.index],
    high = offsets[to.index]
  const along = low + (high - low) * Math.min(1, Math.max(0, trip.progress / 1000))
  const offset = current
    ? offsets[current.index]
    : Math.max(offsets[last.index], Math.min(along, offsets[next?.index ?? to.index]))
  const source: Progress['source'] = trip.away
    ? 'outside'
    : (
        {
          PHONE: 'gps',
          TEC: 'tec',
          USER: 'hybrid',
          SENSOR: 'hybrid',
          CLOCK: 'timetable',
          WAIT: 'waiting',
          STALE: 'lost',
        } as const
      )[trip.source]
  const phone = source === 'gps' || source === 'outside'
  return {
    source,
    offset,
    current,
    last,
    next,
    remaining: rest.length,
    coord: phone && trip.fix ? trip.fix.coord : path.at(offset),
    measured: trip.measured ?? (phone ? trip.fix?.time : undefined) ?? 0,
    accuracy: phone ? trip.fix?.accuracy : undefined,
    observed: source === 'gps' || source === 'tec',
    completed: current?.index === to.index && !trip.away,
    arrival: trip.eta ?? to.arrival,
    toNext: next ? Math.max(0, offsets[next.index] - offset) : 0,
  }
}
