import { alignNationalMetro } from '../metroPlatforms'
import { groupBays, lookupNames } from './stations'
import { colors } from '../../shared/metro'
import { Database } from 'bun:sqlite'
import { distance, normalize } from '../../shared/geo'
import { startOfService, today, plusDay } from '../../shared/time'
import type { Language } from '../../shared/i18n'
import type { Coord } from '../../shared/types'
import {
  pinName,
  type LineInfo,
  type Operator,
  type RunInfo,
  type TransitFilter,
  type TransitStop,
} from '../../shared/transit'
import {
  feedPath,
  stride,
  type Catalogue,
  type LineData,
  type PatternData,
  type StationData,
} from './schema'
import type { RealtimeFeed } from './realtime'

export type Pattern = PatternData & {
  agency: Schedule
  id: number
  width: number
  data: Uint32Array
  pair?: Map<number, { other: number; number: string }>
  nodes: Node[]
  route: Route
}
export type Node = {
  agency: Schedule
  id: number
  stop: StationData
  names: string[]
  services: { pattern: Pattern; index: number }[]
  neighbours?: { node: Node; metres: number; min: number }[]
}
export type Route = { agency: Schedule; id: number; line: LineData; patterns: Pattern[]; search: string }
export type Day = { date: string; start: number; services: Uint8Array }
export type Run = { pattern: Pattern; day: Day; row: number }
export const arr = (r: Run, i: number) => r.day.start + r.pattern.data[r.row + 1 + 2 * i]
export const dep = (r: Run, i: number) => r.day.start + r.pattern.data[r.row + 2 + 2 * i]
// SNCB publishes some cross-border runs twice under two train numbers.
// Only pair related trip IDs with identical service calendars, platforms,
// stop rules and every arrival/departure. Keep both IDs for live updates.
function railPairs(p: Pattern, data: Uint32Array) {
  const starts = new Map<number, number>()
  for (let row = 0; row < data.length; row += p.width) {
    const key = data[row] * 172800 + data[row + 2]
    const prev = starts.get(key)
    starts.set(key, row)
    if (prev === undefined || p.pair?.has(prev)) continue
    let same = true
    for (let i = 0; i < p.width; i++)
      if (data[row + i] !== data[prev + i]) {
        same = false
        break
      }
    if (!same) continue
    const a = p.agency.trip.get(p.id, prev)!,
      b = p.agency.trip.get(p.id, row)!
    if (!b.ref.startsWith(a.ref + ':') && !a.ref.startsWith(b.ref + ':')) continue
    p.pair ??= new Map()
    p.pair.set(prev, { other: row, number: b.number })
    p.pair.set(row, { other: prev, number: a.number })
  }
}
export function scheduled(p: Pattern, day: Day, row: number) {
  return !!day.services[p.data[row]] && (p.pair?.get(row)?.other ?? row) >= row
}
export function station(node: Node, lang: Language): TransitStop {
  const { name, names, id, operator, coord, modes } = node.stop
  const stop: TransitStop = { name: names[lang] || name, id, operator, coord, modes }
  // Journeys and selected services draw their own stops, independent of
  // the area layer. Use the same short pin without losing the full name.
  const short = pinName(stop)
  if (short !== stop.name) stop.short = short
  return stop
}
export function platformStop(p: Pattern, i: number, lang: Language, platform = p.stops[i]): TransitStop {
  return { ...station(p.nodes[i], lang), coord: p.agency.book.platforms[platform].coord }
}
export function routeColor({ name, mode, color, operator }: LineData) {
  return operator === 'tec' && mode === 'metro' ? (colors[name] ?? color) : color
}
export function lineInfo(route: Route, lang: Language): LineInfo {
  const { id, operator, name, title, mode } = route.line
  const t = route.agency.book.translations?.routes[title]?.[lang] ?? title
  const label =
    operator === 'sncb'
      ? t
          .split(/\s+--\s+/)
          .map(
            (part) =>
              route.agency.nodes[route.agency.railNames.get(normalize(part)) ?? -1]?.stop.names[lang] ??
              part,
          )
          .join(' – ')
      : t
  return { id, operator, name, title: label, mode, color: routeColor(route.line) }
}
export function matches(route: Route, filter: TransitFilter & { line?: string }) {
  const l = route.line
  return (
    (!filter.operator || filter.operator === l.operator) &&
    (!filter.mode || filter.mode === l.mode) &&
    (!filter.line || filter.line === l.id)
  )
}
export function serves(n: Node, f: TransitFilter & { line?: string }) {
  return (
    (!f.operator || n.stop.operator === f.operator) &&
    (!f.mode || n.stop.modes.includes(f.mode)) &&
    (!f.line || n.stop.lineIds.some((id) => n.agency.routes[id].line.id === f.line))
  )
}
export function head(p: Pattern, lang: Language) {
  const last = p.nodes.at(-1)!.stop
  const translated = p.agency.book.translations?.heads[p.head]?.[lang]
  if (translated) return translated
  return !p.head || normalize(p.head) === normalize(last.name) ? last.names[lang] || last.name : p.head
}
export function info(run: Run, lang: Language): RunInfo {
  const p = run.pattern
  const record = p.agency.trip.get(p.id, run.row)!
  const number = p.agency.id === 'sncb' && record.number ? record.number : undefined
  return {
    ref: record.ref,
    number,
    otherNumber: p.pair?.get(run.row)?.number || undefined,
    day: run.day.date,
    line: lineInfo(p.route, lang),
    destination: head(p, lang),
  }
}
export class Schedule {
  readonly bayAliases: Map<string, number>
  readonly db: Database
  readonly book: Catalogue
  readonly platforms = new Map<string, number>()
  readonly railNames = new Map<string, number>()
  readonly byRoute = new Map<string, Route>()
  readonly routes: Route[]
  readonly nodes: Node[]
  readonly patterns: Pattern[]
  readonly days = new Map<string, Day>()
  readonly lookup
  readonly trip
  readonly shape
  readonly transfers = new Map<number, Map<number, number>>()
  rt?: RealtimeFeed
  constructor(
    readonly id: Operator,
    path = feedPath(id),
  ) {
    const db = (this.db = new Database(path, { readonly: true }))
    db.exec('PRAGMA cache_size=-6000; PRAGMA query_only=ON')
    this.lookup = db.query<{ p: number; idx: number }, [string]>('SELECT p,idx FROM trips WHERE ref=?')
    this.trip = db.query<{ ref: string; number: string }, [number, number]>(
      'SELECT ref,number FROM trips WHERE p=? AND idx=?',
    )
    this.shape = db.query<{ points: Uint8Array }, [string]>('SELECT points FROM shapes WHERE id=?')
    const t = (this.book = JSON.parse(
      db.query<{ data: string }, []>('SELECT data FROM metadata').get()!.data,
    ) as Catalogue)
    if (t.source.operator !== id) throw Error('Feed mismatch')
    this.bayAliases = groupBays(t)
    alignNationalMetro(t)
    this.nodes = t.stops.map((stop, id) => ({
      agency: this,
      id,
      stop,
      services: [],
      names: lookupNames(stop),
    }))
    if (id === 'sncb')
      for (const [i, s] of t.stops.entries())
        for (const name of [s.name, ...Object.values(s.names)]) this.railNames.set(normalize(name), i)
    this.routes = t.lines.map((line, id) => ({
      agency: this,
      id,
      line,
      patterns: [],
      search: normalize(line.name + ' ' + line.title),
    }))
    for (const route of this.routes) for (const ref of route.line.routes) this.byRoute.set(ref, route)
    for (const [i, p] of t.platforms.entries()) this.platforms.set(p.id, i)
    const times = db.query<{ bytes: Uint8Array }, [number]>('SELECT bytes FROM times WHERE id=?')
    // Keep the large bus timetables on disk until a nearby stop or a plan
    // needs the corresponding rows. A bounded FIFO avoids retaining every
    // zone visited over the life of a worker.
    const rows: (Uint32Array | undefined)[] = []
    const cached = new Set<number>()
    let size = 0
    const readRows = (i: number) => {
      const bytes = times.get(i)!.bytes
      const values = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
      while (size + bytes.byteLength > 28 * 1024 * 1024 && cached.size) {
        const first = cached.values().next().value!
        size -= rows[first]!.byteLength
        rows[first] = undefined
        cached.delete(first)
      }
      if (id === 'sncb' && !this.patterns[i].pair) railPairs(this.patterns[i], values)
      cached.add(i)
      size += bytes.byteLength
      return (rows[i] = values)
    }
    this.patterns = t.patterns.map((pattern, id) => {
      const nodes = pattern.stops.map((j) => this.nodes[t.platforms[j].station])
      const route = this.routes[pattern.line]
      const p = {
        ...pattern,
        id,
        agency: this,
        route,
        width: stride(pattern),
        get data() {
          return rows[id] ?? readRows(id)
        },
        nodes,
      }
      route.patterns.push(p)
      for (let i = 0; i < nodes.length; i++) nodes[i].services.push({ pattern: p, index: i })
      return p
    })
    for (const [a, b, min] of t.transfers) {
      const t = this.transfers.get(a) ?? new Map()
      t.set(b, min)
      this.transfers.set(a, t)
    }
  }
  day(date: string) {
    let day = this.days.get(date)
    if (!day) {
      const active = this.book.calendar[date]
      if (!active?.length) return
      const services = new Uint8Array(active.reduce((m, n) => Math.max(m, n), 0) + 1)
      for (const id of active) services[id] = 1
      day = { date, start: startOfService(date), services }
      if (this.days.size >= 8) this.days.delete(this.days.keys().next().value!)
      this.days.set(date, day)
    }
    return day
  }
  window(at: number, until: number) {
    const out: Day[] = []
    const last = today(until)
    for (let d = plusDay(today(at), -1); d <= last; d = plusDay(d)) {
      const day = this.day(d)
      if (day && day.start + 36 * 3600 >= at) out.push(day)
    }
    return out
  }
  find(ref: string, day: string): Run | undefined {
    const t = this.lookup.get(ref),
      date = this.day(day)
    if (!t || !date) return
    const pattern = this.patterns[t.p]
    if (date.services[pattern.data[t.idx]]) return { pattern, day: date, row: t.idx }
  }
  close() {
    this.db.close()
  }
}

