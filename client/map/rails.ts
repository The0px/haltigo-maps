import type { Feature, FeatureCollection, LineString } from 'geojson'
import type { GeoJSONSource, Map as GlMap } from 'maplibre-gl'
import type { Coord, Line } from '../../shared/types'
import { color, type Timetable } from '../../shared/metro'
import { distance, mix } from '../../shared/geo'

export type Segment = { coords: Coord[]; lines: Line[] }
export type Highlight = { coords: Coord[]; line?: Line }

function rounded(points: Coord[]) {
  const clean = points.filter((p, i) => !i || i === points.length - 1 || distance(p, points[i - 1]) > 2)
  const out = [clean[0]]
  for (let i = 1; i < clean.length - 1; i++) {
    const a = clean[i - 1],
      b = clean[i],
      c = clean[i + 1]
    const cut = Math.min(distance(a, b) * 0.38, distance(b, c) * 0.38, 55)
    if (cut < 2) {
      out.push(b)
      continue
    }
    const before = mix(b, a, cut / distance(a, b)),
      after = mix(b, c, cut / distance(b, c))
    for (let n = 0; n <= 6; n++) {
      const t = n / 6
      out.push(mix(mix(before, b, t), mix(b, after, t), t))
    }
  }
  return [...out, clean.at(-1)!]
}

export function railSections(tt: Timetable) {
  const edges = new Map<string, Segment>()
  const patterns = tt.data.patterns
    .map((p, index) => ({ p, index }))
    .sort((a, b) => a.p.line.localeCompare(b.p.line) || b.p.stops.length - a.p.stops.length)
  for (const { p, index } of patterns) {
    const shape = tt.tracks[index]
    for (let i = 1; i < p.stops.length; i++) {
      const station = (j: number) => tt.data.stations[tt.data.platforms[p.stops[j]].station]
      const from = station(i - 1),
        to = station(i)
      const id = [from.id, to.id].sort().join('>')
      const existing = edges.get(id)
      if (existing) {
        if (!existing.lines.includes(p.line)) existing.lines.push(p.line)
        continue
      }
      const path = shape.path.slice(shape.offsets[i - 1], shape.offsets[i])
      const points = path.filter((c) => distance(c, from.coord) > 25 && distance(c, to.coord) > 25)
      edges.set(id, { coords: rounded([from.coord, ...points, to.coord]), lines: [p.line] })
    }
  }
  return [...edges.values()]
}
const empty = (): FeatureCollection<LineString> => ({ type: 'FeatureCollection', features: [] })
function feature(
  coordinates: Coord[],
  properties: Record<string, string | number>,
): Feature<LineString> {
  return { type: 'Feature', geometry: { type: 'LineString', coordinates }, properties }
}
export function attachRails(map: GlMap) {
  for (const id of ['rails', 'route', 'walk'])
    map.addSource(id, { type: 'geojson', data: empty(), tolerance: 0.1 })
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
  map.addLayer({
    id: 'rails-border',
    type: 'line',
    source: 'rails',
    layout,
    paint: {
      'line-color': '#ffffff',
      'line-width': ['+', 4, ['get', 'width']],
      'line-opacity': ['get', 'opacity'],
      'line-offset': ['get', 'offset'],
    },
  })
  map.addLayer({
    id: 'rails',
    type: 'line',
    source: 'rails',
    layout,
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['get', 'width'],
      'line-opacity': ['get', 'opacity'],
      'line-offset': ['get', 'offset'],
    },
  })
  map.addLayer({
    id: 'journey-border',
    type: 'line',
    source: 'route',
    layout,
    paint: { 'line-color': '#fff', 'line-width': 13 },
  })
  map.addLayer({
    id: 'journey',
    type: 'line',
    source: 'route',
    layout,
    paint: { 'line-color': ['get', 'color'], 'line-width': 8.5 },
  })
  map.addLayer({
    id: 'walk-border',
    type: 'line',
    source: 'walk',
    layout,
    paint: { 'line-color': '#fff', 'line-width': 9, 'line-opacity': 0.95 },
  })
  map.addLayer({
    id: 'walk',
    type: 'line',
    source: 'walk',
    layout,
    paint: { 'line-color': '#2750e7', 'line-width': 5.5, 'line-dasharray': [0.15, 1.8] },
  })
}
export function drawRails(
  map: GlMap,
  segments: Segment[],
  selected?: Line,
  highlights: Highlight[] = [],
) {
  const rails = empty(),
    route = empty(),
    walk = empty()
  const onTrip = highlights.some((h) => h.line)
  for (const { coords, lines } of segments) {
    const shown = selected ? lines.filter((l) => l === selected) : lines
    const gap = shown.length > 2 ? 5.8 : 7
    shown.forEach((line, i) =>
      rails.features.push(
        feature(coords, {
          color: color(line),
          opacity: onTrip ? 0.2 : 1,
          offset: (i - (shown.length - 1) / 2) * gap,
          width: shown.length === 1 ? 8.2 : gap - 0.45,
        }),
      ),
    )
  }
  for (const h of highlights)
    if (h.coords.length >= 2) {
      if (h.line) route.features.push(feature(rounded(h.coords), { color: color(h.line) }))
      else walk.features.push(feature(h.coords, {}))
    }
  for (const [id, data] of Object.entries({ rails, route, walk }))
    map.getSource<GeoJSONSource>(id)?.setData(data)
}
