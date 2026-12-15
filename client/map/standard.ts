import { language } from '../../shared/i18n'
import { useSyncExternalStore } from 'react'
import type { Map as LibreMap } from 'maplibre-gl'
import type { Display, GoogleSurface } from '../google/map'
import { api } from '../api'
import { isAndroid } from '../android'
import { reserveMap } from './budget'

type Local = typeof import('./localSdk')
let local: Local | undefined

// Keep the fallback lazy. The ride overlay can also request local street geometry.
export async function loadLocal() {
  local ??= await import('./localSdk')
  return local
}
export function cameraTools(map: LibreMap) {
  return (standardOf(map)?.sdk ?? local!) as Pick<
    Local,
    'Marker' | 'MercatorCoordinate' | 'LngLatBounds'
  >
}

type SDK = typeof import('../google/map')
type Standard = { sdk: SDK; display: Display; slowStart: boolean }
export type StandardView = {
  map: LibreMap
  sdk: SDK['cameraTools']
  surface: GoogleSurface
  display: Display
}
const engines = new WeakMap<LibreMap, StandardView>()
const listeners = new Set<() => void>()
let current: StandardView | undefined

// One basemap per page. The walking view borrows the same WebGL canvas
// instead of paying for a second map or running two engines on a phone.
export function standardOf(map: LibreMap) {
  return engines.get(map)
}
export function guiding(map: LibreMap) {
  return map.getContainer().hasAttribute('data-guidance')
}
function publish(view?: StandardView) {
  current = view
  for (const change of listeners) change()
}
function subscribe(change: () => void) {
  listeners.add(change)
  return () => {
    listeners.delete(change)
  }
}
export function useStandard() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => undefined,
  )
}
export async function requestMapService(kind: 'search' | 'directions') {
  const view = current
  if (!view || !navigator.onLine) return false
  return await reserveMap(kind, async () => {
    if (view !== current) return false
    if (kind === 'directions') return true
    const reply = await api<{ allowed: boolean }>('google-search', {}, AbortSignal.timeout(3200))
    return reply.allowed === true && current === view
  })
}

export async function loadStandard(): Promise<Standard | false> {
  try {
    if (
      !navigator.onLine ||
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    )
      return false
    const android = isAndroid()
    let key = ''
    const allowed = await reserveMap('map', async () => {
      const reply = await api<{ key?: string }>(
        'google-map',
        {},
        AbortSignal.timeout(android ? 5000 : 3000),
      )
      key = reply.key ?? ''
      return /^AIza[\w-]{35}$/.test(key)
    })
    if (!allowed || !navigator.onLine) return false
    const sdk = await import('../google/map')
    return {
      sdk,
      display: { key, android, language: language() },
      slowStart: android && navigator.hardwareConcurrency <= 2,
    }
  } catch {
    return false
  }
}

export function startStandard(
  { sdk, display }: Standard,
  container: HTMLElement,
  {
    center,
    zoom,
    bearing,
    pitch,
    locale,
  }: {
    center: [number, number]
    zoom: number
    bearing: number
    pitch: number
    locale: Record<string, string>
  },
) {
  const surface = new sdk.GoogleSurface(
    container,
    display,
    { center, zoom, bearing, pitch },
    locale['Map.Title'] || 'Google Maps',
  )
  const map = surface.asMap()
  const view: StandardView = { map, surface, sdk: sdk.cameraTools, display }
  engines.set(map, view)
  map.on('remove', () => {
    if (current === view) publish()
    engines.delete(map)
  })
  return map
}
export function enableStandard(map: LibreMap) {
  const view = standardOf(map)
  if (view && current !== view) publish(view)
}
export function styleStandard(view: StandardView, underground: boolean) {
  view.map.getContainer().toggleAttribute('data-underground', underground)
}
