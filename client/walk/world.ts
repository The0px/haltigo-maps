import {
  Fog,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { clamp } from '../../shared/geo'
import { walkReading } from '../../shared/walking'
import { landscape } from '../cab/landscape'
import { cabPaint } from '../cab/materials'
import { streamTown } from '../cab/scenery'
import { location } from '../city/space'
import { renderScale } from '../render'
import { walkView, type StreetCourse } from './course'
import { approachStreets, footClearance, routeRibbon } from './geometry'

export function walkWorld(
  canvas: HTMLCanvasElement,
  course: StreetCourse,
  sign: HTMLElement,
  refresh: () => void,
  noCity: () => void,
) {
  const { path, walk } = course
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  const camera = new PerspectiveCamera(65, 1, 0.07, 400)
  const scene = new Scene()
  scene.matrixWorldAutoUpdate = false
  scene.fog = new Fog('#c6dce1', 45, 185)
  const material = cabPaint()
  const town = streamTown(footClearance(path), material, refresh, noCity)
  const terrain = landscape()
  const ground = new Mesh(new PlaneGeometry(900, 900), new MeshBasicMaterial({ color: '#a9c689' }))
  ground.rotation.x = -Math.PI / 2
  const streets = approachStreets(walk, material)
  const ribbon = routeRibbon(path)
  scene.add(terrain.mesh, ground, streets, town.buildings, ribbon)
  const marker = new Vector3()
  let width = 0,
    height = 0,
    ratio = 0
  function resize(w: number, h: number) {
    if (w === width && h === height) return
    width = w
    height = h
    ratio = 0
    if (!w || !h) return
    camera.aspect = w / h
    camera.fov = clamp(99 - 28 * camera.aspect, 57, 90)
    camera.updateProjectionMatrix()
  }
  function draw(offset: number, quality: number, yaw: number, tilt: number, phoneHeading?: number) {
    if (!width || !height) return false
    const scale = renderScale(width, height, window.devicePixelRatio, quality)
    if (ratio !== scale) {
      renderer.setDrawingBufferSize(width, height, scale)
      ratio = scale
    }
    const { point, angle, pitch } = walkView(course, offset)
    const [x, z] = location(point)
    const compass = ((phoneHeading ?? angle) * Math.PI) / 180
    camera.position.set(x, 1.46, z)
    camera.rotation.set(tilt - ((camera.fov * Math.PI) / 180) * pitch, yaw - compass, 0, 'YXZ')
    ground.position.set(x, -0.43, z)
    ground.updateMatrixWorld()
    terrain.move(x, z)
    ribbon.material.uniforms.positionOnRoute.value = offset
    const pending = town.update(x, z, performance.now() + 2.5)
    renderer.render(scene, camera)
    // Project the junction itself. Hide it when looking away or standing on
    // it so a marker behind the camera never appears on the opposite street.
    const { untilTurn } = walkReading(course, offset)
    const [u, v] = location(path.at(offset + untilTurn))
    marker.set(u, 0.04, v).project(camera)
    const visible =
      untilTurn > 2.1 &&
      untilTurn < 95 &&
      marker.z > 0 &&
      marker.z < 1 &&
      Math.abs(marker.x) < 0.92 &&
      marker.y < 0.7 &&
      marker.y > -0.75
    sign.hidden = !visible
    if (visible) {
      const px = (width * (marker.x + 1)) / 2,
        py = (height * (1 - marker.y)) / 2
      sign.style.transform =
        'translate3d(' +
        px +
        'px,' +
        py +
        'px,0) translate(-50%,-100%) scale(' +
        clamp(1.13 - untilTurn / 135, 0.74, 1) +
        ')'
    }
    return pending
  }
  return {
    resize,
    draw,
    restore() {
      ratio = 0
    },
    dispose() {
      town.dispose()
      ground.geometry.dispose()
      ground.material.dispose()
      terrain.mesh.geometry.dispose()
      terrain.mesh.material.dispose()
      streets.geometry.dispose()
      ribbon.geometry.dispose()
      ribbon.material.dispose()
      material.map?.dispose()
      material.dispose()
      renderer.dispose()
      queueMicrotask(() => {
        if (!canvas.isConnected) renderer.forceContextLoss()
      })
    },
  }
}
