/// <reference types="google.maps" />
import './frame.css'
import { interpolateView, lens, Ground, zeroEdges, target, type Lens, type Camera } from './camera'
import {
  frameEvent,
  androidMapOrigin,
  androidAppOrigin,
  type Request,
  type Update,
  type Start,
} from './channel'
import { transitBounds } from '../../shared/geo'
import { placeList } from './placeSearch'

const root = document.querySelector<HTMLElement>('#google')!
type Report = (data: Update) => void
type GoogleWindow = Window & { haltigoGoogleReady?: () => void; gm_authFailure?: () => void }

function load(init: Start, failed: () => void) {
  return new Promise<void>((resolve, reject) => {
    const callbacks = window as GoogleWindow
    const script = document.createElement('script')
    callbacks.gm_authFailure = failed
    callbacks.haltigoGoogleReady = () => {
      delete callbacks.haltigoGoogleReady
      resolve()
    }
    script.async = true
    script.onerror = () => reject(new Error('SDK'))
    const params = new URLSearchParams({
      key: init.key,
      loading: 'async',
      v: 'weekly',
      language: init.language,
      region: 'BE',
      auth_referrer_policy: 'origin',
      callback: 'haltigoGoogleReady',
    })
    script.src = 'https://maps.googleapis.com/maps/api/js?' + params
    document.head.append(script)
  })
}
const center = ([lng, lat]: [number, number]) => ({ lng, lat })
function options(v: Camera): google.maps.CameraOptions {
  return { center: center(v.center), heading: v.bearing, tilt: v.pitch, zoom: v.zoom + 1 }
}
async function mapFrame(start: Camera, report: Report) {
  const { Map, RenderingType, OverlayView, TrafficLayer } = (await google.maps.importLibrary(
    'maps',
  )) as google.maps.MapsLibrary
  const map = new Map(root, {
    ...options(start),
    renderingType: RenderingType.VECTOR,
    // Public vector style. Haltigo supplies its own interactive stops.
    mapId: 'fccf2e8ea3c60937fe34ccba',
    mapTypeId: 'roadmap',
    isFractionalZoomEnabled: true,
    tiltInteractionEnabled: true,
    headingInteractionEnabled: true,
    clickableIcons: false,
    disableDefaultUI: true,
    gestureHandling: 'greedy',
    keyboardShortcuts: true,
    minZoom: 8,
    maxZoom: 22,
    restriction: { latLngBounds: transitBounds, strictBounds: true },
  })
  let animation: number | undefined
  let measuring: number | undefined
  let measured: Lens | undefined
  let traffic: google.maps.TrafficLayer | undefined
  const direct = window.frameElement
  let attached = false
  const current = (): Camera => {
    const p = map.getCenter()
    return {
      center: p ? [p.lng(), p.lat()] : start.center,
      zoom: (map.getZoom() ?? start.zoom + 1) - 1,
      pitch: map.getTilt() ?? 0,
      bearing: map.getHeading() ?? 0,
    }
  }
  const overlay = new OverlayView()
  const measure = () => {
    if (measuring != null) cancelAnimationFrame(measuring)
    measuring = undefined
    const width = root.clientWidth,
      height = root.clientHeight
    if (!width || !height || !attached) return
    const projection = overlay.getProjection()
    if (!projection) return
    const frame = (measured = lens(current(), width, height, (x, y) => {
      const p = projection.fromContainerPixelToLatLng(new google.maps.Point(x, y))
      return p ? [p.lng(), p.lat()] : undefined
    }))
    // Render the transit layers in this map frame, before the next paint.
    // The isolated Android frame uses its private port.
    // A tab can outlive a deployment. Older app shells only listen on
    // the port. Require a synchronous acknowledgment before skipping it.
    if (
      direct &&
      !direct.dispatchEvent(new CustomEvent(frameEvent, { detail: frame, cancelable: true }))
    )
      return
    report({ type: 'frame', frame })
  }
  const schedule = () => {
    if (measuring == null) measuring = requestAnimationFrame(measure)
  }
  overlay.onAdd = () => {
    attached = true
  }
  overlay.draw = measure
  overlay.onRemove = () => {
    attached = false
  }
  overlay.setMap(map)
  const stop = () => {
    if (animation != null) cancelAnimationFrame(animation)
    animation = undefined
  }
  let lastZoom = -Infinity
  const userMove = (gesture: 'drag' | 'zoom') => {
    stop()
    report({ type: 'touch', gesture })
  }
  const zoom = () => {
    lastZoom = performance.now()
    userMove('zoom')
  }
  map.addListener('dragstart', () => {
    if (performance.now() - lastZoom > 240) userMove('drag')
  })
  // A new one-finger drag can immediately follow a pinch or a wheel zoom.
  // Reserve the grace interval for the tail of the same gesture only.
  root.addEventListener(
    'pointerdown',
    (ev) => {
      if (ev.isPrimary) lastZoom = -Infinity
    },
    { passive: true, capture: true },
  )
  map.addListener('dblclick', zoom)
  root.addEventListener('wheel', zoom, { passive: true, capture: true })
  const pinch = (ev: TouchEvent) => {
    if (ev.touches.length > 1) zoom()
  }
  root.addEventListener('touchstart', pinch, { passive: true, capture: true })
  root.addEventListener('touchmove', pinch, { passive: true, capture: true })
  root.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) userMove('drag')
    if (['+', '-', '='].includes(e.key)) zoom()
  })
  map.addListener('click', (e: google.maps.MapMouseEvent) => {
    if (e.latLng) report({ type: 'tap', point: [e.latLng.lng(), e.latLng.lat()] })
  })
  map.addListener('idle', () => {
    schedule()
    if (animation == null) report({ type: 'idle' })
  })
  map.addListener('tilesloaded', () => {
    schedule()
    report({ type: 'tiles' })
  })
  for (const name of ['bounds_changed', 'tilt_changed', 'heading_changed', 'renderingtype_changed'])
    map.addListener(name, schedule)
  root.addEventListener('webglcontextlost', () => report({ type: 'unavailable' }), true)
  const resize = new ResizeObserver(() => {
    google.maps.event.trigger(map, 'resize')
    schedule()
  })
  resize.observe(root)
  function move(view: Camera, ms: number, pivot?: [number, number]) {
    stop()
    if (!ms || document.hidden) {
      map.moveCamera(options(view))
      schedule()
      return
    }
    const from = measured ?? lens(current(), root.clientWidth, root.clientHeight)
    const begin = performance.now()
    function step(time: number) {
      const t = Math.max(0, Math.min(1, (time - begin) / ms))
      if (t >= 1) animation = undefined
      map.moveCamera(options(interpolateView(from, view, t, pivot)))
      if (t < 1) animation = requestAnimationFrame(step)
      else report({ type: 'idle' })
    }
    animation = requestAnimationFrame(step)
  }
  report({ type: 'ready' })
  return (data: Request) => {
    if (data.type === 'stop') stop()
    if (data.type === 'resize') {
      google.maps.event.trigger(map, 'resize')
      schedule()
    }
    if (data.type === 'camera') move(data.view, data.duration, data.pivot)
    if (data.type === 'follow' && measured && animation == null && performance.now() - lastZoom > 180) {
      const offset = new Ground(measured)
      const point = offset.project(data.center)
      if (
        Math.hypot(
          point.x - measured.width / 2 - data.offset[0],
          point.y - measured.height / 2 - data.offset[1],
        ) > 0.16
      ) {
        const next = target(measured, { center: data.center, offset: data.offset }, zeroEdges)
        map.moveCamera({ center: center(next.center) })
      }
    }
    if (data.type === 'traffic') {
      if (data.active) traffic ??= new TrafficLayer()
      traffic?.setMap(data.active ? map : null)
    }
    if (data.type === 'guidance')
      map.setOptions({
        gestureHandling: data.active ? 'none' : 'greedy',
        keyboardShortcuts: !data.active,
      })
  }
}
async function searchFrame(initial: string, report: Report) {
  const places = (await google.maps.importLibrary('places')) as google.maps.PlacesLibrary
  let observer: ResizeObserver | undefined
  function lookup(query: string, id: number) {
    observer?.disconnect()
    const list = placeList(places, query)
    list.addEventListener('gmp-error', () => report({ type: 'results', id, height: 0 }))
    list.addEventListener('gmp-select', (e) => {
      const p = e.place.location
      if (p) report({ type: 'place', id, point: [p.lng(), p.lat()] })
    })
    list.addEventListener('gmp-load', () => {
      if (!list.isConnected) return
      const size = () =>
        report({
          type: 'results',
          id,
          height: list.places.length
            ? Math.min(350, Math.max(128, Math.ceil(list.scrollHeight) + 4))
            : 0,
        })
      size()
      observer = new ResizeObserver(size)
      observer.observe(list)
    })
    root.replaceChildren(list)
  }
  lookup(initial, 0)
  report({ type: 'ready' })
  return (data: Request) => {
    if (data.type === 'search') lookup(data.query, data.id)
  }
}
function open(event: MessageEvent<Start>) {
  const parentOrigin = location.origin === androidMapOrigin ? androidAppOrigin : location.origin
  if (
    parent === window ||
    event.source !== parent ||
    event.origin !== parentOrigin ||
    event.ports.length !== 1
  )
    return
  const init = event.data
  if (
    !init ||
    !['map', 'search'].includes(init.kind) ||
    !/^AIza[\w-]{35}$/.test(init.key) ||
    !['fr', 'nl', 'de', 'en'].includes(init.language)
  )
    return
  window.removeEventListener('message', open)
  document.documentElement.lang = init.language
  document.documentElement.dataset.view = init.kind
  const port = event.ports[0]
  const report: Report = (update) => port.postMessage(update)
  const failed = () => report({ type: 'unavailable' })
  void load(init, failed)
    .then(() => (init.kind === 'map' ? mapFrame(init.camera, report) : searchFrame(init.query, report)))
    .then((handle) => {
      port.onmessage = (e: MessageEvent<Request>) => handle(e.data)
    })
    .catch(failed)
}
window.addEventListener('message', open)
