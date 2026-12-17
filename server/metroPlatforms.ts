import surveyed from '../data/rails.json'
import { distance, mix } from '../shared/geo'
import type { Coord, Network } from '../shared/types'
import type { Catalogue } from './transit/schema'

type Pin = { coord: Coord }
type Stop = { id: string; platform: Pin; parent: Pin }
type Sequence = { line: string; stops: Stop[] }

// These three pairs have published bays far apart or displaced along
// the line. Identify the physical tram stop on both OSM route relations
// using the TEC platform IDs before and after it. Never adjust a vehicle,
// an entrance or an adjacent bus bay. Source: data/rails.json (OSM).
const reviewed = [
  ['M2', 'CMrthu', 'CMsurs', 'CMcobe'],
  ['M2', 'CMmonu', 'CMrsta', 'CMjonc'],
  ['M3', 'CMpuis', 'CMtsan', 'CMmari'],
] as const
const adjusted = new WeakSet<Pin>()
export function metroPin(platform: Pin, station: Pin) {
  return adjusted.has(platform) ? platform : station
}

function locate(
  sequences: Sequence[],
  line: string,
  from: string,
  center: string,
  to: string,
  direction: string,
) {
  const id = (code: string) => 'gs:tec:' + code + direction
  let pair: { a: Coord; stop: Stop; b: Coord } | undefined
  for (const s of sequences) {
    if (s.line !== line) continue
    for (const [i, stop] of s.stops.entries()) {
      if (stop.id !== id(center)) continue
      const a = s.stops[i - 1],
        b = s.stops[i + 1]
      if (a?.id !== id(from) || b?.id !== id(to)) return
      pair = { a: a.platform.coord, stop, b: b.platform.coord }
    }
  }
  if (!pair) return
  const { a, stop, b } = pair
  let found: { stop: Stop; quay: Coord; point: Coord } | undefined
  for (const r of surveyed) {
    if (r.line !== line) continue
    for (let i = 1; i < r.platforms.length - 1; i++) {
      const before = r.coords[r.platforms[i - 1][0]] as Coord
      const after = r.coords[r.platforms[i + 1][0]] as Coord
      if (distance(before, a) > 120 || distance(after, b) > 120) continue
      const [index, x, y] = r.platforms[i]
      const point = r.coords[index] as Coord
      if (distance(point, stop.platform.coord) > 450 || found) return
      found = { stop, quay: [x, y], point }
    }
  }
  return found
}

function align(sequences: Sequence[]) {
  let changed = false
  for (const [line, before, center, after] of reviewed) {
    const first = locate(sequences, line, before, center, after, '1')
    const second = locate(sequences, line, after, center, before, '2')
    if (!first || !second || first.stop.parent !== second.stop.parent) continue
    if (distance(first.quay, second.quay) > 125) continue
    if ([first, second].every(({ stop, point }) => distance(stop.platform.coord, point) < 40)) continue
    first.stop.parent.coord = mix(first.quay, second.quay, 0.5)
    for (const { stop, point } of [first, second]) {
      stop.platform.coord = [...point]
      adjusted.add(stop.platform)
    }
    changed = true
  }
  return changed
}

// Apply to the in-memory view only. Keep both imported files intact.
export function alignNationalMetro(book: Catalogue) {
  if (book.source.operator !== 'tec') return
  align(
    book.patterns
      .filter((p) => book.lines[p.line].mode === 'metro')
      .map((p) => ({
        line: book.lines[p.line].name,
        stops: p.stops.map((i) => {
          const platform = book.platforms[i]
          return { id: platform.id, platform, parent: book.stops[platform.station] }
        }),
      })),
  )
}
export function alignLocalMetro(network: Network) {
  return align(
    network.patterns.map((p) => ({
      line: p.line,
      stops: p.stops.map((id) => {
        const platform = network.platforms[id]
        return { id, platform, parent: network.stations[platform.station] }
      }),
    })),
  )
}
