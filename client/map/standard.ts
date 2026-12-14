import { language } from '../../shared/i18n'
import { useSyncExternalStore } from 'react'
import type { Map as LibreMap } from 'maplibre-gl'
import type { Map as BoxMap } from 'mapbox-gl'
import { api } from '../api'
import { isAndroid } from '../android'
import { reserveMap } from './budget'

type Local = typeof import('./localSdk')
let local: Local | undefined

// MapLibre registers the native Set and Error constructors in its worker
// serializer. Loading it before GL JS can invalidate Standard tile messages.
// Load exactly one SDK at startup and keep any fallback until the next visit.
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

type SDK = typeof import('./standardSdk').default
type Standard = { sdk: SDK; token: string; slowStart: boolean }
export type StandardView = { map: BoxMap; sdk: SDK }
const engines = new WeakMap<LibreMap, StandardView>()
const listeners = new Set<() => void>()
let current: StandardView | undefined

// One basemap per page. The walking view borrows the same WebGL canvas
// instead of paying for a second map or running two engines on a phone.
export function standardOf(map: LibreMap) {
  return engines.get(map)
}
export function guiding(map: LibreMap) {
  return engines.has(map) && map.getContainer().hasAttribute('data-guidance')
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
  return !!current && (await reserveMap(kind))
}
export async function loadStandard(): Promise<Standard | false> {
  try {
    if (
      local ||
      typeof WebGL2RenderingContext === 'undefined' ||
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    )
      return false
    const installed = isAndroid()
    let token = ''
    const allowed = await reserveMap('map', async () => {
      const reply = await api<{ token?: string }>(
        'mapbox',
        {},
        AbortSignal.timeout(installed ? 5000 : 2700),
      )
      token = reply.token ?? ''
      return token.startsWith('pk.')
    })
    if (!allowed || !navigator.onLine) return false
    // Android reads the SDK from the signed app. Slow compilation of a
    // local module is not a network failure.
    const start = performance.now()
    let timer: number | undefined
    try {
      const module = await Promise.race([
        import('./standardSdk'),
        new Promise<undefined>((resolve) => {
          timer = window.setTimeout(() => resolve(undefined), installed ? 16000 : 5200)
        }),
      ])
      const sdk = module?.default
      return sdk?.supported() && navigator.onLine && !local
        ? {
            sdk,
            token,
            slowStart:
              installed && (navigator.hardwareConcurrency <= 2 || performance.now() - start > 1800),
          }
        : false
    } finally {
      window.clearTimeout(timer)
    }
  } catch {
    return false
  }
}

// A worker can inherit the proxy's same-origin policy independently of the
// document. Mapbox checks the HTTPS origin, never the rider's URL or query.
export function standardRequest(url: string) {
  return url.startsWith('https://api.mapbox.com/')
    ? { url, referrerPolicy: 'strict-origin' as const }
    : { url }
}

export function startStandard(
  provider: Standard,
  container: HTMLElement,
  options: {
    center: [number, number]
    zoom: number
    pitch: number
    bearing: number
    minZoom: number
    locale: Record<string, string>
  },
) {
  const { sdk, token } = provider
  const map = new sdk.Map({
    ...options,
    container,
    style: 'mapbox://styles/mapbox/standard',
    accessToken: token,
    transformRequest: standardRequest,
    // Smooth roof edges on low-density screens without multiplying the
    // framebuffer cost on a high-DPI phone or a slow WebView.
    antialias: !provider.slowStart && window.devicePixelRatio < 1.5,
    projection: 'mercator',
    language: language(),
    maxPitch: 85,
    maxZoom: 24,
    renderWorldCopies: false,
    trackResize: false,
    attributionControl: false,
    logoPosition: 'bottom-left',
    maxBounds: [
      [2.24, 49.16],
      [6.79, 51.72],
    ],
    config: {
      basemap: {
        lightPreset: 'day',
        showPedestrianRoads: true,
        showRoadLabels: true,
        showTransitLabels: false,
        showPointOfInterestLabels: false,
        show3dObjects: options.pitch > 0,
        show3dBuildings: true,
        show3dTrees: true,
        show3dFacades: false,
        show3dLandmarks: true,
      },
    },
  })
  // Both renderers implement the GL JS camera, source and DOM APIs used
  // by the transit overlay. Keep provider-specific calls on the typed map.
  const metro = map as unknown as LibreMap
  const view = { map, sdk }
  engines.set(metro, view)
  map.on('remove', () => {
    if (current === view) publish()
    engines.delete(metro)
  })
  return metro
}
export function enableStandard(map: LibreMap) {
  const view = standardOf(map)
  if (view && current !== view) publish(view)
}

export function styleStandard(view: StandardView, objects: boolean, underground: boolean) {
  const { map } = view
  for (const [key, value] of Object.entries({
    lightPreset: underground ? 'night' : 'day',
    show3dObjects: !underground && objects,
    showRoadLabels: !underground,
    showPlaceLabels: !underground,
  })) {
    if (map.getConfigProperty('basemap', key) !== value) map.setConfigProperty('basemap', key, value)
  }
}
