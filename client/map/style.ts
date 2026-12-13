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
// At street level the map units halve with every zoom level. Keep each
// carriageway at its physical width relative to the entrances and pavements.
function streetWidth(...stops: number[]) {
  const scale = stops.at(-1)!
  for (let z = 19; z <= 22; z++) stops.push(z, scale * 2 ** (z - 18))
  return zoom(...stops)
}
const match = (...keys: string[]): ExpressionSpecification => ['in', ['get', 'class'], ['literal', keys]]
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
  color: string | ExpressionSpecification,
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
      'text-color': '#627083',
      'text-halo-color': 'rgba(255,255,255,.92)',
      'text-halo-width': 1.4,
    },
  }
}

export function cityStyle(): StyleSpecification {
  const roads = match('motorway', 'primary', 'secondary', 'trunk', 'tertiary')
  const side = match('minor', 'residential', 'service', 'track', 'street', 'living_street')
  const highway = match('motorway', 'trunk')
  const street: ExpressionSpecification = [
    'interpolate',
    ['linear'],
    ['zoom'],
    15.8,
    '#ffffff',
    17.6,
    '#d7dce5',
    19,
    '#c7ced9',
  ]
  const bridges: FilterSpecification = [
    'all',
    ['==', ['get', 'brunnel'], 'bridge'],
    ['!', match('transit', 'rail', 'path')],
  ]
  const layers: LayerSpecification[] = [
    { id: 'terrain', type: 'background', paint: { 'background-color': '#f4f1e8' } },
    fill('city', 'landuse', '#eee9df', match('residential', 'commercial', 'retail')),
    fill('factories', 'landuse', '#dce2e7', match('industrial', 'railway')),
    fill('school', 'landuse', '#ffe6c0', match('school', 'college', 'university', 'hospital')),
    fill('health', 'landuse', '#ffd5d1', match('hospital')),
    fill('shops', 'landuse', '#ffe1c9', match('retail', 'commercial')),
    fill('park', 'park', '#b1e6ac'),
    fill('fields', 'landcover', '#c3e8ab', match('grass', 'farmland', 'meadow')),
    fill('woods', 'landcover', '#88d299', match('wood', 'forest')),
    fill(
      'gardens',
      'landuse',
      '#a9dfa1',
      match('grass', 'park', 'cemetery', 'garden', 'pitch', 'recreation_ground'),
    ),
    fill('sports', 'landuse', '#83d5b6', match('pitch', 'stadium', 'playground')),
    line('banks', 'water', '#a4e3ed', zoom(12, 1, 16, 5.5, 19, 17)),
    line('waterway', 'waterway', '#6dc8f6', zoom(11, 1.3, 15, 4, 18, 9)),
    fill('water', 'water', '#69c6f3'),
    line('rail', 'transportation', '#b6b9c9', streetWidth(11, 0.6, 15, 2, 18, 3), match('rail')),
    line('trails', 'transportation', '#fffef9', streetWidth(12, 0.4, 15, 2, 18, 5), [
      'all',
      match('path', 'pedestrian', 'steps'),
      ['!=', ['get', 'brunnel'], 'tunnel'],
    ]),
    line(
      'minor-casing',
      'transportation',
      '#d8d5d0',
      streetWidth(11, 0, 13, 0.4, 15, 5.9, 18, 23),
      side,
      0.74,
    ),
    line('minor-roads', 'transportation', street, streetWidth(11, 0.4, 13, 1.8, 15, 5, 18, 19), side),
    line('main-casing', 'transportation', '#d0ccc7', streetWidth(10, 1, 13, 3.8, 15, 9, 18, 29), roads),
    line(
      'highway-casing',
      'transportation',
      '#e5bf74',
      streetWidth(10, 1.3, 13, 5, 15, 13, 18, 38),
      highway,
    ),
    line('main', 'transportation', street, streetWidth(10, 1, 13, 2.4, 15, 7.6, 18, 27), roads),
    line(
      'highways',
      'transportation',
      '#ffe3a1',
      streetWidth(10, 1, 13, 3.6, 15, 11.5, 18, 35),
      highway,
    ),
    line(
      'bridge-shadow',
      'transportation',
      '#908f91',
      streetWidth(12, 3, 15, 13, 18, 38),
      bridges,
      0.22,
    ),
    line('bridge-deck', 'transportation', '#fffefa', streetWidth(12, 2, 15, 9, 18, 32), bridges),
    {
      id: 'lanes',
      type: 'line',
      source: 'base',
      'source-layer': 'transportation',
      minzoom: 16.5,
      filter: roads,
      paint: {
        'line-dasharray': [4, 5],
        'line-color': '#fffdf3',
        'line-width': streetWidth(16, 0.4, 18, 0.81),
        'line-opacity': 0.88,
      },
    },
    {
      id: 'building-shade',
      type: 'fill',
      source: 'base',
      'source-layer': 'building',
      minzoom: 13,
      paint: {
        'fill-color': '#55628a',
        'fill-opacity': zoom(13, 0, 14.4, 0.15, 18, 0.21),
        'fill-translate': [
          'interpolate',
          ['exponential', 1.8],
          ['zoom'],
          13,
          ['literal', [0, 0]],
          16,
          ['literal', [5, -4]],
          19,
          ['literal', [32, -26]],
        ],
        'fill-translate-anchor': 'map',
      },
    },
    {
      id: 'flat-buildings',
      source: 'base',
      'source-layer': 'building',
      type: 'fill',
      minzoom: 12,
      paint: {
        'fill-color': '#e7dacc',
        'fill-outline-color': '#d6ccc5',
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
        'fill-extrusion-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'render_height'], 4],
          0,
          '#f4e7db',
          5,
          '#f7e9df',
          9,
          '#e5d7cf',
          14,
          '#e7eaf3',
          26,
          '#d7e5ef',
          48,
          '#bbd7e6',
        ],
        'fill-extrusion-opacity': zoom(13, 0, 14.4, 1),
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
        'text-color': '#767688',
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
      paint: { 'text-color': '#1776a4', 'text-halo-color': '#aeecff', 'text-halo-width': 1.1 },
    },
  ]
  return {
    version: 8,
    sources: { base: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    light: { anchor: 'map', color: '#fff8ef', intensity: 0.34, position: [1.35, 217, 46] },
    sky: {
      'sky-color': '#85c5ef',
      'horizon-color': '#fff8e9',
      'fog-color': '#e6f4ff',
      'sky-horizon-blend': 0.62,
      'horizon-fog-blend': 0.75,
      'fog-ground-blend': 0.25,
      'atmosphere-blend': 0.82,
    },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers,
  }
}
