import type { Feature, FeatureCollection, LineString } from 'geojson'
import type { GeoJSONSource, Map as GlMap } from 'maplibre-gl'
import type { Coord, Line } from '../../shared/types'
import { color } from '../../shared/metro'
import { lineGap, lineOffset, type Segment } from './railNetwork'
export type Highlight = { coords: Coord[]; line?: Line }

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
    const gap = lineGap(shown.length)
    shown.forEach((line, i) =>
      rails.features.push(
        feature(coords, {
          color: color(line),
          opacity: onTrip ? 0.2 : 1,
          offset: lineOffset(shown.length, i),
          width: shown.length === 1 ? 8.2 : gap - 0.45,
        }),
      ),
    )
  }
  for (const h of highlights)
    if (h.coords.length >= 2) {
      if (h.line) route.features.push(feature(h.coords, { color: color(h.line) }))
      else walk.features.push(feature(h.coords, {}))
    }
  for (const [id, data] of Object.entries({ rails, route, walk }))
    map.getSource<GeoJSONSource>(id)?.setData(data)
}
