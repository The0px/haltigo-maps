import { parse } from 'csv-parse/sync'
import { mkdir, rename, unlink } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { distance, normalize } from '../shared/geo'
import { hhmm, isoDay, plusDay } from '../shared/time'
import type { Coord, Network, Pattern, Trip } from '../shared/types'
import { tecFetch } from './bmc'

const cache = join(import.meta.dir, '..', '.cache')
export const cachedNetwork = join(cache, 'network.json.gz')
export const bundledNetwork = join(import.meta.dir, '..', 'data', 'metro.json.gz')
type Row = Record<string, string>
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

async function readTable(
  archive: string,
  table: string,
  key?: string,
  keep?: Set<string>,
): Promise<Row[]> {
  const proc = Bun.spawn(['unzip', '-p', archive, table + '.txt'], { stdout: 'pipe', stderr: 'ignore' })
  const decoder = new TextDecoder()
  let pending = '',
    header = '',
    column = -1,
    totalColumns = 0
  const rows: string[] = []
  function line(value: string) {
    if (!value) return
    if (!header) {
      header = value.replace(/^\uFEFF/, '')
      const fields = header.replaceAll('"', '').split(',')
      column = key ? fields.indexOf(key) : -1
      totalColumns = fields.length
      if (key && column < 0) throw new Error('Colonne introuvable dans ' + table)
      return
    }
    // Limit CSV decoding to metro journeys before parsing the regional stop_times file.
    if (keep) {
      let id: string
      if (column === totalColumns - 1) id = value.slice(value.lastIndexOf(',') + 1)
      else if (!value.includes('"')) {
        let pos = -1
        for (let i = 0; i < column; i++) pos = value.indexOf(',', pos + 1)
        id = value.slice(pos + 1, value.indexOf(',', pos + 1))
      } else if (!value.includes('",') && !value.includes(',"')) id = value.split(',')[column]
      else {
        const quoted = value.replace(/"((?:[^"]|"")*)"/g, (_, s: string) => s.replaceAll(',', ' '))
        id = quoted.split(',')[column]
      }
      if (!keep.has(id?.replaceAll('"', ''))) return
    }
    rows.push(value)
  }
  try {
    for await (const chunk of proc.stdout) {
      const text = pending + decoder.decode(chunk, { stream: true })
      const lines = text.split(/\r?\n/)
      pending = lines.pop()!
      for (const row of lines) line(row)
    }
    line(pending + decoder.decode())
  } catch (e) {
    proc.kill()
    throw e
  }
  if ((await proc.exited) || !header) throw new Error('Lecture GTFS impossible pour ' + table)
  return parse([header, ...rows].join('\n'), { columns: true, skip_empty_lines: true, trim: true })
}
export function serviceCalendar(regular: Row[], exceptions: Row[], services: Set<string>) {
  const byDate = new Map<string, Set<string>>()
  function day(date: string) {
    if (!byDate.has(date)) byDate.set(date, new Set<string>())
    return byDate.get(date)!
  }
  for (const r of regular) {
    if (!services.has(r.service_id)) continue
    for (let d = isoDay(r.start_date); d <= isoDay(r.end_date); d = plusDay(d)) {
      if (r[weekdays[new Date(d).getUTCDay()]] === '1') day(d).add(r.service_id)
    }
  }
  for (const r of exceptions) {
    if (!services.has(r.service_id)) continue
    const set = day(isoDay(r.date))
    if (r.exception_type === '1') set.add(r.service_id)
    if (r.exception_type === '2') set.delete(r.service_id)
  }
  return Object.fromEntries(
    [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([d, set]) => [d, [...set]]),
  )
}

