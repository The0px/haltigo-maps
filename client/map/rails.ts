import type { Feature, FeatureCollection, LineString } from 'geojson'
import type { GeoJSONSource, LayerSpecification, Map as GlMap } from 'maplibre-gl'
import { standardOf } from './standard'
import type { Coord, Line } from '../../shared/types'
import { color } from '../../shared/metro'
import type { TunnelPath } from '../../shared/tunnelProfile'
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
  for (const id of ['rails', 'route', 'walk', 'tunnels'])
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
  for (const [id, width, color, opacity] of [
    ['tunnel-wall', 37, '#60728b', 0.95],
    ['tunnel-floor', 33, '#0b1528', 1],
  ] as const) {
    map.addLayer({
      id,
      type: 'line',
      source: 'tunnels',
      layout,
      paint: {
        'line-width': width,
        'line-color': color,
        'line-opacity': opacity,
      },
    })
  }
  for (const side of [-1, 1]) {
    map.addLayer({
      id: 'tunnel-lamps-' + side,
      type: 'line',
      source: 'tunnels',
      minzoom: 13,
      layout,
      paint: {
        'line-color': '#badffc',
        'line-offset': side * 13,
        'line-dasharray': [0.55, 9],
        'line-width': 2,
        'line-opacity': 0.78,
      },
    })
  }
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

// A translucent surface plan keeps streets recognizable above a lit tube.
const night: Record<string, string> = {
  terrain: '#142238',
  city: '#17273e',
  factories: '#1c2d44',
  school: '#22314a',
  park: '#17393e',
  fields: '#1c3741',
  woods: '#15323b',
  gardens: '#19363e',
  waterway: '#264e74',
  water: '#20476a',
  rail: '#314764',
  trails: '#2a4057',
  'minor-roads': '#2a4059',
  'main-casing': '#17263d',
  'highway-casing': '#192940',
  main: '#344a63',
  highways: '#3b526c',
  'flat-buildings': '#263951',
}
export function drawTunnels(map: GlMap, route?: TunnelPath) {
  const data = empty()
  if (route)
    for (const [start, end] of route.tunnels ?? []) {
      if (end > start) data.features.push(feature(route.path.slice(start, end), {}))
    }
  map.getSource<GeoJSONSource>('tunnels')?.setData(data)
}

// Apply the colour palette only on entry or exit, independently of moving
// the small illuminated section of track in a long tunnel.
export function tunnelStyle(map: GlMap, base: LayerSpecification[]) {
  if (standardOf(map)) return
  const restore: (() => void)[] = []
  function paint(
    id: string,
    field: 'line-color' | 'fill-color' | 'background-color' | 'fill-outline-color',
    color: string,
  ) {
    if (!map.getLayer(id)) return
    const original = map.getPaintProperty(id, field)
    map.setPaintProperty(id, field, color)
    restore.push(() => {
      if (map.getLayer(id)) map.setPaintProperty(id, field, original)
    })
  }
  for (const layer of base) {
    const id = layer.id
    if (!map.getLayer(id)) continue
    if (!night[id]) {
      if (map.getLayoutProperty(id, 'visibility') === 'none') continue
      map.setLayoutProperty(id, 'visibility', 'none')
      restore.push(() => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
      })
    } else {
      const field =
        layer.type === 'line'
          ? 'line-color'
          : layer.type === 'background'
            ? 'background-color'
            : 'fill-color'
      paint(id, field, night[id])
    }
  }
  paint('flat-buildings', 'fill-outline-color', '#2a415b')
  paint('rails-border', 'line-color', '#293f5a')
  paint('journey-border', 'line-color', '#b8e4ed')
  return () => {
    for (const restoreLayer of restore) restoreLayer()
  }
}
