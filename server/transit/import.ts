import type { Database } from 'bun:sqlite'
import { parse } from 'csv-parse/sync'
import { mkdir, rename, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { privateDatabase } from '../storage'
import { keepStibFavourites } from './stib'
import { distance, normalize } from '../../shared/geo'
import { isoDay, plusDay } from '../../shared/time'
import { operatorColor, operators, type Operator, type Mode } from '../../shared/transit'
import { isLanguage } from '../../shared/i18n'
import type { Coord } from '../../shared/types'
import { feedPath, stride, type Catalogue, type Names, type PatternData } from './schema'

type Row = Record<string, string>
type Archive = string | ((member: string) => AsyncIterable<Uint8Array> | undefined)
const week = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const routeTypes: Record<string, Mode> = { '0': 'tram', '1': 'metro', '2': 'train', '3': 'bus' }
export function stopLabel(name: string) {
  return name
    .trim()
    .replace(/\s*\(M\)$/i, '')
    .replace(/\s*(?:-\s*Quai|perron)\s+[\w.-]+$/i, '')
    .trim()
}
// Open one member at a time. stop_times alone can exceed 1.5 GB. Fast-split
// unquoted numeric rows and use the CSV parser for escaped fields in names.
async function scan(zip: Archive, name: string, row: (r: Row) => void, optional = false) {
  const proc =
    typeof zip === 'string'
      ? Bun.spawn(['unzip', '-p', zip, name + '.txt'], { stdout: 'pipe', stderr: 'ignore' })
      : undefined
  const stream = typeof zip === 'function' ? zip(name) : proc!.stdout
  if (!stream) {
    if (optional) return
    throw Error('Missing GTFS ' + name)
  }
  let columns: string[] | undefined
  const current: Row = {}
  let pending = '',
    quoted = ''
  const dec = new TextDecoder()
  let bytes = 0
  function read(line: string) {
    if (quoted) {
      line = quoted + '\n' + line
      quoted = ''
    }
    if (!line) return
    let values: string[]
    if (line.includes('"')) {
      if (line.includes(',"') && !line.replaceAll('""', '').includes('"'))
        values = line.replaceAll('""', '').split(',')
      else {
        if ((line.match(/"/g)?.length ?? 0) % 2) {
          quoted = line
          return
        }
        values = parse(line, { trim: true })[0]
      }
    } else values = line.split(',')
    if (!columns) {
      columns = values.map((x) => x.replace(/^\uFEFF/, '').trim())
      return
    }
    if (values.length !== columns.length) throw Error('Invalid columns in ' + name)
    for (let i = 0; i < columns.length; i++) current[columns[i]] = values[i]
    row(current)
  }
  try {
    for await (const chunk of stream) {
      bytes += chunk.byteLength
      if (bytes > 3_000_000_000 || quoted.length + pending.length > 1_000_000)
        throw Error('Oversize GTFS table')
      const text = pending + dec.decode(chunk, { stream: true })
      const lines = text.split(/\r?\n/)
      pending = lines.pop()!
      for (const line of lines) read(line)
    }
    read(pending + dec.decode())
  } catch (e) {
    proc?.kill()
    throw e
  }
  const status = proc ? await proc.exited : 0
  if (optional && status === 11 && !bytes) return
  if (status || !columns || quoted) throw Error('Invalid GTFS ' + name)
}
function seconds(s: string) {
  if (s?.length === 8)
    return Number(s.slice(0, 2)) * 3600 + Number(s.slice(3, 5)) * 60 + Number(s.slice(6))
  if (!s) return NaN
  const [h, m, b] = s.split(':')
  return +h * 3600 + +m * 60 + +b
}
async function calendar(zip: Archive, services: Map<string, number>) {
  const daySets = new Map<string, Set<number>>()
  function set(d: string) {
    let records = daySets.get(d)
    if (!records) daySets.set(d, (records = new Set()))
    return records
  }
  await scan(
    zip,
    'calendar',
    (r) => {
      const id = services.get(r.service_id)
      if (id == null || !week.some((k) => r[k] === '1')) return
      const last = isoDay(r.end_date)
      let d = isoDay(r.start_date)
      for (let i = 0; d <= last && i < 550; i++, d = plusDay(d))
        if (r[week[new Date(d).getUTCDay()]] === '1') set(d).add(id)
    },
    true,
  )
  await scan(
    zip,
    'calendar_dates',
    (r) => {
      const id = services.get(r.service_id)
      if (id == null) return
      const active = set(isoDay(r.date))
      if (r.exception_type === '1') active.add(id)
      if (r.exception_type === '2') active.delete(id)
    },
    true,
  )
  return Object.fromEntries(
    [...daySets]
      .filter(([, s]) => s.size)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([d, s]) => [d, [...s]]),
  )
}

async function readStops(zip: Archive, data: Catalogue) {
  const operator = data.source.operator
  const byName = new Map<string, Names>()
  const byID = new Map<string, Names>()
  const other = (data.translations = {
    routes: Object.create(null) as Record<string, Names>,
    heads: Object.create(null) as Record<string, Names>,
  })
  await scan(
    zip,
    'translations',
    (r) => {
      if (!isLanguage(r.language) || !r.translation) return
      if (r.table_name !== 'stops' || r.field_name !== 'stop_name') {
        const table =
          r.field_name === 'trip_headsign'
            ? other.heads
            : r.field_name === 'route_long_name'
              ? other.routes
              : undefined
        if (table && r.field_value) (table[r.field_value] ??= {})[r.language] = r.translation
        return
      }
      const id = r.record_id || r.field_value
      if (!id) return
      const map = r.record_id ? byID : byName
      const names = map.get(id) ?? {}
      names[r.language] = stopLabel(r.translation)
      map.set(id, names)
    },
    true,
  )
  const ids = new Map<string, number>()
  const groups = new Map<string, number[]>()
  const byParent = new Map<string, number>()
  const counts: number[] = []
  await scan(zip, 'stops', (r) => {
    if ((r.location_type && r.location_type !== '0') || !r.stop_id || !r.stop_name) return
    const coord: Coord = [+r.stop_lon, +r.stop_lat]
    if (!coord.every(Number.isFinite) || !coord[0] || !coord[1]) return
    const names = byID.get(r.stop_id) ?? byName.get(r.stop_name) ?? {}
    const name = names.fr || stopLabel(r.stop_name)
    const key = normalize(name)
    const group = groups.get(key) ?? []
    const parent = r.parent_station
    let idx = parent ? byParent.get(parent) : undefined
    if (!parent)
      idx = group.find((j) => distance(data.stops[j].coord, coord) < (operator === 'sncb' ? 120 : 310))
    if (idx === undefined) {
      idx = data.stops.length
      data.stops.push({
        id: operator + ':' + (parent || r.stop_id),
        name,
        names,
        coord: [...coord],
        modes: [],
        lineIds: [],
        operator,
      })
      group.push(idx)
      groups.set(key, group)
      counts.push(1)
    } else {
      const s = data.stops[idx]
      const n = ++counts[idx]
      for (let j = 0; j < 2; j++) s.coord[j] += (coord[j] - s.coord[j]) / n
    }
    if (parent) byParent.set(parent, idx)
    ids.set(r.stop_id, data.platforms.length)
    data.platforms.push({
      id: r.stop_id,
      station: idx,
      coord,
      label: r.platform_code?.replace(/\s*\(M\)$/, '') || undefined,
    })
  })
  await scan(
    zip,
    'transfers',
    (r) => {
      if (r.from_trip_id || r.to_trip_id || !['2', '3'].includes(r.transfer_type)) return
      const lookup = (id: string) => data.platforms[ids.get(id) ?? -1]?.station ?? byParent.get(id)
      const a = lookup(r.from_stop_id),
        b = lookup(r.to_stop_id)
      if (a == null || b == null) return
      const min = r.transfer_type === '3' ? -1 : Number(r.min_transfer_time)
      if (!Number.isFinite(min)) return
      if (a === b) data.stops[a].transfer = min
      else data.transfers.push([a, b, min])
    },
    true,
  )
  return ids
}

async function lines(zip: Archive, data: Catalogue) {
  const operator = data.source.operator
  const groups = new Map<string, number>(),
    ids = new Map<string, number>()
  await scan(zip, 'routes', (r) => {
    const mode = routeTypes[r.route_type]
    if (!mode || !r.route_id) return
    // De Lijn publishes a separate route_id per direction. The public route
    // number in the URL disambiguates identical numbers in different towns.
    const key =
      (operator === 'delijn' ? r.route_url?.match(/\/lijnen\/(\d+)\//)?.[1] : undefined) ?? r.route_id
    const name = r.route_short_name || r.route_long_name || r.route_id
    const group = key + '|' + mode + '|' + name
    let index = groups.get(group)
    if (index == null) {
      index = data.lines.length
      const color =
        /^[\da-f]{6}$/i.test(r.route_color) && r.route_color !== 'FFFFFF'
          ? '#' + r.route_color
          : operatorColor[operator]
      data.lines.push({
        id: operator + ':' + key,
        operator,
        name,
        title: r.route_long_name || r.route_desc || name,
        color,
        mode,
        routes: [],
      })
      groups.set(group, index)
    }
    data.lines[index].routes.push(r.route_id)
    ids.set(r.route_id, index)
  })
  return ids
}

// A linked list per trip avoids assuming stop_times is contiguous. SNCB
// interleaves different service calendars, including trips with the same times.
class StopTimes {
  private blocks: Uint32Array[] = []
  private size = 0
  private head: Uint32Array
  constructor(n: number) {
    this.head = new Uint32Array(n)
  }
  add(trip: number, platform: number, seq: number, arr: number, dep: number, flags: number) {
    const k = this.size++
    const block = k >>> 17
    const p = (k & 131071) * 4
    const a = (this.blocks[block] ??= new Uint32Array(131072 * 4))
    a[p] = this.head[trip]
    a[p + 1] = platform * 4 + flags
    a[p + 2] = arr
    a[p + 3] = dep + seq * 262144
    this.head[trip] = k + 1
  }
  get(i: number) {
    const out: { stop: number; seq: number; arr: number; dep: number; flags: number }[] = []
    for (let k = this.head[i] - 1; k >= 0;) {
      const b = this.blocks[k >>> 17]
      const p = (k & 131071) * 4
      out.push({
        stop: b[p + 1] >>> 2,
        flags: b[p + 1] & 3,
        seq: b[p + 3] >>> 18,
        arr: b[p + 2],
        dep: b[p + 3] & 262143,
      })
      k = b[p] - 1
    }
    return out.sort((a, b) => a.seq - b.seq)
  }
}

async function timetable(zip: Archive, data: Catalogue, db: Database) {
  const routeIds = await lines(zip, data)
  const platformIds = await readStops(zip, data)
  const services = new Map<string, number>(),
    ids = new Map<string, number>()
  const trips: {
    line: number
    head: string
    shape: string
    service: number
    ref: string
    number: string
  }[] = []
  await scan(zip, 'trips', (r) => {
    const line = routeIds.get(r.route_id)
    if (line == null) return
    let service = services.get(r.service_id)
    if (service == null) services.set(r.service_id, (service = services.size))
    ids.set(r.trip_id, trips.length)
    trips.push({
      line,
      service,
      head: r.trip_headsign || '',
      shape: r.shape_id || '',
      ref: r.trip_id,
      number: r.trip_short_name || '',
    })
  })
  data.calendar = await calendar(zip, services)
  const days = Object.keys(data.calendar)
  data.source.first = days[0]
  data.source.last = days.at(-1)!
  const times = new StopTimes(trips.length)
  await scan(zip, 'stop_times', (r) => {
    const trip = ids.get(r.trip_id),
      platform = platformIds.get(r.stop_id)
    const arr = seconds(r.arrival_time || r.departure_time),
      dep = seconds(r.departure_time || r.arrival_time)
    const seq = Number(r.stop_sequence)
    if (
      trip == null ||
      platform == null ||
      !(dep >= arr && arr >= 0 && dep < 262144 && seq >= 0 && seq < 16384)
    )
      return
    // Reservation-only and driver-coordinated calls cannot be offered as a regular boarding.
    times.add(
      trip,
      platform,
      seq,
      arr,
      dep,
      (+r.pickup_type > 0 ? 1 : 0) | (+r.drop_off_type > 0 ? 2 : 0),
    )
  })
  ids.clear()
  const byPattern = new Map<string, number>()
  const groups: number[][] = []
  const starts = new Uint32Array(trips.length)
  for (let i = 0; i < trips.length; i++) {
    const t = trips[i],
      calls = times.get(i)
    if (calls.length < 2 || calls.some((v, j) => j > 0 && v.arr < calls[j - 1].dep)) continue
    const p: PatternData = {
      line: t.line,
      head: t.head,
      shape: t.shape,
      stops: calls.map((c) => c.stop),
      flags: calls.map((c) => c.flags),
      sequences: calls.map((c) => c.seq),
    }
    const key = JSON.stringify(p)
    let pattern = byPattern.get(key)
    if (pattern === undefined) {
      byPattern.set(key, (pattern = data.patterns.length))
      data.patterns.push(p)
      groups.push([])
      const mode = data.lines[t.line].mode
      for (const c of calls) {
        const s = data.stops[data.platforms[c.stop].station]
        if (!s.lineIds.includes(t.line)) s.lineIds.push(t.line)
        if (!s.modes.includes(mode)) s.modes.push(mode)
      }
    }
    groups[pattern].push(i)
    starts[i] = calls[0].dep
  }
  byPattern.clear()
  const refs = db.prepare('INSERT INTO trips(p,idx,ref,number) VALUES (?,?,?,?)')
  const pack = db.prepare('INSERT INTO times(id,bytes) VALUES(?,?)')
  db.transaction(() => {
    for (const [p, group] of groups.entries()) {
      group.sort((a, b) => starts[a] - starts[b])
      const width = stride(data.patterns[p])
      const payload = new Uint32Array(width * group.length)
      for (let j = 0; j < group.length; j++) {
        const i = group[j],
          t = trips[i]
        let k = j * width
        refs.run(p, k, t.ref, t.number)
        payload[k++] = t.service
        for (const c of times.get(i)) {
          payload[k++] = c.arr
          payload[k++] = c.dep
        }
      }
      pack.run(p, new Uint8Array(payload.buffer))
      data.source.trips += group.length
    }
  })()
  db.exec('CREATE UNIQUE INDEX trip_id ON trips(ref)')
  const priority: Mode[] = ['train', 'metro', 'tram', 'bus']
  for (const stop of data.stops) stop.modes.sort((a, b) => priority.indexOf(a) - priority.indexOf(b))
  const active = new Set(data.patterns.map((p) => p.line))
  for (const id of active) {
    const mode = data.lines[id].mode
    data.source.byMode[mode] = (data.source.byMode[mode] || 0) + 1
  }
  data.source.stops = data.stops.filter((s) => s.lineIds.length).length
  data.source.lines = active.size
  if (
    !data.source.first ||
    !data.source.stops ||
    !data.source.trips ||
    data.source.trips < trips.length * 0.85
  )
    throw Error('Incomplete GTFS timetable')
}

async function shapes(zip: Archive, db: Database) {
  const insert = db.prepare('INSERT INTO shapes(id,points) VALUES (?,?)')
  // A shape can span nonadjacent blocks (De Lijn), with the point order
  // reversed inside a block (TEC). Sort only one shape at a time.
  const heads = new Map<string, number>(),
    blocks: Int32Array[] = []
  let count = 0
  await scan(
    zip,
    'shapes',
    (r) => {
      const x = +r.shape_pt_lon,
        y = +r.shape_pt_lat,
        id = r.shape_id
      if (!x || !y || !id) return
      const k = count++,
        p = (k & 131071) * 4
      const a = (blocks[k >>> 17] ??= new Int32Array(131072 * 4))
      a[p] = heads.get(id) ?? -1
      a[p + 1] = +r.shape_pt_sequence
      a[p + 2] = Math.round(x * 1e6)
      a[p + 3] = Math.round(y * 1e6)
      heads.set(id, k)
    },
    true,
  )
  db.exec('BEGIN')
  for (const [id, index] of heads) {
    const rows: [number, number, number][] = []
    for (let k = index; k >= 0;) {
      const b = blocks[k >>> 17],
        p = (k & 131071) * 4
      rows.push([b[p + 1], b[p + 2], b[p + 3]])
      k = b[p]
    }
    if (rows.length < 2) continue
    rows.sort((a, b) => a[0] - b[0])
    const coords = new Int32Array(rows.length * 2)
    for (let i = 0; i < rows.length; i++) {
      coords[2 * i] = rows[i][1]
      coords[2 * i + 1] = rows[i][2]
    }
    insert.run(id, new Uint8Array(coords.buffer))
  }
  db.exec('COMMIT')
}

// Write to a private, replaceable database. Readers keep the last valid
// inode throughout a download, parse failure, power loss or feed rollover.
export async function buildFeed(
  operator: Operator,
  zip: Archive,
  published: number,
  dest = feedPath(operator),
) {
  await mkdir(dirname(dest), { recursive: true })
  const temp = dest + '.' + process.pid + '.tmp'
  await unlink(temp).catch(() => {})
  const db = privateDatabase(temp)
  const data: Catalogue = {
    source: { operator, published, stops: 0, lines: 0, trips: 0, byMode: {}, first: '', last: '' },
    platforms: [],
    stops: [],
    lines: [],
    transfers: [],
    patterns: [],
    calendar: {},
  }
  try {
    try {
      db.exec(
        'PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-8192; CREATE TABLE metadata(data TEXT); CREATE TABLE trips(p INTEGER,idx INTEGER,ref TEXT,number TEXT, PRIMARY KEY(p,idx)) WITHOUT ROWID; CREATE TABLE times(id INTEGER PRIMARY KEY,bytes BLOB); CREATE TABLE shapes(id TEXT PRIMARY KEY,points BLOB) WITHOUT ROWID',
      )
      await timetable(zip, data, db)
      if (operator === 'stib') await keepStibFavourites(dest, data)
      db.run('INSERT INTO metadata VALUES(?)', [JSON.stringify(data)])
      await shapes(zip, db)
    } finally {
      db.close()
    }
    await rename(temp, dest)
    return data.source
  } finally {
    await unlink(temp).catch(() => {})
  }
}
if (import.meta.main) {
  const operator = process.argv[2] as Operator
  if (!operators.includes(operator)) throw Error('Unknown network')
  const summary = await buildFeed(
    operator,
    process.argv[3],
    Number(process.argv[4]) || Math.floor(Date.now() / 1000),
  )
  console.info(
    'GTFS',
    summary.operator,
    summary.stops,
    'stops',
    summary.lines,
    'lines',
    summary.trips,
    'trips',
    summary.last,
  )
}
