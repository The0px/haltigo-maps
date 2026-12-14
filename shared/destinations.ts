import rows from './destinations.json'
import { addressQuery, placeLabels, rankDestinations, searchable, type AddressQuery } from './address'
import type { Place, PlaceKind } from './types'

type Row = [
  name: string,
  street: string,
  area: string,
  kind: PlaceKind,
  lon: number,
  lat: number,
  alias?: string,
]
type Entry = ReturnType<typeof searchable>

// This module is a lazy chunk on the web and a local asset on Android.
// Only index prefixes, not all the words again for every keystroke.
const byPrefix = new Map<string, Entry[]>()
const records = (rows as Row[]).map(([name, street, area, kind, lon, lat, alias]) => {
  const detail = [kind === 'street' ? '' : placeLabels[kind], street, area.replace(/^≈ /, 'Près de ')]
    .filter(Boolean)
    .join(' · ')
  const item = searchable(
    { name, kind, coord: [lon, lat], detail: detail || placeLabels[kind], source: 'osm' },
    alias,
  )
  const keys = new Set(
    (item.title + item.details)
      .split(' ')
      .filter(Boolean)
      .map((w) => w.slice(0, 2)),
  )
  for (const key of keys) {
    const list = byPrefix.get(key)
    if (list) list.push(item)
    else byPrefix.set(key, [item])
  }
  return item
})

function candidates(q: AddressQuery) {
  let chosen = records
  for (const { word, variants } of q.terms) {
    if (word.length < 2 || variants.length > 1 || /\d/.test(word)) continue
    const list = byPrefix.get(word.slice(0, 2))
    if (list && list.length < chosen.length) chosen = list
  }
  return chosen
}
export function destinations(input: string, remote: Place[] = []) {
  const q = addressQuery(input)
  if (q.text.length < 2) return []
  const local = candidates(q)
  return rankDestinations(
    q,
    remote.length ? [...local, ...remote.map((place) => searchable(place))] : local,
  )
}

// A street with a clear locality lets ICAR resolve an abbreviated address
// even when the commune wasn't typed. Keep the national search unrestricted.
export function geocodeText(q: AddressQuery, options: Place[]) {
  if (!q.number) return q.expanded
  const street = options.find((p) => p.kind === 'street' && p.source === 'osm' && p.approximate)
  const area = street?.detail.match(/\b\d{4} .+$/)?.[0]
  if (!street || !area) return q.expanded
  return street.name + ' ' + q.number + ', ' + area
}
