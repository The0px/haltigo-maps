import type { Map as GlMap } from 'maplibre-gl'
import type { Coord } from '../../shared/types'
import { standardOf, type StandardView } from './standard'

const transit = [
  'rails',
  'rails-border',
  'journey',
  'journey-border',
  'walk',
  'walk-border',
  'tunnel-wall',
  'tunnel-floor',
  'tunnel-lamps--1',
  'tunnel-lamps-1',
  'haltigo-network-line',
  'haltigo-network-border',
  'haltigo-network-dotted',
]
type Camera = { point: Coord; altitude: number; pitch: number; heading: number }

// Use the existing GL instance for walking and riding. Keep the viewport,
// labels and padding together so leaving either guide restores the plan.
export function borrowMap(map: GlMap, host: HTMLElement, view = standardOf(map)) {
  const scene = map.getContainer()
  const previous = scene.parentElement!
  if (!previous || scene.hasAttribute('data-guidance')) throw Error('Map unavailable')
  const original = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    pitch: map.getPitch(),
    bearing: map.getBearing(),
    padding: map.getPadding(),
  }
  const maxPitch = map.getMaxPitch(),
    maxZoom = map.getMaxZoom()
  const visibility = new Map<string, 'visible' | 'none'>()
  const before = new Map<string, unknown>()
  let ended = false
  function change(key: string, value: unknown) {
    if (!view) return
    const current = view.map.getConfigProperty('basemap', key)
    if (current === value) return
    if (!before.has(key)) before.set(key, current)
    view.map.setConfigProperty('basemap', key, value)
  }
  function layer(id: string, value: 'visible' | 'none') {
    if (!map.getLayer(id)) return
    const old = map.getLayoutProperty(id, 'visibility') === 'none' ? 'none' : 'visible'
    if (old === value) return
    if (!visibility.has(id)) visibility.set(id, old)
    map.setLayoutProperty(id, 'visibility', value)
  }
  function restore(cleanup?: () => void) {
    if (ended) return
    ended = true
    if (!previous.isConnected) return
    previous.append(scene)
    try {
      if (!map.getCanvas()?.isConnected) return
      map.stop()
      cleanup?.()
      for (const [id, value] of visibility)
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', value)
      if (view) {
        for (const [key, value] of before) view.map.setConfigProperty('basemap', key, value)
      } else {
        map.setMaxPitch(maxPitch)
        map.setMaxZoom(maxZoom)
      }
      map.resize()
      map.jumpTo(original)
    } finally {
      scene.removeAttribute('data-guidance')
    }
  }
  try {
    scene.setAttribute('data-guidance', '')
    host.append(scene)
    map.stop()
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
    for (const id of transit) layer(id, 'none')
    if (view) {
      change('showPlaceLabels', false)
      change('lightPreset', 'day')
      change('showPointOfInterestLabels', false)
    } else {
      map.setMaxPitch(85)
      map.setMaxZoom(24)
      for (const style of map.getStyle().layers) if (style.type === 'symbol') layer(style.id, 'none')
      layer('buildings', 'visible')
    }
  } catch (e) {
    restore()
    throw e
  }
  function aim(camera: Camera) {
    if (view) aimStandard(view, camera)
    else
      map.jumpTo(
        map.calculateCameraOptionsFromCameraLngLatAltRotation(
          camera.point,
          camera.altitude,
          camera.heading,
          camera.pitch,
        ),
      )
  }
  return { scene, change, restore, aim, layer }
}
function aimStandard({ map, sdk }: StandardView, camera: Camera) {
  const options = map.getFreeCameraOptions()
  options.position = sdk.MercatorCoordinate.fromLngLat(camera.point, camera.altitude)
  options.setPitchBearing(camera.pitch, camera.heading)
  map.setFreeCameraOptions(options)
}
