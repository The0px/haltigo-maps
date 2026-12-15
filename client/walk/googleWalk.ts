import type { GeoJSONSource } from 'maplibre-gl'
import type { FeatureCollection, LineString } from 'geojson'
import { bearing, clamp, turnAngle } from '../../shared/geo'
import { walkReading } from '../../shared/walking'
import type { Coord } from '../../shared/types'
import { type Gaze } from '../cab/look'
import type { Map as GlMap } from 'maplibre-gl'
import { borrowMap } from '../map/guideCamera'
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
function walkingPath(path: StreetCourse['path'], offset: number): FeatureCollection<LineString> {
  const segments: [number, number, string][] = [
    [0, offset, '#8ca2bc'],
    [offset, path.total, '#165fe8'],
  ]
  return {
    type: 'FeatureCollection',
    features: segments
      .filter(([start, end]) => end > start)
      .map(([start, end, color]) => ({
        type: 'Feature',
        properties: { color },
        geometry: { type: 'LineString', coordinates: path.slice(start, end) },
      })),
  }
}
function installPath(map: GlMap, course: StreetCourse) {
  map.addSource(route, { type: 'geojson', data: walkingPath(course.path, 0) })
  for (const id of strokes) {
    const wide = id === 'walking-edge'
    map.addLayer({
      id,
      type: 'line',
      source: route,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': wide ? '#ffffff' : ['get', 'color'], 'line-width': wide ? 14 : 9 },
    })
  }
}

// Keep the next turn in view on a long street, then move closer as the
// rider approaches it. All headings are measured clockwise from north.
export function footCamera(untilTurn: number, height: number, pitch: number) {
  const proximity = clamp(1 - untilTurn / 95, 0, 1)
  return {
    pitch: clamp(pitch - 20 - 4 * proximity, 15, 67.5),
    zoom: clamp(17.65 + 1.18 * proximity + Math.log2(Math.max(260, height) / 560), 16.6, 19.5),
    padding: { left: 0, right: 0, bottom: 0, top: height * 0.41 },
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
  const borrowed = borrowMap(map, host, view)
  const { scene } = borrowed
  let placeMarkers = () => {}
  const refresh = () => placeMarkers()
  map.on('move', refresh)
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
    map.off('move', refresh)
    map.off('webglcontextlost', failed)
    borrowed.restore(() => {
      for (const id of strokes) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(route)) map.removeSource(route)
    })
  }
  function resize() {
    width = host.clientWidth
    height = host.clientHeight
    fit = ''
    if (width && height) map.resize()
  }
  try {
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
    map.fitBounds([bounds.west, bounds.south, bounds.east, bounds.north], {
      bearing: 0,
      pitch: 0,
      duration: 0,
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
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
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
      map.getSource<GeoJSONSource>(route)?.setData(walkingPath(path, ratio * path.total))
      trimmed = ratio
    }
    const camera = eyeFrame(course, offset, gaze, phone)
    const { untilTurn } = walkReading(course, offset)
    if (display === 'street') {
      map.jumpTo({
        center: camera.point,
        bearing: camera.heading,
        ...footCamera(untilTurn, height, camera.pitch),
      })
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
    placeMarkers = () => {
      puck.hidden = false
      if (!puck.hidden) {
        const p = map.project(origin ?? path.at(offset))
        puck.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0) translate(-50%,-50%)'
      }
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
    placeMarkers()
  }
  return { draw, resize, dispose: restore }
}
