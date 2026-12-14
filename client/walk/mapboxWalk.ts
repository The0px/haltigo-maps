import type { LngLatBoundsLike, Map as GLMap } from 'mapbox-gl'
import { bearing, clamp, turnAngle } from '../../shared/geo'
import { walkReading } from '../../shared/walking'
import type { Coord } from '../../shared/types'
import { type Gaze } from '../cab/look'
import { type StandardView } from '../map/standard'
import { walkView, type StreetCourse } from './course'

export type WalkMode = 'street' | 'overview' | 'follow'
export function eyeFrame(course: StreetCourse, offset: number, gaze: Gaze, phone?: number) {
  const { point, angle, look } = walkView(course, offset)
  // Stop the virtual eye short of a façade while the actual progress, ETA
  // and overview puck still reach the door. A compass always wins over a turn.
  const eye = course.door && look > 0 ? course.path.at(Math.max(0, offset - 3.4 * look)) : point
  const heading =
    course.door && look > 0 ? angle + turnAngle(angle, bearing(eye, course.door)) * look : angle
  return {
    point: eye,
    heading: (phone ?? heading) - (gaze.yaw * 180) / Math.PI,
    pitch: clamp(83 - 3 * look + (gaze.tilt * 180) / Math.PI, 28, 85),
    altitude: 1.82,
  }
}

const route = 'walking-course'
const strokes = ['walking-edge', 'walking-line'] as const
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
]

function installPath(map: GLMap, course: StreetCourse) {
  map.addSource(route, {
    type: 'geojson',
    lineMetrics: true,
    tolerance: 0,
    data: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: course.walk.path },
    },
  })
  for (const id of strokes) {
    const wide = id === 'walking-edge'
    const size = wide ? 20 : 13
    map.addLayer({
      id,
      type: 'line',
      source: route,
      slot: 'middle',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': wide ? '#f8fcff' : '#1860eb',
        'line-emissive-strength': 1,
        'line-occlusion-opacity': 0.48,
        'line-width': [
          'interpolate',
          ['exponential', 1.22],
          ['zoom'],
          13,
          wide ? 8 : 4,
          18,
          wide ? 13 : 8,
          21,
          size,
          23,
          size * 2,
        ],
        'line-trim-color': wide ? '#f9fcff' : '#95accc',
      },
    })
  }
}

