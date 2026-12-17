import { distance, normalize } from '../../shared/geo'
import type { Catalogue, StationData } from './schema'

// Some feeds use one GTFS parent per numbered bay. Keep platform identifiers
// intact for realtime and geometry, but use one place for the departure board.
export function groupBays(t: Catalogue) {
  const aliases = new Map<string, number>()
  const tec = t.source.operator === 'tec'
  if (!tec && t.source.operator !== 'delijn') return aliases
  // In Charleroi the two directions of one station can have different
  // GTFS parents (e.g. Tirou). Require a matching CM platform pair as
  // well as the same public name. A nearby bus stop alone is not enough.
  const metro = new Map<number, string>()
  if (tec) {
    for (const { id, station } of t.platforms) {
      if (/^gs:tec:CM[a-z]+[12]$/i.test(id) && t.stops[station].modes.includes('metro'))
        metro.set(station, id.slice(0, -1))
    }
  }
  const groups = new Map<string, number[]>(),
    redirect = new Map<number, number>()
  for (const [i, s] of t.stops.entries()) {
    if (tec && !metro.has(i)) continue
    const key = normalize(s.name)
    const ids = groups.get(key) ?? []
    const parent = ids.find((j) => {
      const ref = t.stops[j]
      if (tec) return metro.get(i) === metro.get(j) && distance(s.coord, ref.coord) <= 100
      return (
        (/perron[\da-z]+$/i.test(s.id) || /perron[\da-z]+$/i.test(ref.id)) &&
        distance(s.coord, ref.coord) <= 400
      )
    })
    if (parent === undefined) {
      ids.push(i)
      groups.set(key, ids)
      continue
    }
    const main = t.stops[parent]
    redirect.set(i, parent)
    aliases.set(s.id, parent)
    for (const mode of s.modes) if (!main.modes.includes(mode)) main.modes.push(mode)
    for (const id of s.lineIds) if (!main.lineIds.includes(id)) main.lineIds.push(id)
    if (main.transfer === undefined) main.transfer = s.transfer
    if (main.modes[0] === 'bus' && main.modes.includes('tram')) main.modes.reverse()
  }
  if (redirect.size) {
    const counts = new Map<number, number>()
    const merged = new Set(redirect.values())
    for (const p of t.platforms) {
      p.station = redirect.get(p.station) ?? p.station
      if (tec && !merged.has(p.station)) continue
      const n = (counts.get(p.station) ?? 0) + 1
      counts.set(p.station, n)
      const c = t.stops[p.station].coord
      for (let i = 0; i < 2; i++) c[i] += (p.coord[i] - c[i]) / n
    }
    for (const transfer of t.transfers) {
      transfer[0] = redirect.get(transfer[0]) ?? transfer[0]
      transfer[1] = redirect.get(transfer[1]) ?? transfer[1]
    }
    t.source.stops = t.stops.filter((s, i) => s.lineIds.length && !redirect.has(i)).length
  }
  return aliases
}

// Search aliases supplement official names without changing announcements,
// stop labels or the language of an operator's disruption text.
const cities = [
  ['Bruxelles', 'Brussel', 'Brüssel'],
  ['Liège', 'Luik', 'Lüttich'],
  ['Gent', 'Gand'],
  ['Brugge', 'Bruges', 'Brügge'],
  ['Antwerpen', 'Anvers'],
  ['Namur', 'Namen'],
  ['Mons', 'Bergen'],
  ['Leuven', 'Louvain', 'Löwen'],
  ['Kortrijk', 'Courtrai'],
  ['Oostende', 'Ostende'],
  ['Mechelen', 'Malines', 'Mecheln'],
  ['Tournai', 'Doornik'],
  ['Ieper', 'Ypres', 'Ypern'],
  ['Aalst', 'Alost'],
  ['Halle', 'Hal'],
  ['Tongeren', 'Tongres'],
  ['Arlon', 'Aarlen', 'Arel'],
  ['Wavre', 'Waver'],
  ['Ath', 'Aat'],
  ['Bastogne', 'Bastenaken', 'Bastnach'],
  ['Aachen', 'Aix-la-Chapelle', 'Aken'],
  ['Lille', 'Rijsel'],
  ['Luxembourg', 'Luxemburg'],
]
const alternates = new Map<string, string[]>()
for (const list of cities) {
  const words = list.map(normalize)
  for (const name of words) alternates.set(name, words)
}
export function lookupNames(stop: Pick<StationData, 'name' | 'names'>) {
  const names = new Set<string>()
  for (const raw of [stop.name, ...Object.values(stop.names)]) {
    const label = normalize(raw).replace(/\bsaint(e)?\b/g, 'st$1')
    names.add(label)
    const start = label.split(' ', 1)[0]
    if (start === 'louvain' && label.startsWith('louvain la neuve')) continue
    for (const alias of alternates.get(start) ?? []) names.add(alias + label.slice(start.length))
  }
  if (names.has('bruxelles midi'))
    for (const v of ['gare du midi', 'brussel zuid', 'brussel sud', 'zuidstation']) names.add(v)
  if (names.has('bruxelles central'))
    for (const v of ['gare centrale', 'brussel centraal', 'brussel zentral', 'centraal station'])
      names.add(v)
  if (names.has('bruxelles nord'))
    for (const v of ['gare du nord', 'brussel noord', 'noordstation']) names.add(v)
  return [...names]
}
