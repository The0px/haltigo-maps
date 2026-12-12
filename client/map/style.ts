import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from 'maplibre-gl'

const zoom = (...stops: number[]): ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...stops,
]
const match = (...keys: string[]): FilterSpecification => ['in', ['get', 'class'], ['literal', keys]]
function fill(
  id: string,
  source: string,
  color: string,
  filter?: FilterSpecification,
  opacity = 1,
): LayerSpecification {
  return {
    id,
    source: 'base',
    'source-layer': source,
    type: 'fill',
    ...(filter ? { filter } : {}),
    paint: { 'fill-color': color, 'fill-opacity': opacity },
  }
}
function line(
  id: string,
  source: string,
  color: string,
  width: ExpressionSpecification | number,
  filter?: FilterSpecification,
  opacity = 1,
): LayerSpecification {
  return {
    id,
    source: 'base',
    'source-layer': source,
    type: 'line',
    ...(filter ? { filter } : {}),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width, 'line-opacity': opacity },
  }
}
function roadLabels(id: string, classes: string[], minzoom: number): LayerSpecification {
  return {
    id,
    source: 'base',
    'source-layer': 'transportation_name',
    type: 'symbol',
    filter: match(...classes),
    minzoom,
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 320,
      'text-font': ['Noto Sans Regular'],
      'text-field': ['get', 'name'],
      'text-size': zoom(12, 10, 15, 12, 18, 14),
      'text-max-angle': 32,
      'text-letter-spacing': 0.02,
      'text-padding': 6,
    },
    paint: {
      'text-color': '#858d98',
      'text-halo-color': 'rgba(255,255,255,.92)',
      'text-halo-width': 1.4,
    },
  }
}

export function cityStyle(): StyleSpecification {
  const roads = match('motorway', 'primary', 'secondary', 'trunk', 'tertiary')
  const side = match('minor', 'residential', 'service', 'track', 'street', 'living_street')
  const highway = match('motorway', 'trunk')
  const layers: LayerSpecification[] = [
    { id: 'terrain', type: 'background', paint: { 'background-color': '#eeefeb' } },
    fill('city', 'landuse', '#eef0ee', match('residential', 'commercial', 'retail')),
    fill('factories', 'landuse', '#e6e8e8', match('industrial', 'railway')),
    fill('school', 'landuse', '#f3eee1', match('school', 'college', 'university', 'hospital')),
    fill('park', 'park', '#c6e4cc'),
    fill('fields', 'landcover', '#d3e8cc', match('grass', 'farmland', 'meadow')),
    fill('woods', 'landcover', '#b8ddc1', match('wood', 'forest')),
    fill(
      'gardens',
      'landuse',
      '#c7e6cb',
      match('grass', 'park', 'cemetery', 'garden', 'pitch', 'recreation_ground'),
    ),
    line('waterway', 'waterway', '#92cdef', zoom(11, 1.3, 15, 4, 18, 9)),
    fill('water', 'water', '#95cff1'),
    line('rail', 'transportation', '#d6d8d9', zoom(11, 0.6, 15, 2, 18, 3), match('rail')),
    line(
      'trails',
      'transportation',
      '#fffef9',
      zoom(12, 0.4, 15, 2, 18, 5),
      match('path', 'pedestrian', 'steps'),
    ),
    line('minor-roads', 'transportation', '#ffffff', zoom(11, 0.4, 13, 1.8, 15, 5, 18, 19), side),
    line('main-casing', 'transportation', '#d7dadc', zoom(10, 1, 13, 3.8, 15, 9, 18, 29), roads),
    line('highway-casing', 'transportation', '#d3d5d9', zoom(10, 1.3, 13, 5, 15, 13, 18, 38), highway),
    line('main', 'transportation', '#fff', zoom(10, 1, 13, 2.4, 15, 7.6, 18, 27), roads),
    line('highways', 'transportation', '#fefefc', zoom(10, 1, 13, 3.6, 15, 11.5, 18, 35), highway),
    {
      id: 'flat-buildings',
      source: 'base',
      'source-layer': 'building',
      type: 'fill',
      minzoom: 12,
      paint: {
        'fill-color': '#e0e3e3',
        'fill-outline-color': '#d7dcde',
        'fill-opacity': zoom(12, 0, 14, 0.9, 16, 1),
      },
    },
    {
      id: 'buildings',
      source: 'base',
      'source-layer': 'building',
      type: 'fill-extrusion',
      minzoom: 13,
      paint: {
        'fill-extrusion-color': '#f8f9fa',
        'fill-extrusion-opacity': zoom(13, 0, 14.4, 0.93, 16, 0.96),
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-height': ['min', 80, ['max', 4, ['coalesce', ['get', 'render_height'], 8]]],
        'fill-extrusion-vertical-gradient': true,
      },
    },
    roadLabels('major-labels', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], 12),
    roadLabels(
      'street-labels',
      ['minor', 'residential', 'pedestrian', 'living_street', 'street', 'service'],
      14.7,
    ),
    {
      id: 'districts',
      source: 'base',
      'source-layer': 'place',
      type: 'symbol',
      maxzoom: 15.5,
      filter: match('suburb', 'town', 'village', 'quarter', 'neighbourhood'),
      layout: {
        'text-font': ['Noto Sans Bold'],
        'text-field': ['get', 'name'],
        'text-transform': 'uppercase',
        'text-size': zoom(10, 10, 14, 13, 16, 15),
        'text-letter-spacing': 0.14,
        'text-padding': 32,
      },
      paint: {
        'text-color': '#9b9faa',
        'text-halo-color': 'rgba(255,255,255,.8)',
        'text-halo-width': 1.8,
      },
    },
    {
      id: 'river-labels',
      source: 'base',
      'source-layer': 'water_name',
      type: 'symbol',
      layout: {
        'symbol-placement': 'line',
        'text-font': ['Noto Sans Italic'],
        'text-field': ['get', 'name'],
        'text-size': 12,
        'text-letter-spacing': 0.04,
      },
      paint: { 'text-color': '#4089b7', 'text-halo-color': '#c3e8fd', 'text-halo-width': 1.1 },
    },
  ]
  return {
    version: 8,
    sources: { base: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.39, position: [1.2, 220, 40] },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers,
  }
}