// The same route, offsets and sensors drive the camera, the voice and the
// north-up overview. No additional Map instance or directions request.
export function startGuide(
  view: StandardView,
  host: HTMLElement,
  course: StreetCourse,
  sign: HTMLElement,
  puck: HTMLElement,
  ready: () => void,
  failed: () => void,
) {
  const { map, sdk } = view
  const scene = map.getContainer()
  const previous = scene.parentElement!
  const original = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    pitch: map.getPitch(),
    bearing: map.getBearing(),
    padding: map.getPadding(),
  }
  const visible = transit.filter(
    (id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none',
  )
  const config = [
    'show3dObjects',
    'lightPreset',
    'showPointOfInterestLabels',
    'showPlaceLabels',
    'showRoadLabels',
  ]
  const before = config.map((k) => [k, map.getConfigProperty('basemap', k)] as const)
  function change(name: string, value: unknown) {
    if (map.getConfigProperty('basemap', name) !== value) map.setConfigProperty('basemap', name, value)
  }
  const { path } = course
  let mode: WalkMode | undefined,
    width = 0,
    height = 0,
    trimmed = -1,
    fit = ''
  let pending = true
  let timeout: number | undefined
  const loaded = () => {
    if (!pending || !map.getSource(route) || !map.isSourceLoaded(route) || !map.areTilesLoaded()) return
    pending = false
    window.clearTimeout(timeout)
    map.off('render', loaded)
    ready()
  }
  const restore = () => {
    window.clearTimeout(timeout)
    map.off('render', loaded)
    map.off('webglcontextlost', failed)
    if (!scene.isConnected || !previous.isConnected) return
    previous.append(scene)
    if (map.getCanvas()?.isConnected) {
      map.stop()
      for (const id of strokes) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(route)) map.removeSource(route)
      for (const id of visible) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
      for (const [key, value] of before) change(key, value)
      map.resize()
      map.jumpTo(original)
    }
    scene.removeAttribute('data-guidance')
  }
  function resize() {
    width = host.clientWidth
    height = host.clientHeight
    fit = ''
    if (width && height) map.resize()
  }
  try {
    scene.setAttribute('data-guidance', '')
    host.append(scene)
    map.stop()
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
    for (const id of visible) map.setLayoutProperty(id, 'visibility', 'none')
    change('showPlaceLabels', false)
    change('lightPreset', 'day')
    change('showPointOfInterestLabels', false)
    installPath(map, course)
    resize()
    map.on('webglcontextlost', failed)
    map.on('render', loaded)
    timeout = window.setTimeout(failed, 16000)
  } catch (e) {
    restore()
    throw e
  }

  function overview(origin?: Coord, goal?: Coord) {
    const bounds = new sdk.LngLatBounds()
    for (const coord of path.coords) bounds.extend(coord)
    if (origin) bounds.extend(origin)
    if (goal) bounds.extend(goal)
    const wide = width > height && height < 600
    const vertical = Math.min(height * 0.26, 180)
    map.fitBounds(bounds as LngLatBoundsLike, {
      bearing: 0,
      pitch: 0,
      duration: 0,
      retainPadding: false,
      maxZoom: 18.5,
      padding: { left: 45, right: 45, top: wide ? 80 : vertical, bottom: wide ? 112 : vertical + 22 },
    })
  }
  function draw(
    display: WalkMode,
    offset: number,
    gaze: Gaze,
    phone?: number,
    origin?: Coord,
    goal?: Coord,
  ) {
    if (!width || !height) return
    if (mode !== display) {
      if (mode === 'follow') map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
      change('show3dObjects', display === 'street')
      change('showRoadLabels', display !== 'street')
      scene.dataset.guidance = display
      mode = display
      fit = ''
    }
    const ratio = clamp(offset / Math.max(1, path.total), 0, 1)
    if (
      Math.abs(trimmed - ratio) * path.total > 0.8 ||
      trimmed < 0 ||
      (trimmed !== ratio && (ratio === 0 || ratio === 1))
    ) {
      for (const id of strokes) map.setPaintProperty(id, 'line-trim-offset', [0, ratio])
      trimmed = ratio
    }
    const camera = eyeFrame(course, offset, gaze, phone)
    if (display === 'street') {
      const options = map.getFreeCameraOptions()
      options.position = sdk.MercatorCoordinate.fromLngLat(camera.point, camera.altitude)
      options.setPitchBearing(camera.pitch, camera.heading)
      map.setFreeCameraOptions(options)
    } else if (display === 'overview') {
      const key = 'all' + origin + goal
      if (fit !== key) {
        overview(origin, goal)
        fit = key
      }
    } else {
      const here = walkView(course, offset)
      map.jumpTo({
        center: origin ?? here.point,
        bearing: phone ?? here.angle,
        pitch: 0,
        zoom: 17.65,
        padding: { left: 0, right: 0, bottom: 0, top: height * 0.14 },
      })
    }
    puck.hidden = display === 'street'
    if (!puck.hidden) {
      const p = map.project(origin ?? path.at(offset))
      puck.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0) translate(-50%,-50%)'
    }
    const { untilTurn } = walkReading(course, offset)
    const final = offset + untilTurn >= path.total - 0.4
    const door = final && untilTurn < 14 ? course.door : undefined
    const target =
      door ?? (display === 'overview' ? (goal ?? path.at(path.total)) : path.at(offset + untilTurn))
    const ahead = Math.abs(turnAngle(camera.heading, bearing(camera.point, target))) < 86
    const p = map.project(target)
    if (door && display === 'street' && ahead && p.y > height * 0.72) p.y = height * 0.72
    const shown = display !== 'street' || (ahead && (!!door || untilTurn > 2.1) && untilTurn < 110)
    const pad = door ? 46 : 32
    sign.hidden = !shown || p.x < pad || p.x > width - pad || p.y < 65 || p.y > height - 36
    sign.toggleAttribute('data-door', !!door)
    if (!sign.hidden)
      sign.style.transform =
        'translate3d(' +
        p.x +
        'px,' +
        p.y +
        'px,0) translate(-50%,-100%) scale(' +
        clamp(1.13 - untilTurn / 135, 0.72, 1) +
        ')'
  }
  return { draw, resize, dispose: restore }
}
