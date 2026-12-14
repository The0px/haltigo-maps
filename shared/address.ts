import { distance, normalize } from './geo'
import type { Coord, Place, PlaceKind } from './types'
import tokens from './addressTokens.json'

export const searchCenter: Coord = [4.444, 50.412]

export const placeLabels: Record<PlaceKind, string> = {
  street: 'Rue',
  address: 'Adresse',
  building: 'Bâtiment',
  mall: 'Centre commercial',
  shop: 'Commerce',
  food: 'Restauration',
  culture: 'Culture',
  civic: 'Service public',
  health: 'Santé',
  education: 'École et campus',
  sport: 'Sport',
  park: 'Parc',
  transport: 'Transport',
  landmark: 'Monument',
  locality: 'Localité',
}

const clean = (s: string) => normalize(s.replace(/œ/gi, 'oe').replace(/ß/g, 'ss'))
const ways = new Set(Object.keys(tokens.ways).map(clean))
const expansions = new Map<string, Set<string>>()
// Mapbox geocoder-abbreviations 4.6.15. Keep ambiguous forms such as
// “Ch.” (chaussée or chemin) searchable instead of rewriting them blindly.
for (const [full, abbreviations] of Object.entries({ ...tokens.ways, ...tokens.places })) {
  for (const abbreviation of abbreviations) {
    const word = clean(abbreviation)
    const all = expansions.get(word) ?? new Set<string>()
    all.add(clean(full))
    expansions.set(word, all)
  }
}

const article = new Set(['de', 'du', 'des', 'le', 'la', 'les', 'd', 'l'])
const houseNumber = /^\d{1,3}[a-z]?$/
const month = /^(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)$/
export function addressQuery(input: string) {
  const text = clean(input.replace(/\bn[°º]\s*/gi, ' ')).replace(
    /^(\d{1,3}[a-z]?) (.+?)( \d{4}(?: .*)?)?$/i,
    '$2 $1$3',
  )
  const parts = text.split(' ').filter(Boolean)
  const words = parts.map((word, i) => {
    const alternatives = word.length > 1 || i === 0 ? expansions.get(word) : undefined
    return { word, variants: alternatives ? [word, ...alternatives] : [word] }
  })
  const expanded = words
    .map(({ word, variants }) => (variants.length === 2 || word === 'pl' ? variants[1] : word))
    .join(' ')
  // Dates can belong to a street name, as in Rue du 28 Juin 1919.
  const number = parts.findLast((part, i) => houseNumber.test(part) && !month.test(parts[i + 1]))
  const postcode = parts.find(
    (part, i) => /^\d{4}$/.test(part) && !(month.test(parts[i - 1]) && /^(18|19|20)/.test(part)),
  )
  const isStreet = words[0]?.variants.some((v) => ways.has(v)) ?? false
  const relevant = words.filter((p) => !article.has(p.word))
  return {
    text,
    expanded,
    compact: text.replaceAll(' ', ''),
    number,
    postcode,
    isStreet,
    terms: relevant.length ? relevant : words,
  }
}

export type AddressQuery = ReturnType<typeof addressQuery>

export function searchable(place: Place, alias = '') {
  const name = clean(place.name)
  const hospital = place.kind === 'health' && /\b(chu|chr|ghdc)\b/i.test(name) ? 'hopital' : ''
  const extra = clean(place.detail + ' ' + alias + ' ' + hospital)
  return {
    place,
    name,
    compact: name.replaceAll(' ', ''),
    title: ' ' + name + ' ',
    details: ' ' + extra + ' ',
  }
}
type Entry = ReturnType<typeof searchable>

// Adapted from @mapbox/carmen 34.1.4 phrasematch and util/proximity.
// Names have to match before distance can break ties. One urban radius
// around the network avoids sending the rider's GPS to any geocoder.
const variance = (-0.5 * 0.75 ** 2) / Math.log(0.5)
function relevance(text: number, prominence: number, metres: number) {
  const proximity = 1 + 9 * Math.exp((-0.5 * ((3 * metres) / 40000) ** 2) / variance)
  const score = (1 + 499 * prominence) * proximity
  return 0.6 * text + (0.4 * (score - 1)) / 4999
}

