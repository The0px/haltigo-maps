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
      'text-color': '#4f617e',
      'text-halo-color': 'rgba(255,255,255,.92)',
      'text-halo-width': 1.4,
    },
  }
}

// The free vector tiles end at z14. Re-slicing them at z15..z20 can
// leave an open roof on a parent/child seam. Reuse the complete native
// outlines up to z24, including when a guide borrows the camera.
export function vectorView(density: number) {
  return {
    zoomLevelsToOverscale: 24 - 14,
    pixelRatio: Math.min(1.6, density || 1),
    canvasContextAttributes: { antialias: density < 1.5 },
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
    14,
    '#ffffff',
    16,
    '#e2e8f1',
    17.6,
    '#c7d0e0',
    19,
    '#b9c5d8',
  ]
  // Pale streets at network scale keep the coloured lines prominent.
  // At pavement scale the road surface and lane markings separate.
  const artery: ExpressionSpecification = [
    'interpolate',
    ['linear'],
    ['zoom'],
    13,
    '#fffefd',
    15,
    '#e1e7f2',
    17,
    '#b8c5dc',
    19,
    '#a5b4ce',
  ]
  const bridges: FilterSpecification = [
    'all',
    ['==', ['get', 'brunnel'], 'bridge'],
    ['!', match('transit', 'rail', 'path')],
  ]
  // Keep the fill opaque so the renderer can use one depth pass. Scale the
  // whole volume on zoom, including the base of a raised building part.
  const height: ExpressionSpecification = [
    'min',
    80,
    ['max', 4, ['to-number', ['get', 'render_height'], 8]],
  ]
  const base: ExpressionSpecification = [
    'min',
    height,
    ['max', 0, ['to-number', ['get', 'render_min_height'], 0]],
  ]
  const elevation = (value: ExpressionSpecification): ExpressionSpecification => [
    'interpolate',
    ['linear'],
    ['zoom'],
    13,
    0,
    14.4,
    value,
  ]
  const layers: LayerSpecification[] = [
    { id: 'terrain', type: 'background', paint: { 'background-color': '#f5f5f2' } },
    fill('city', 'landuse', '#edecea', match('residential', 'commercial', 'retail')),
    fill('factories', 'landuse', '#e1e5eb', match('industrial', 'railway')),
    fill('school', 'landuse', '#f8eed8', match('school', 'college', 'university', 'hospital')),
    fill('health', 'landuse', '#f9dcda', match('hospital')),
    fill('shops', 'landuse', '#f1e9e1', match('retail', 'commercial')),
    fill('park', 'park', '#ace4c5'),
    fill('fields', 'landcover', '#c2e9bf', match('grass', 'farmland', 'meadow')),
    fill('woods', 'landcover', '#83d0a6', match('wood', 'forest')),
    fill(
      'gardens',
      'landuse',
      '#b0e1bc',
      match('grass', 'park', 'cemetery', 'garden', 'pitch', 'recreation_ground'),
    ),
    fill('sports', 'landuse', '#93d8bc', match('pitch', 'stadium', 'playground')),
    line('banks', 'water', '#b0def0', zoom(12, 1, 16, 5.5, 19, 17)),
    line('waterway', 'waterway', '#70bdf3', zoom(11, 1.3, 15, 4, 18, 9)),
    fill('water', 'water', '#74c0f7'),
    line('rail', 'transportation', '#a4aebf', streetWidth(11, 0.6, 15, 2, 18, 3), match('rail')),
    line('trails', 'transportation', '#fffef9', streetWidth(12, 0.4, 15, 2, 18, 5), [
      'all',
      match('path', 'pedestrian', 'steps'),
      ['!=', ['get', 'brunnel'], 'tunnel'],
    ]),
    line(
      'minor-casing',
      'transportation',
      '#d0d5df',
      streetWidth(11, 0, 13, 0.4, 15, 5.9, 18, 23),
      side,
      0.74,
    ),
    line('minor-roads', 'transportation', street, streetWidth(11, 0.4, 13, 1.8, 15, 5, 18, 19), side),
    line('main-casing', 'transportation', '#c0cadb', streetWidth(10, 1, 13, 3.8, 15, 9, 18, 29), roads),
    line(
      'highway-casing',
      'transportation',
      '#aebbd2',
      streetWidth(10, 1.3, 13, 5, 15, 13, 18, 38),
      highway,
    ),
    line('main', 'transportation', artery, streetWidth(10, 1, 13, 2.4, 15, 7.6, 18, 27), roads),
    line(
      'highways',
      'transportation',
      ['interpolate', ['linear'], ['zoom'], 12, '#fcfdff', 14, '#d7e0f0', 16, '#afbeda', 19, '#95a8c9'],
      streetWidth(10, 1, 13, 3.6, 15, 11.5, 18, 35),
      highway,
    ),
    line(
      'bridge-shadow',
      'transportation',
      '#4c6280',
      streetWidth(12, 3, 15, 13, 18, 38),
      bridges,
      0.22,
    ),
    line('bridge-deck', 'transportation', artery, streetWidth(12, 2, 15, 9, 18, 32), bridges),
    {
      id: 'lanes',
      type: 'line',
      source: 'base',
      'source-layer': 'transportation',
      minzoom: 16.55,
      filter: ['all', roads, ['!=', ['get', 'brunnel'], 'tunnel'], ['!=', ['get', 'ramp'], 1]],
      paint: {
        'line-dasharray': [5, 6],
        'line-color': '#ffffff',
        'line-width': streetWidth(16, 0.45, 18, 0.92),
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
        'fill-color': '#4b638d',
        'fill-opacity': zoom(13, 0, 14.4, 0.14, 15.5, 0.14, 16.4, 0.055),
        'fill-translate': [
          'interpolate',
          ['exponential', 1.8],
          ['zoom'],
          13,
          ['literal', [0, 0]],
          16,
          ['literal', [5, 4]],
          19,
          ['literal', [32, 26]],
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
        'fill-color': '#e5e3df',
        'fill-outline-color': '#d4d7da',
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
          height,
          0,
          '#e3daca',
          5,
          '#ebded1',
          9,
          '#e9d8c8',
          14,
          '#d8dfe6',
          26,
          '#c0d0e0',
          48,
          '#c4d6e5',
        ],
        'fill-extrusion-opacity': 1,
        'fill-extrusion-base': elevation(base),
        'fill-extrusion-height': elevation(height),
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
    light: { anchor: 'map', color: '#fffdf9', intensity: 0.39, position: [1.35, 312, 44] },
    sky: {
      'sky-color': '#87c3f6',
      'horizon-color': '#f7f9ff',
      'fog-color': '#e1edfa',
      'sky-horizon-blend': 0.62,
      'horizon-fog-blend': 0.75,
      'fog-ground-blend': 0.25,
      'atmosphere-blend': 0.82,
    },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers,
  }
}
