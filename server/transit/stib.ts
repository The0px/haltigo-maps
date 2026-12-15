import { Database } from 'bun:sqlite'
import { distance, normalize } from '../../shared/geo'
import type { Catalogue, LineData } from './schema'

// STIB generates new parent_station and route_id values at export time.
// The public IDs stored on riders' devices must continue to refer to the
// same place or line. Only reuse unambiguous one-to-one matches.
function reconcile<T extends { id: string }>(
  previous: T[],
  next: T[],
  candidates: (record: T, index: number) => Set<T>,
  prefix: string,
) {
  const preferred = next.map((record, i) => {
    const matches = candidates(record, i)
    return matches.size === 1 ? matches.values().next().value : undefined
  })
  const seen = new Set<T>()
  const repeated = new Set<T>()
  for (const candidate of preferred)
    if (candidate) {
      if (seen.has(candidate)) repeated.add(candidate)
      seen.add(candidate)
    }
  const reserved = new Set(previous.map((record) => record.id))
  for (const [i, record] of next.entries()) {
    const candidate = preferred[i]
    if (candidate && !repeated.has(candidate)) {
      record.id = candidate.id
      continue
    }
    // Never hand the recycled source ID to a different favourite. Keep
    // raw route IDs in LineData.routes for matching operator messages.
    const base = prefix + record.id.slice('stib:'.length)
    let id = base
    for (let n = 2; reserved.has(id); n++) id = base + '-' + n
    record.id = id
    reserved.add(id)
  }
}

function preserveIds(previous: Catalogue, next: Catalogue) {
  const permanent = (id: string) => !/Z$/i.test(id)
  const platforms = new Map(previous.platforms.filter((p) => permanent(p.id)).map((p) => [p.id, p]))
  const matches = next.stops.map(() => new Set<Catalogue['stops'][number]>())
  for (const platform of next.platforms) {
    const old = platforms.get(platform.id)
    if (old && distance(platform.coord, old.coord) < 350)
      matches[platform.station].add(previous.stops[old.station])
  }
  // A new work site can be a separate parent alongside a permanent stop.
  // Never let a weaker name match compete with a surviving platform.
  const claimed = new Set(matches.flatMap((group) => [...group]))
  const names = new Map<string, typeof previous.stops>()
  for (const stop of previous.stops) {
    if (claimed.has(stop)) continue
    const key = normalize(stop.name)
    const group = names.get(key) ?? []
    group.push(stop)
    names.set(key, group)
  }
  reconcile(
    previous.stops,
    next.stops,
    (stop, i) => {
      if (matches[i].size) return matches[i]
      // During works all original platforms can be absent on the same day.
      // A bus stop and a metro station can share the same name. During
      // diversions a temporary platform can even be closer to the other stop.
      const nearby = (names.get(normalize(stop.name)) ?? []).filter(
        (old) => distance(old.coord, stop.coord) < 250,
      )
      if (!stop.modes.length) return new Set(nearby)
      const sameModes = nearby.filter(
        (old) =>
          old.modes.length === stop.modes.length && stop.modes.every((m) => old.modes.includes(m)),
      )
      if (sameModes.length) return new Set(sameModes)
      return new Set(
        nearby.filter((old) => !old.modes.length || old.modes.some((m) => stop.modes.includes(m))),
      )
    },
    'stib:station-',
  )

  const sameLine = (a: LineData, b: LineData) => a.mode === b.mode && a.name === b.name
  reconcile(
    previous.lines,
    next.lines,
    (line) => {
      const candidates = previous.lines.filter((old) => sameLine(old, line))
      if (candidates.length === 1 && next.lines.filter((other) => sameLine(other, line)).length === 1)
        return new Set(candidates)
      return new Set(candidates.filter((old) => normalize(old.title) === normalize(line.title)))
    },
    'stib:line-',
  )
}

export async function keepStibFavourites(path: string, next: Catalogue) {
  if (!(await Bun.file(path).exists())) return
  let db: Database | undefined
  let previous: Catalogue
  try {
    db = new Database(path, { readonly: true })
    previous = JSON.parse(
      db.query<{ data: string }, []>('SELECT data FROM metadata').get()!.data,
    ) as Catalogue
  } catch {
    // An unreadable old index must not block recovery from a valid export.
    return
  } finally {
    db?.close()
  }
  if (previous?.source?.operator === 'stib') preserveIds(previous, next)
}
