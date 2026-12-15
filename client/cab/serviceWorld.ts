import type { Map as GlMap } from 'maplibre-gl'
import {
  Color,
  CanvasTexture,
  SRGBColorSpace,
  Fog,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from 'three'
import { clamp } from '../../shared/geo'
import { hasAlignment } from '../../shared/routeShape'
import type { TripResult } from '../../shared/transit'
import { loadLocal, standardOf } from '../map/standard'
import { cityStyle } from '../map/style'
import { streetBlocks } from './streetBlocks'
import { borrowMap } from '../map/guideCamera'
import { renderScale } from '../render'
import { dispose } from './camera'
import { cabPaint } from './materials'
import { tramInterior, type Readout } from './instruments'
import type { Gaze } from './look'
import { cabDistance, type ServiceCourse } from '../../shared/serviceCourse'
import { serviceTrack, span } from './serviceTrack'

const rad = Math.PI / 180
function daylight() {
  const tile = document.createElement('canvas')
  tile.width = 2
  tile.height = 128
  const ctx = tile.getContext('2d')!
  const sky = ctx.createLinearGradient(0, 0, 0, tile.height)
  sky.addColorStop(0, '#619fda')
  sky.addColorStop(0.26, '#a4d3ee')
  sky.addColorStop(0.43, '#e0ebee')
  sky.addColorStop(1, '#e0ebee')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, tile.width, tile.height)
  const texture = new CanvasTexture(tile)
  texture.colorSpace = SRGBColorSpace
  return texture
}

// A driver's eye needs a ground-level camera. Keep the Google map intact
// and use OpenFreeMap footprints for the local cab, just like the offline
// renderer. Only the visible neighbourhood is built, never Google tiles.
async function cabPlan(host: HTMLElement, signal: AbortSignal, center: [number, number]) {
  const sdk = await loadLocal()
  if (signal.aborted) return
  const container = document.createElement('div')
  container.className = 'map-scene'
  container.setAttribute('aria-hidden', 'true')
  host.append(container)
  try {
    const map = new sdk.Map({
      container,
      center,
      zoom: 15.5,
      pixelRatio: 1,
      style: cityStyle(),
      trackResize: false,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      renderWorldCopies: false,
    })
    return await new Promise<GlMap | undefined>((resolve) => {
      let closed = false
      const end = () => {
        if (closed) return
        closed = true
        clearTimeout(deadline)
        signal.removeEventListener('abort', end)
        map.remove()
        container.remove()
        resolve(undefined)
      }
      const deadline = window.setTimeout(end, 9000)
      signal.addEventListener('abort', end, { once: true })
      map.once('load', () => {
        if (closed) return
        clearTimeout(deadline)
        if (map.getLayer('buildings')) map.setLayoutProperty('buildings', 'visibility', 'none')
        resolve(map)
      })
    })
  } catch {
    container.remove()
    return
  }
}
function background(map: GlMap | undefined, host: HTMLElement) {
  if (!map || standardOf(map)) return
  let view: ReturnType<typeof borrowMap> | undefined
  try {
    view = borrowMap(map, host)
    view.layer('buildings', 'none')
    map.resize()
    return view
  } catch {
    view?.restore()
  }
}