// At most one edit after a stable prefix. Keep numbers and postcodes exact.
function closeWord(query: string, name: string) {
  if (query.length < 5 || /\d/.test(query)) return false
  return name.split(' ').some((word) => {
    if (word.length < query.length - 1 || word.slice(0, 2) !== query.slice(0, 2)) return false
    let i = 2
    while (i < query.length && word[i] === query[i]) i++
    const next = query.slice(i + 1)
    return (
      word.startsWith(next, i) ||
      word.startsWith(next, i + 1) ||
      word.startsWith(query.slice(i), i + 1) ||
      (word[i] === query[i + 1] &&
        word[i + 1] === query[i] &&
        word.startsWith(query.slice(i + 2), i + 2))
    )
  })
}
function match(q: AddressQuery, entry: Entry, allowEdit: boolean) {
  const { name, compact, place, title, details } = entry
  const address = place.kind === 'street' || place.kind === 'address'
  const exact = name === q.text || name === q.expanded || compact === q.compact
  const prefix = compact.startsWith(q.compact) || name.startsWith(q.expanded)
  let titleHits = 0,
    missing = false,
    corrected = false
  if (!prefix && !exact) {
    for (const { word, variants } of q.terms) {
      // Replaced tokens and numbers must match whole words. Prefixes like
      // "gauc" are useful, but number 2 must never resolve to number 20.
      const number = word === q.number || word === q.postcode
      const hits = (field: string) =>
        variants.some((v, i) => field.includes(' ' + v + (number || i > 0 ? ' ' : '')))
      if (hits(title)) titleHits++
      else if (!hits(details)) {
        if (word === q.number && place.kind === 'street') missing = true
        else if (allowEdit && !corrected && closeWord(word, name)) {
          corrected = true
          titleHits++
        } else return
      }
    }
  } else titleHits = q.terms.length
  if (
    !titleHits &&
    !q.terms.some(({ word }) => word !== q.number && word !== q.postcode && !ways.has(word))
  )
    return
  if (
    q.number &&
    !exact &&
    !title.includes(' ' + q.number + ' ') &&
    !details.includes(' ' + q.number + ' ')
  ) {
    if (place.kind !== 'street') return
    missing = true
  }
  if (q.postcode && / \d{4} /.test(details) && !details.includes(' ' + q.postcode + ' ')) return
  const approximate = missing || !!place.approximate
  const main = titleHits / Math.max(1, q.terms.length)
  const streetAddress = q.expanded.replace(/\s+\d{4}(?=\s)/g, '')
  const namedAddress =
    q.number &&
    q.isStreet &&
    !address &&
    (details.includes(' ' + q.expanded + ' ') ||
      details.replace(/\s+\d{4}(?=\s)/g, '').includes(' ' + streetAddress + ' '))
  const namedSite = place.kind === 'health' && title.includes(' ' + q.text + ' ') && q.text.length > 4
  const text = exact || namedAddress || namedSite ? 1 : prefix ? 0.94 : 0.55 + 0.33 * main
  const feature =
    place.kind === 'mall' ||
    place.kind === 'culture' ||
    place.kind === 'health' ||
    place.kind === 'civic'
  const weight = feature ? 1 : place.kind === 'transport' ? 0.47 : address ? 0.83 : 0.72
  const grade = approximate
    ? 0
    : exact || namedAddress || namedSite
      ? 5
      : address && q.isStreet
        ? 4
        : prefix
          ? 3
          : titleHits
            ? 2
            : 1
  // The local shopping centre index includes a pedestrian approach.
  // Prefer it to a generic POI centroid with the same name.
  const entrance = place.kind === 'mall' && place.source === 'osm'
  return {
    entry,
    approximate,
    score:
      grade +
      relevance(text, weight, distance(place.coord, searchCenter)) +
      (entrance
        ? 0.14
        : place.source === 'mapbox'
          ? 0.08
          : place.source === 'osm'
            ? 0.04
            : place.source === 'icar'
              ? 0.06
              : 0),
  }
}

function sameDestination(a: Entry, b: Entry) {
  if (a.name !== b.name) return false
  if (a.place.kind === 'street' && b.place.kind === 'street' && a.place.detail === b.place.detail)
    return true
  const campus = [a.place.kind, b.place.kind].some(
    (kind) => kind === 'mall' || kind === 'health' || kind === 'education',
  )
  return distance(a.place.coord, b.place.coord) < (campus ? 450 : 180)
}

export function rankDestinations(query: AddressQuery, entries: Entry[], limit = 7): Place[] {
  if (!query.text) return []
  const matches = []
  for (const allowEdit of [false, true]) {
    for (const item of entries) {
      const found = match(query, item, allowEdit)
      if (found) matches.push(found)
    }
    if (matches.length || !query.terms.some((term) => term.word.length >= 5)) break
  }
  matches.sort((a, b) => b.score - a.score)
  const kept: typeof matches = []
  for (const m of matches) {
    if (m.approximate && kept.some((k) => !k.approximate)) continue
    if (kept.some((k) => sameDestination(k.entry, m.entry))) continue
    kept.push(m)
    if (kept.length === limit) break
  }
  return kept.map(({ entry: { place }, approximate }) =>
    approximate && !place.approximate
      ? {
          ...place,
          approximate: true,
          detail: ['Numéro non localisé', place.detail].filter(Boolean).join(' · '),
        }
      : place,
  )
}
