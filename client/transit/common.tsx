import {
  BusFront,
  TrainFront,
  TramFront,
  TrainFrontTunnel,
  Star,
  ChevronRight,
  TriangleAlert,
  MapPin,
  Clock3,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { language, tr } from '../../shared/i18n'
import { clock, dayLabel, today, nowSeconds } from '../../shared/time'
import {
  applyProgress,
  operatorName,
  type TripProgress,
  type AreaResult,
  type TripResult,
  type Operator,
  type Mode,
  type LineInfo,
  type TransitStop,
  type Realtime,
  type TransitRequests,
  type TransitAction,
  type ServiceTime,
} from '../../shared/transit'
import { api } from '../api'

export const modesUI = { train: TrainFront, bus: BusFront, tram: TramFront, metro: TrainFrontTunnel }
export const modeLabel = (m: Mode) =>
  tr(({ train: 'Train', bus: 'Bus', tram: 'Tram', metro: 'Métro' } as const)[m])
export const serviceLabel = (m: Mode, o: Operator) =>
  m === 'metro' && o === 'tec' ? tr('Métro léger') : modeLabel(m)
export const operatorLabel = (a: Operator) =>
  language() === 'nl'
    ? a === 'sncb'
      ? 'NMBS'
      : a === 'stib'
        ? 'MIVB'
        : operatorName[a]
    : operatorName[a]
export const stopIcon = (s: TransitStop) =>
  modesUI[(['train', 'metro', 'tram', 'bus'] as const).find((v) => s.modes.includes(v)) ?? 'bus']
export const lineColor = (l: LineInfo) => {
  const c = l.color
  const r = parseInt(c.slice(1, 3), 16),
    g = parseInt(c.slice(3, 5), 16),
    b = parseInt(c.slice(5, 7), 16)
  return { backgroundColor: c, color: r * 299 + g * 587 + b * 114 > 144000 ? '#151b26' : 'white' }
}
export function LineBadge({ line, number }: { line: LineInfo; number?: string }) {
  const Icon = modesUI[line.mode]
  return (
    <span
      className="be-badge"
      style={lineColor(line)}
      title={serviceLabel(line.mode, line.operator) + ' · ' + operatorLabel(line.operator)}
    >
      <Icon size={15} />
      {line.name}
      {number ? ' ' + number : ''}
    </span>
  )
}
export function TransportTime({ time, now }: { time: number; now: number }) {
  return (
    <span className="be-time">
      {today(time) !== today(now) && <small>{dayLabel(today(time), now)} </small>}
      {clock(time)}
    </span>
  )
}
// The board shows whole minutes. Compare the same visible minutes so a
// sub-minute change never strikes out a time in favour of an identical one.
export const minuteDifference = (time: ServiceTime) =>
  Math.floor(time.departure / 60) - Math.floor(time.scheduled / 60)
export function ServiceStatus({ time, train }: { time: ServiceTime; train: boolean }) {
  const delay = minuteDifference(time)
  const cancelled = time.status === 'cancelled' || time.status === 'skipped'
  return (
    <span className="be-status">
      {time.platform && !cancelled && (
        <b className={time.plannedPlatform ? 'changed' : ''}>
          {time.plannedPlatform && train && tr('Nouvelle voie') + ' · '}
          {tr(train ? 'Voie {0}' : 'Quai {0}', time.platform)}
        </b>
      )}
      <span
        className={
          cancelled ? 'cancel' : delay > 0 ? 'late' : time.status === 'updated' ? 'live' : 'scheduled'
        }
      >
        {cancelled
          ? tr(time.status === 'cancelled' ? 'Course supprimée' : 'Arrêt non desservi')
          : time.status === 'updated'
            ? delay > 0
              ? tr('Retard de {0} min', delay)
              : delay < 0
                ? tr('En avance de {0} min', -delay)
                : tr('À l’heure')
            : tr('Prévu')}
      </span>
    </span>
  )
}
export function TransportStop({
  stop,
  choose,
  saved,
  detail,
}: {
  stop: TransitStop
  choose: () => void
  saved?: boolean
  detail?: string
}) {
  const Icon = stopIcon(stop) ?? MapPin
  return (
    <button className="be-row" onClick={choose}>
      <span className={'be-mode ' + stop.operator}>
        <Icon size={20} />
      </span>
      <span className="be-copy">
        <strong>{stop.name}</strong>
        <small>
          {operatorLabel(stop.operator)} ·{' '}
          {detail || stop.modes.map((m) => serviceLabel(m, stop.operator)).join(' · ')}
        </small>
      </span>
      {saved && <Star size={16} fill="#ffce28" />}
      <ChevronRight size={17} />
    </button>
  )
}
export function Alerts({ data, expanded }: { data: Realtime; expanded?: boolean }) {
  if (!data.alerts.length) return null
  return (
    <details className="be-alerts" open={expanded}>
      <summary>
        <TriangleAlert size={18} />
        {tr('Perturbations')}
        <ChevronRight size={16} />
      </summary>
      {data.alerts.map(({ title, detail, network }, i) => (
        <article key={i}>
          <strong>
            {network && tr('Sur le réseau') + ' · '}
            {title}
          </strong>
          {detail !== title && <p>{detail}</p>}
        </article>
      ))}
    </details>
  )
}
type ResponseOf<K extends TransitAction> = TransitRequests[K][1]
export async function transit<K extends TransitAction>(
  action: K,
  options: TransitRequests[K][0],
  signal?: AbortSignal,
  previous?: ResponseOf<K>,
) {
  if (action === 'area' && previous && (previous as AreaResult).tracks) {
    const area = await api<AreaResult>(
      'transit',
      { ...options, action, tracks: false, language: language() },
      signal,
    )
    return { ...area, tracks: (previous as AreaResult).tracks } as ResponseOf<K>
  }
  if (action === 'trip' && previous) {
    const updates = await api<TripProgress>(
      'transit',
      { ...options, action: 'progress', language: language() },
      signal,
    )
    const refreshed = applyProgress(previous as TripResult, updates)
    if (refreshed) return refreshed as ResponseOf<K>
  }
  return api<ResponseOf<K>>(
    'transit',
    {
      ...options,
      ...('at' in options && options.at === 0 ? { at: nowSeconds() } : {}),
      action,
      language: language(),
    },
    signal,
  )
}
// A request lives only as long as its screen. Keep the last successful
// timetable visible during a refresh and abort old text searches immediately.
export function useTransit<K extends TransitAction>(
  action: K,
  options: TransitRequests[K][0] | null,
  interval = 0,
  debounce = 0,
) {
  const lang = language()
  const key = options ? lang + JSON.stringify(options) : ''
  const [state, set] = useState<{ key: string; value?: ResponseOf<K>; error?: string }>({ key: '' })
  const [n, retry] = useState(0)
  useEffect(() => {
    if (!options) return
    let timer: number | undefined
    let running = false
    let received: ResponseOf<K> | undefined
    const stop = new AbortController()
    async function load() {
      window.clearTimeout(timer)
      if (document.hidden || stop.signal.aborted || running) return
      running = true
      try {
        const value = await transit(
          action,
          options!,
          AbortSignal.any([stop.signal, AbortSignal.timeout(17000)]),
          received,
        )
        if (!stop.signal.aborted) {
          received = value
          set({ key, value })
        }
      } catch {
        if (!stop.signal.aborted)
          set((old) => ({
            key,
            error: tr('Le service est momentanément indisponible.'),
            value: old.key === key ? old.value : undefined,
          }))
      } finally {
        running = false
        if (interval && !stop.signal.aborted && !document.hidden)
          timer = window.setTimeout(load, interval)
      }
    }
    timer = window.setTimeout(load, debounce)
    const wake = () => {
      if (interval || !received) void load()
    }
    window.addEventListener('online', wake, { signal: stop.signal })
    document.addEventListener('visibilitychange', wake, { signal: stop.signal })
    return () => {
      stop.abort()
      window.clearTimeout(timer)
    }
  }, [action, key, interval, n, debounce])
  const current = key && state.key === key ? state : undefined
  return {
    value: current?.value,
    error: current?.error,
    loading: !!key && !current,
    retry: () => retry((v) => v + 1),
  }
}
export function Loading({ state }: { state: { error?: string; loading: boolean; retry: () => void } }) {
  if (state.error)
    return (
      <div className="be-notice" role="status">
        {state.error}
        <button className="soft-btn" onClick={state.retry}>
          {tr('Réessayer')}
        </button>
      </div>
    )
  if (state.loading)
    return (
      <div className="be-wait" role="status">
        <Clock3 size={16} />
        {tr('Chargement…')}
      </div>
    )
  return null
}
