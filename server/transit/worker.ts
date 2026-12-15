import { existsSync } from 'node:fs'
import { operators, type Operator, type TransitQuery } from '../../shared/transit'
import { nowSeconds } from '../../shared/time'
import { Belgium, Schedule } from './network'
import { RealtimeFeed, type Channel } from './realtime'
import { publicStops, area, lineView, searchNetwork, timetable, viewTrip, tripProgress } from './explore'
import { connections } from './router'
import { localFootGraph, type FootGraph } from '../foot'
import { feedPath } from './schema'
import { nativeArea, nativeDisplay } from './mobile'
import { clearGeometry } from './geometry'

export type Task =
  | { kind: 'replace'; agency: Operator }
  | { kind: 'tec'; channel: Channel; bytes: Uint8Array }
  | { kind: 'query'; id: number; query: TransitQuery; agencies: Operator[]; until: number }

declare const self: Worker
function read(id: Operator) {
  if (!existsSync(feedPath(id))) return
  try {
    const fresh = new Schedule(id)
    new RealtimeFeed(fresh)
    return fresh
  } catch {
    console.warn('Timetable unavailable', id)
  }
}
let net = new Belgium(operators.flatMap((id) => read(id) ?? []))
function open(id: Operator) {
  const fresh = read(id)
  if (!fresh) return
  const previous = net.agencies.find((a) => a.id === id)
  const available = [...net.agencies.filter((a) => a !== previous), fresh]
  net = new Belgium(available.sort((a, b) => operators.indexOf(a.id) - operators.indexOf(b.id)))
  clearGeometry()
  previous?.close()
}
function answer(q: TransitQuery, graph?: FootGraph) {
  const now = nowSeconds()
  switch (q.action) {
    case 'sources':
      return net.agencies.map((a) => a.book.source)
    case 'stops':
      return publicStops(net, q, q.language)
    case 'search':
      return searchNetwork(net, q, q.language)
    case 'board': {
      const n = net.stop(q.stop)
      if (n) return timetable(net, n, q, q.language)
      break
    }
    case 'line': {
      const line = net.lines.get(q.line)
      if (line) return lineView(line, q.at, q.language)
      break
    }
    case 'progress':
    case 'trip': {
      const run = net.agencies.find((a) => a.id === q.operator)?.find(q.ref, q.day)
      if (run) {
        const trip = viewTrip(run, q.language)
        const result = q.action === 'progress' ? tripProgress(trip) : trip
        return q.native ? { ...result, display: nativeDisplay(trip, now, q.action === 'trip') } : result
      }
      break
    }
    case 'area': {
      const local = area(net, q, q.language, q.at ?? now)
      return q.native ? nativeArea(local) : local
    }
    case 'plan':
      return connections(net, q, q.language, now, graph)
  }
}
self.onmessage = async ({ data }: MessageEvent<Task>) => {
  if (data.kind === 'replace') {
    open(data.agency)
    return
  }
  if (data.kind === 'tec') {
    try {
      net.agencies
        .find((a) => a.id === 'tec')
        ?.rt?.gtfs(data.channel, JSON.parse(new TextDecoder().decode(data.bytes)))
    } catch {
      /* The schedule remains available. */
    }
    return
  }
  const { id, query, agencies, until } = data
  try {
    if (Date.now() > until) throw Error('Expired')
    const refresh = net.agencies
      .filter((a) => agencies.includes(a.id))
      // Some cancellations appear only in the alerts feed. Route searches
      // must use the same notices as the board, even on a cold worker.
      .map((a) => a.rt!.refresh(query.action === 'trip' || query.action === 'progress'))
    if (refresh.length)
      await Promise.race([Promise.all(refresh), Bun.sleep(query.action === 'area' ? 450 : 2350)])
    if (Date.now() > until) throw Error('Expired')
    const graph =
      query.action === 'plan' &&
      (query.line?.startsWith('tec:') ||
        (query.mode === 'metro' && (!query.operator || query.operator === 'tec')))
        ? await localFootGraph()
        : undefined
    if (Date.now() > until) throw Error('Expired')
    const value = answer(query, graph)
    self.postMessage({ id, value })
  } catch {
    self.postMessage({ id, error: true })
  }
}
