import type { FeatureCollection, LineString, Polygon } from 'geojson'
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { Kind, Scenery } from '../city/plan'
import { coordinates } from '../city/space'
import { cityStyle } from './style'

// The plan already shipped for the street and cab views covers the tram
// corridors. Keep only the ground features here. CityLayer draws the buildings.
const shapes: Partial<Record<Kind, [layer: string, category: string, area?: boolean]>> = {
  street: ['transportation', 'minor'],
  avenue: ['transportation', 'primary'],
  overpass: ['transportation', 'primary'],
  path: ['transportation', 'path'],
  rail: ['transportation', 'rail'],
  plaza: ['landuse', 'retail', true],
  yard: ['landuse', 'industrial', true],
  parking: ['landuse', 'commercial', true],
  green: ['park', 'park', true],
  water: ['water', 'water', true],
  river: ['waterway', 'river'],
}
export function localGround(data?: Scenery) {
  const features: FeatureCollection<LineString | Polygon>['features'] = []
  for (const [kind, , coords] of data?.features ?? []) {
    const match = shapes[kind]
    if (!match) continue
    const [layer, category, polygon] = match
    if (coords.length < (polygon ? 6 : 4)) continue
    const points = []
    for (let i = 0; i < coords.length; i += 2)
      points.push(coordinates({ x: coords[i], z: coords[i + 1] }))
    if (polygon) points.push(points[0])
    features.push({
      type: 'Feature',
      properties: { layer, class: category },
      geometry: polygon
        ? { type: 'Polygon', coordinates: [points] }
        : { type: 'LineString', coordinates: points },
    })
  }
  return { type: 'FeatureCollection' as const, features }
}

export function savedPlan(data?: Scenery): StyleSpecification {
  const { sky, light, layers } = cityStyle()
  const keep = new Set([
    'terrain',
    'factories',
    'shops',
    'park',
    'water',
    'waterway',
    'rail',
    'trails',
    'minor-casing',
    'minor-roads',
    'main-casing',
    'main',
    'flat-buildings',
    'buildings',
  ])
  const local: LayerSpecification[] = []
  for (const layer of layers) {
    if (!keep.has(layer.id)) continue
    if ('source-layer' in layer) {
      const { 'source-layer': id, ...ground } = layer
      const filter = 'filter' in layer ? layer.filter : undefined
      local.push({
        ...ground,
        filter: ['all', ['==', ['get', 'layer'], id], ...(filter ? [filter] : [])],
      } as LayerSpecification)
    } else local.push(layer)
  }
  return {
    version: 8,
    sky,
    light,
    layers: local,
    sources: { base: { type: 'geojson', data: localGround(data), tolerance: 0.45, maxzoom: 16 } },
  }
}
