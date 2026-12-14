import {
  Color,
  Fog,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
  Vector3,
} from 'three'
import { renderScale } from '../render'
import { clamp } from '../../shared/geo'
import { railOffset, type Rail } from '../map/railNetwork'
import { cameraView, sightDistance } from './path'
import { makeSection, sectionLength } from './track'
import { cabRoute, trackLimit } from './alignment'
import { streamTown } from './scenery'
import { cabPaint } from './materials'
import { tramInterior, type Readout } from './instruments'
import { landscape } from './landscape'
import { displayGroup, type PlatformTime } from './signs'

const up = new Vector3(0, 1, 0)

// Turning around the pitched sightline banks the horizon at the side
// windows. Pan around gravity, then tilt around the new right axis.
export function orientCamera(camera: PerspectiveCamera, yaw: number, tilt: number) {
  camera.rotateOnWorldAxis(up, yaw)
  camera.rotateX(tilt)
}

function dispose(group: Group | Mesh, surfaces: MeshBasicMaterial) {
  group.removeFromParent()
  const cleaned = new Set<MeshBasicMaterial>()
  group.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose()
      if (object.material !== surfaces && !cleaned.has(object.material)) {
        cleaned.add(object.material)
        if (object.material.map !== surfaces.map) object.material.map?.dispose()
        object.material.dispose()
      }
    }
  })
}

export function cabWorld(
  canvas: HTMLCanvasElement,
  route: Rail,
  platformTime: () => PlatformTime,
  preview: boolean,
  refresh: () => void,
  noCity: () => void,
) {
  const rail = cabRoute(route)
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new Scene()
  const surfaces = cabPaint()
  const cab = tramInterior(renderer, surfaces)
  const terrain = landscape()
  // Keep the millimetre details of the desk close to the origin, even
  // several kilometres from Charleroi. A quay or a wall on the inside of a
  // bend must never draw over the panels. The windows remain real openings.
  const interior = new Scene()
  interior.add(cab.root)
  interior.matrixWorldAutoUpdate = false
  const head = new PerspectiveCamera(60, 1, 0.08, 26)
  scene.matrixWorldAutoUpdate = false
  const camera = new PerspectiveCamera(60, 1, 0.65, 400)
  const fog = new Fog('#b6cdd4', 65, 320)
  scene.fog = fog
  const day = fog.color.clone(),
    night = new Color('#141522')
  const floor = new Mesh(new PlaneGeometry(1000, 1000), new MeshBasicMaterial({ color: '#94b469' }))
  floor.rotation.x = -Math.PI / 2
  const town = streamTown(rail, surfaces, refresh, noCity)
  const { buildings } = town
  scene.add(floor, buildings, terrain.mesh)
  const sections = new Map<number, { group: Group; screens?: ReturnType<typeof displayGroup> }>()
  let previousSection: number | undefined, previousEnd: number | undefined
  let trackQueue: number[] = []
  let width = 0,
    height = 0,
    ratio = 0
  function draw(progress: number, quality: number, reading: Readout, yaw = 0, tilt = 0) {
    if (!width || !height) return false
    const s = rail === route ? progress : railOffset(rail, progress)
    const scale = renderScale(width, height, window.devicePixelRatio, quality)
    if (ratio !== scale) {
      renderer.setDrawingBufferSize(width, height, scale)
      ratio = scale
    }
    const { camera: eye, target } = cameraView(rail, s)
    camera.position.set(...eye)
    camera.lookAt(...target)
    head.rotation.set(tilt, yaw, 0, 'YXZ')
    orientCamera(camera, yaw, tilt)
    const portal = rail.tunnels?.find(([a, b]) => s >= a && s <= b)?.[1]
    const exit = portal === rail.path.total ? Infinity : portal
    const sight = sightDistance(exit == null ? undefined : exit - s)
    if (camera.far !== sight.far) {
      camera.far = sight.far
      camera.updateProjectionMatrix()
    }
    scene.background = sight.enclosed ? night : null
    floor.visible = buildings.visible = terrain.mesh.visible = !sight.enclosed
    if (floor.visible) {
      terrain.move(eye[0], eye[2])
      floor.position.set(eye[0], -0.43, eye[2])
      floor.updateMatrixWorld()
    }
    const cover = exit == null ? 0 : clamp((exit - s - 16) / 55, 0, 1)
    cab.show(reading, cover)
    fog.color.copy(day).lerp(night, cover)
    fog.near = 65 - 50 * cover
    fog.far = 320 - 206 * cover
    const current = Math.floor(s / sectionLength)
    const end = Math.floor(Math.min(trackLimit(rail), s + sight.prepareTrack) / sectionLength)
    if (current !== previousSection || end !== previousEnd) {
      previousSection = current
      previousEnd = end
      for (const [id, chunk] of sections)
        if (id < current - 2 || id > end) {
          dispose(chunk.group, surfaces)
          sections.delete(id)
        }
      trackQueue = []
      // The centre of a hall may be in the previous section. Load the
      // foreground on both sides before scheduling distant scenery.
      for (const id of [current, current - 1, current + 1, current - 2])
        if (id <= end && !sections.has(id)) trackQueue.push(id)
      for (let id = current + 2; id <= end; id++) if (!sections.has(id)) trackQueue.push(id)
    }
    // A seek can replace every section. Draw the foreground immediately,
    // then share a small build budget between distant track and streets.
    const deadline = performance.now() + 2.5
    while (trackQueue.length) {
      const id = trackQueue[0]
      if (Math.abs(id - current) > 1 && performance.now() >= deadline) break
      trackQueue.shift()
      const part = new Group()
      const { mesh, boards } = makeSection(rail, id, surfaces)
      part.add(mesh)
      const screens = boards.length ? displayGroup(boards, platformTime(), preview) : undefined
      if (screens) part.add(...screens.meshes)
      sections.set(id, { group: part, screens })
      scene.add(part)
      part.updateMatrixWorld(true)
    }
    const pendingTown = sight.prepareTown && town.update(eye[0], eye[2], deadline)
    const info = platformTime()
    for (const { screens } of sections.values()) screens?.refresh(info)
    renderer.render(scene, camera)
    renderer.autoClear = false
    try {
      renderer.clearDepth()
      renderer.render(interior, head)
    } finally {
      renderer.autoClear = true
    }
    return trackQueue.length > 0 || pendingTown
  }
  function resize(w: number, h: number) {
    if (w === width && h === height) return
    width = w
    height = h
    ratio = 0
    if (w < 1 || h < 1) return
    camera.aspect = head.aspect = w / h
    camera.fov = head.fov = clamp(88 - 20 * camera.aspect, 52, 85)
    camera.updateProjectionMatrix()
    head.updateProjectionMatrix()
    cab.resize(w, h, camera.fov)
    interior.updateMatrixWorld(true)
  }
  return {
    draw,
    resize,
    restore() {
      ratio = 0
      cab.restore()
    },
    dispose() {
      town.dispose()
      for (const chunk of sections.values()) dispose(chunk.group, surfaces)
      dispose(floor, surfaces)
      dispose(cab.root, surfaces)
      terrain.mesh.geometry.dispose()
      terrain.mesh.material.dispose()
      surfaces.map?.dispose()
      surfaces.dispose()
      renderer.dispose()
      // React can immediately reuse this canvas after a timetable update.
      queueMicrotask(() => {
        if (!canvas.isConnected) renderer.forceContextLoss()
      })
    },
  }
}