export function serviceWorld(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  map: GlMap | undefined,
  trip: TripResult,
  course: ServiceCourse,
  tunnels: boolean,
  refresh: () => void,
  simplified: (value: boolean) => void,
) {
  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
  })
  const surfaces = cabPaint()
  const cab = tramInterior(renderer, surfaces, course.vehicle)
  const scene = new Scene()
  const interior = new Scene()
  interior.add(cab.root)
  const head = new PerspectiveCamera(66, 1, 0.034, 24)
  const camera = new PerspectiveCamera(60, 1, 0.1, 157)
  const sky = new Color('#e0ebee')
  const horizon = daylight()
  const night = new Color('#242934')
  const fog = new Fog(sky, 77, 164)
  scene.fog = fog
  const ground = new Mesh(
    new PlaneGeometry(400, 400),
    new MeshBasicMaterial({ color: course.vehicle.kind === 'train' ? '#9ab079' : '#c3bdb3' }),
  )
  ground.rotation.x = -Math.PI * 0.5
  ground.position.y = -0.45
  scene.add(ground)
  const abort = new AbortController()
  let view = background(hasAlignment(trip) ? map : undefined, host)
  let streets = view ? map : undefined
  let aligned = true
  // Many GTFS stops have a long dwell. The UI can keep its clock ticking
  // without drawing the same 3D frame while the driver and vehicle are still.
  let dirty = true
  const invalidate = () => {
    dirty = true
    refresh()
  }
  let last: { s: number; yaw: number; tilt: number; readout: Readout; dark: boolean } | undefined
  let town = streets ? streetBlocks(streets, scene, course, surfaces, invalidate) : undefined
  let track = serviceTrack(course, trip, tunnels, !town, true)
  if (map && standardOf(map) && hasAlignment(trip)) {
    void cabPlan(host, abort.signal, trip.calls[course.first].stop.coord)
      .then((plan) => {
        if (!plan || abort.signal.aborted) return
        streets = plan
        town = streetBlocks(plan, scene, course, surfaces, invalidate)
        reset()
        track = serviceTrack(course, trip, tunnels, false, true)
        backdrop()
        invalidate()
      })
      .catch(() => abort.abort())
  }
  let leg = course.direction(course.stops[course.first])
  const chunks = new Map<number, ReturnType<typeof track.section>>()
  function reset() {
    for (const chunk of chunks.values()) dispose(chunk.group, surfaces)
    chunks.clear()
  }
  function backdrop() {
    simplified(!town || !aligned)
    camera.fov = clamp(74 - 14 * camera.aspect, 49, 67)
    camera.updateProjectionMatrix()
  }
  let width = 0,
    height = 0,
    ratio = 0
  function resize(w: number, h: number) {
    if (w < 1 || h < 1 || (width === w && height === h)) return
    width = w
    height = h
    ratio = 0
    dirty = true
    camera.aspect = head.aspect = w / h
    head.fov = clamp(88 - 20 * head.aspect, 52, 85)
    head.updateProjectionMatrix()
    backdrop()
    cab.resize(w, h, head.fov)
    streets?.resize()
  }
  function draw(s: number, info: Readout, quality: number, gaze: Gaze) {
    if (!width || !height) return false
    const scale = renderScale(width, height, window.devicePixelRatio, quality, {
      pixels: 1760000,
      maxRatio: 1.75,
      minRatio: 0.8,
    })
    if (
      !dirty &&
      ratio === scale &&
      last &&
      s === last.s &&
      last.yaw === gaze.yaw &&
      last.tilt === gaze.tilt &&
      info.range === last.readout.range &&
      info.station === last.readout.station &&
      info.line === last.readout.line &&
      info.label === last.readout.label
    )
      return last.dark
    dirty = false
    if (ratio !== scale) {
      renderer.setDrawingBufferSize(width, height, scale)
      ratio = scale
    }
    const currentLeg = course.direction(s)
    if (leg !== currentLeg) {
      reset()
      leg = currentLeg
    }
    const eye = course.centerline(s, leg)
    const heading = course.lookAhead(s) - gaze.yaw / rad
    const pitch = clamp(84 + gaze.tilt / rad, 28, 85)
    const matched = course.aligned(s)
    if (aligned !== matched) {
      aligned = matched

      backdrop()
    }
    const underground = track.dark(s)
    const look = Math.cos(gaze.yaw) < 0 ? -1 : 1
    const inside = underground && [18, 42, 69, 96, 123, 150].every((d) => track.dark(s + d * look))
    // Hide the ground behind the far clipping plane, keeping the light
    // of a real portal visible. Pause the base GL map when fully enclosed.
    scene.background = inside ? night : horizon
    const id = Math.floor(s / span)
    camera.position.set(0, course.height, 0)
    camera.rotation.set((pitch - 90) * rad, -heading * rad, 0, 'YXZ')
    head.rotation.set(gaze.tilt, gaze.yaw, 0, 'YXZ')
    if (town) {
      try {
        town.move(eye, s, width, height, inside || !aligned)
      } catch {
        town.dispose()
        town = undefined
        streets = undefined
        view?.restore()
        view = undefined
        abort.abort()
        reset()
        track = serviceTrack(course, trip, tunnels, true, true)
        backdrop()
      }
    }
    for (const [key, chunk] of chunks) {
      if (Math.abs(key - id) > 3) {
        dispose(chunk.group, surfaces)
        chunks.delete(key)
      }
    }
    // Always draw the immediate line. Spread distant sections over frames.
    const start = performance.now()
    for (const delta of [0, 1, -1, 2, -2, 3, -3]) {
      const key = id + delta
      if (chunks.has(key)) continue
      if (Math.abs(delta) > 1 && performance.now() - start > 3) {
        invalidate()
        break
      }
      const chunk = track.section(key, surfaces, leg)
      chunks.set(key, chunk)
      scene.add(chunk.group)
    }
    for (const { group, anchor } of chunks.values()) {
      const { east, south } = cabDistance(eye, anchor)
      group.position.set(east, 0, south)
    }
    fog.color.copy(underground ? night : sky)
    fog.near = underground ? 43 : 91
    fog.far = underground ? 135 : 157
    cab.show(info, underground ? 1 : 0)
    renderer.render(scene, camera)
    renderer.autoClear = false
    try {
      // Rails, station signs and buildings may never cover the driver's desk.
      renderer.clearDepth()
      renderer.render(interior, head)
    } finally {
      renderer.autoClear = true
    }
    last = { s, yaw: gaze.yaw, tilt: gaze.tilt, readout: info, dark: underground }
    return underground
  }
  return {
    draw,
    resize,
    restore() {
      dirty = true
      cab.restore()
    },
    dispose() {
      try {
        town?.dispose()
        view?.restore()
      } finally {
        abort.abort()
        reset()
        horizon.dispose()
        dispose(ground, surfaces)
        dispose(cab.root, surfaces)
        surfaces.map?.dispose()
        surfaces.dispose()
        renderer.dispose()
      }
    },
  }
}
