import {
  Fog,
  Frustum,
  Matrix4,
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

export const mobileWalkBudget = { pixels: 780000, maxRatio: 1.5, minRatio: 0.75 }
const visibleRange = 185
export const walkFov = (aspect: number) => clamp(99 - 28 * aspect, 57, 90)
const landscapeFactor = (aspect: number) => clamp(aspect - 1, 0, 1)

// Keep the bottom of the view in front of the walker's feet. A touch drag
// may tilt the camera, but raising the phone never pitches it into the road.
export function positionWalker(
  camera: PerspectiveCamera,
  course: StreetCourse,
  offset: number,
  yaw: number,
  tilt: number,
  phoneHeading?: number,
) {
  const { point, angle, look } = walkView(course, offset)
  // On a wide screen, leave space above the entrance for the turn banner.
  const pitch = 0.14 - (0.125 + 0.105 * landscapeFactor(camera.aspect)) * look
  const [x, z] = location(point)
  const heading = ((phoneHeading ?? angle) * Math.PI) / 180
  const fov = (camera.fov * Math.PI) / 180
  const limit = Math.PI / 2 - fov / 2 - 0.06
  camera.position.set(x, 1.46, z)
  camera.rotation.set(clamp(tilt - fov * pitch, -limit, limit), yaw - heading, 0, 'YXZ')
  camera.updateMatrixWorld()
}

export function walkWorld(
  canvas: HTMLCanvasElement,
  course: StreetCourse,
  sign: HTMLElement,
  refresh: () => void,
  noCity: () => void,
) {
  const { path, walk } = course
  const mobile = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches
  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: !mobile || window.devicePixelRatio < 1.5,
  })
  const camera = new PerspectiveCamera(65, 1, 0.28, 400)
  const frustum = new Frustum(),
    projection = new Matrix4()
  const scene = new Scene()
  scene.matrixWorldAutoUpdate = false
  scene.fog = new Fog('#c6dce1', 45, visibleRange)
  const material = cabPaint()
  if (mobile && material.map) material.map.anisotropy = 1
  const town = streamTown(footClearance(path), material, refresh, noCity)
  const terrain = landscape(mobile)
  const ground = new Mesh(new PlaneGeometry(900, 900), new MeshBasicMaterial({ color: '#a9c689' }))
  ground.rotation.x = -Math.PI / 2
  const streets = approachStreets(walk, material)
  const ribbon = routeRibbon(path)
  // Fill the depth buffer with the route before shading pavement behind it.
  ribbon.renderOrder = -1
  ground.renderOrder = 1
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
    camera.fov = walkFov(camera.aspect)
    camera.updateProjectionMatrix()
  }
  function draw(offset: number, quality: number, yaw: number, tilt: number, phoneHeading?: number) {
    if (!width || !height) return false
    const scale = renderScale(
      width,
      height,
      window.devicePixelRatio,
      quality,
      mobile ? mobileWalkBudget : undefined,
    )
    if (ratio !== scale) {
      renderer.setDrawingBufferSize(width, height, scale)
      ratio = scale
    }
    positionWalker(camera, course, offset, yaw, tilt, phoneHeading)
    const { x, z } = camera.position
    ground.position.set(x, -0.43, z)
    ground.updateMatrixWorld()
    terrain.move(x, z)
    ribbon.material.uniforms.positionOnRoute.value = offset
    const pending = town.update(x, z, performance.now() + 2.5)
    // Keep the previous frame when seeking across town. A blank field
    // between two street scenes makes the route look as if it disappeared.
    if (!town.ready) return pending
    // Blocks use world coordinates and never move. Their boxes are much
    // tighter than spheres for long streets, especially in portrait mode.
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    for (const block of town.buildings.children) {
      if (!(block instanceof Mesh)) continue
      if (!block.geometry.boundingBox) block.geometry.computeBoundingBox()
      const bounds = block.geometry.boundingBox
      block.visible =
        !bounds.isEmpty() &&
        frustum.intersectsBox(bounds) &&
        bounds.distanceToPoint(camera.position) <= visibleRange
    }
    renderer.render(scene, camera)
    // Project the junction itself. Hide it when looking away or standing on
    // it so a marker behind the camera never appears on the opposite street.
    const { untilTurn } = walkReading(course, offset)
    const door =
      path.total - offset < 14 && offset + untilTurn >= path.total - 0.4 ? course.door : undefined
    sign.toggleAttribute('data-door', !!door)
    const [u, v] = location(door ?? path.at(offset + untilTurn))
    const heightOnDoor = door ? 0.84 * landscapeFactor(camera.aspect) : 0
    marker.set(u, 0.04 + heightOnDoor, v).project(camera)
    const visible =
      (!!door || untilTurn > 2.1) &&
      untilTurn < 95 &&
      marker.z > 0 &&
      marker.z < 1 &&
      Math.abs(marker.x) < 0.92 &&
      marker.y < 0.7 &&
      marker.y > -0.75
    if (sign.hidden === visible) sign.hidden = !visible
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
    get ready() {
      return town.ready
    },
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