function stopName(raw: string) {
  const clean = raw
    .replace(/\s*\(M\)$/i, '')
    .replace(/ - Quai [\w-]+$/i, '')
    .trim()
  const first = clean.match(/^[\p{Lu}'-]+(?= )/u)?.[0] ?? ''
  const city = first
    .toLocaleLowerCase('fr-BE')
    .replace(/(^|[-'])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
  return { city, name: clean.slice(first.length).trim() }
}

function group<T>(rows: T[], key: (r: T) => string) {
  const map = new Map<string, T[]>()
  for (const r of rows) {
    const k = key(r)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(r)
  }
  return map
}

export async function extract(archive: string, published: number): Promise<Network> {
  const table = (name: string, key?: string, keep?: Set<string>) => readTable(archive, name, key, keep)
  const routes = Object.fromEntries(
    (await table('routes'))
      .filter((r) => /^M\d+$/.test(r.route_short_name) && ['0', '1'].includes(r.route_type))
      .map((r) => [r.route_id, r.route_short_name]),
  )
  const trips = await table('trips', 'route_id', new Set(Object.keys(routes)))
  if (!trips.length) throw new Error('Aucun métro dans les données reçues')
  const calendar = serviceCalendar(
    await table('calendar'),
    await table('calendar_dates'),
    new Set(trips.map((t) => t.service_id)),
  )
  const info = (await table('feed_info'))[0]
  const data: Network = {
    published,
    version: info.feed_version,
    routes,
    calendar,
    stations: {},
    platforms: {},
    patterns: [],
    shapes: {},
    trips: [],
  }
  const timeRows = await table('stop_times', 'trip_id', new Set(trips.map((t) => t.trip_id)))
  const times = group(timeRows, (r) => r.trip_id)
  const stops = await table('stops', 'stop_id', new Set(timeRows.map((t) => t.stop_id)))
  const stationCoords = new Map<string, Coord[]>()
  const stationNames = new Map<string, string[]>()
  for (const s of stops.sort((a, b) => a.stop_id.localeCompare(b.stop_id))) {
    const xy: Coord = [+s.stop_lon, +s.stop_lat]
    const { name, city } = stopName(s.stop_name)
    // The opposite platforms at Tirou have distinct GTFS parents.
    const key = normalize(city + ' ' + name)
    const known = stationNames.get(key) ?? []
    const id =
      known.find((k) => distance(data.stations[k].coord, xy) < 120) || s.parent_station || s.stop_id
    if (!known.includes(id)) stationNames.set(key, [...known, id])
    const coord: Coord[] = stationCoords.get(id) ?? []
    coord.push(xy)
    stationCoords.set(id, coord)
    data.stations[id] ??= { id, coord: xy, lines: [], name, city }
    data.platforms[s.stop_id] = {
      station: id,
      coord: xy,
      label: s.platform_code?.replace(/\s*\(M\)/, '') || undefined,
    }
  }
  for (const [id, coords] of stationCoords) {
    const mean = (index: number) => coords.reduce((v, p) => v + p[index], 0) / coords.length
    data.stations[id].coord = [mean(0), mean(1)]
  }
  const shapes = await table('shapes', 'shape_id', new Set(trips.map((t) => t.shape_id)))
  for (const [shape, points] of group(shapes, (r) => r.shape_id)) {
    const coords: Coord[] = []
    for (const p of points.sort((a, b) => +a.shape_pt_sequence - +b.shape_pt_sequence)) {
      const last = coords.at(-1)
      if (!last || last[0] !== +p.shape_pt_lon || last[1] !== +p.shape_pt_lat)
        coords.push([+p.shape_pt_lon, +p.shape_pt_lat])
    }
    data.shapes[shape] = coords
  }
  const patternIds = new Map<string, number>()
  for (const t of trips) {
    const list = times.get(t.trip_id)?.sort((a, b) => +a.stop_sequence - +b.stop_sequence)
    if (!list || list.length < 2) throw new Error('Trajet incomplet ' + t.trip_id)
    const line = routes[t.route_id]
    const pattern: Pattern = {
      line,
      shape: t.shape_id,
      stops: list.map((s) => s.stop_id),
      sequences: list.map((s) => +s.stop_sequence),
      destination: t.trip_headsign.replace(/\s*\(M\)$/, ''),
      noBoard: list.flatMap((s, i) => (s.pickup_type === '1' || i === list.length - 1 ? [i] : [])),
      noAlight: list.flatMap((s, i) => (s.drop_off_type === '1' || !i ? [i] : [])),
    }
    const key = JSON.stringify(pattern)
    if (!patternIds.has(key)) {
      patternIds.set(key, data.patterns.length)
      data.patterns.push(pattern)
      for (const id of pattern.stops) {
        const station = data.stations[data.platforms[id].station]
        if (!station.lines.includes(line)) station.lines.push(line)
        station.lines.sort()
      }
    }
    const trip: Trip = {
      id: t.trip_id,
      service: t.service_id,
      pattern: patternIds.get(key)!,
      departures: list.map((s) => hhmm(s.departure_time || s.arrival_time)),
    }
    if (list.some((s) => s.arrival_time && s.departure_time !== s.arrival_time))
      trip.arrivals = list.map((s) => hhmm(s.arrival_time || s.departure_time))
    if (!trip.departures.every((n, i, a) => Number.isFinite(n) && (!i || n >= a[i - 1])))
      throw new Error('Horaire incohérent ' + t.trip_id)
    data.trips.push(trip)
  }
  if (!data.trips.length || !Object.keys(calendar).length) throw new Error('Calendrier TEC vide')
  return data
}

export async function refresh(archive?: string, archiveTime?: number) {
  await mkdir(cache, { recursive: true })
  const source = archive ?? join(cache, 'tec-' + process.pid + '.zip')
  const etagFile = join(cache, 'network.etag')
  let etag: string | undefined
  let published = Date.now() / 1000
  if (!archive) {
    const previous = (await Bun.file(cachedNetwork).exists())
      ? await Bun.file(etagFile)
          .text()
          .catch(() => undefined)
      : undefined
    const result = await tecFetch('static', previous)
    if (result.status === 304) {
      await Bun.write(join(cache, 'checked'), String(Date.now()))
      return
    }
    if (!result.ok || !result.body)
      throw new Error('Téléchargement TEC impossible (HTTP ' + result.status + ')')
    published = (Date.parse(result.headers.get('last-modified') ?? '') || Date.now()) / 1000
    etag = result.headers.get('etag') ?? undefined
    const zip = Bun.file(source).writer()
    let length = 0
    try {
      for await (const chunk of result.body) {
        length += chunk.byteLength
        if (length > 300 * 1024 * 1024) throw new Error('Archive TEC trop volumineuse')
        zip.write(chunk)
      }
    } finally {
      await zip.end()
    }
    console.info('Archive TEC reçue · ' + Math.round(length / 1048576) + ' Mo')
  } else if (archiveTime) published = archiveTime
  else if (import.meta.main && process.argv[3]) published = Date.parse(process.argv[3]) / 1000
  try {
    const network = await extract(source, Math.floor(published))
    const temp = cachedNetwork + '.' + process.pid
    await Bun.write(temp, gzipSync(JSON.stringify(network)))
    await rename(temp, cachedNetwork)
    await Bun.write(etagFile, etag ?? '')
    await Bun.write(join(cache, 'checked'), String(Date.now()))
    console.info(
      'LETEC ·',
      Object.values(network.routes).join(', '),
      '·',
      Object.keys(network.stations).length,
      'stations ·',
      network.trips.length,
      'courses ·',
      Object.keys(network.calendar).at(-1),
    )
  } finally {
    if (!archive) await unlink(source).catch(() => {})
  }
}
if (import.meta.main) await refresh(process.argv[2])