const grid = (x: number, y: number) => x * 10000 + y
const gridX = (v: number) => Math.floor(v * 120)
const gridY = (v: number) => Math.floor(v * 180)
export class Belgium {
  readonly stops = new Map<string, Node>()
  readonly lines = new Map<string, Route>()
  private cells = new Map<number, Node[]>()
  constructor(readonly agencies: Schedule[]) {
    for (const a of agencies) {
      for (const route of a.routes) if (route.patterns.length) this.lines.set(route.line.id, route)
      for (const n of a.nodes) {
        n.neighbours = undefined
        if (!n.services.length) continue
        this.stops.set(n.stop.id, n)
        const [x, y] = n.stop.coord
        const key = grid(gridX(x), gridY(y))
        const nodes = this.cells.get(key) ?? []
        nodes.push(n)
        this.cells.set(key, nodes)
      }
    }
  }
  stop(id: string) {
    const node = this.stops.get(id)
    if (node) return node
    for (const a of this.agencies) {
      const idx = a.bayAliases.get(id)
      if (idx != null && a.nodes[idx]?.services.length) return a.nodes[idx]
    }
  }
  nearby(coord: Coord, radius: number, filter: TransitFilter & { line?: string } = {}) {
    const [lon, lat] = coord
    const dx = radius / 67000,
      dy = radius / 110000
    const result: { node: Node; metres: number }[] = []
    for (let x = gridX(lon - dx); x <= gridX(lon + dx); x++) {
      for (let y = gridY(lat - dy); y <= gridY(lat + dy); y++) {
        const list = this.cells.get(grid(x, y))
        if (list)
          for (const node of list) {
            if (!serves(node, filter)) continue
            const metres = distance(coord, node.stop.coord)
            if (metres <= radius) result.push({ node, metres })
          }
      }
    }
    return result.sort((a, b) => a.metres - b.metres)
  }
  links(n: Node) {
    if (n.neighbours) return n.neighbours
    const agency = n.agency,
      transfers = agency.transfers.get(n.id)
    const neighbours = this.nearby(n.stop.coord, 550).filter(({ node }) => node !== n)
    if (transfers)
      for (const [id] of transfers) {
        if (!neighbours.some((x) => x.node === agency.nodes[id])) {
          const node = agency.nodes[id]
          neighbours.push({ node, metres: distance(n.stop.coord, node.stop.coord) })
        }
      }
    return (n.neighbours = neighbours.map(({ node, metres }) => ({
      node,
      metres,
      min: node.agency === agency ? (transfers?.get(node.id) ?? 0) : 0,
    })))
  }
}
