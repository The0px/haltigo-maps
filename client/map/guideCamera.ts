import type { Map as GlMap } from 'maplibre-gl'
import { standardOf } from './standard'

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
  let ended = false
  // Reparent an active Google frame without reloading it or billing another
  // map. Browsers without atomic moves keep the local walking experience.
  function transfer(to: HTMLElement) {
    if (!view) to.append(scene)
    else to.moveBefore(scene, null)
  }
  if (view && typeof host.moveBefore !== 'function') throw Error('Atomic move unavailable')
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
    if (scene.isConnected) transfer(previous)
    try {
      if (!map.getCanvas()?.isConnected) return
      map.stop()
      cleanup?.()
      for (const [id, value] of visibility)
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', value)
      if (view) view.surface.setGuidance(false)
      else {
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
    transfer(host)
    map.stop()
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
    for (const id of transit) layer(id, 'none')
    if (view) view.surface.setGuidance(true)
    else {
      map.setMaxPitch(85)
      map.setMaxZoom(24)
      for (const style of map.getStyle().layers) if (style.type === 'symbol') layer(style.id, 'none')
      layer('buildings', 'visible')
    }
  } catch (e) {
    restore()
    throw e
  }
  return { scene, restore, layer }
}
