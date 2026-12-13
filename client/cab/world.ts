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
} from 'three'
import { renderScale } from '../render'
import { clamp } from '../../shared/geo'
import { railOffset, type Rail } from '../map/railNetwork'
import { cameraView, sightDistance } from './path'
import { makeSection, sectionLength } from './track'
import { cabRoute, trackLimit } from './alignment'
import { loadScenery, neighborhood } from './scenery'
import { cabPaint } from './materials'
import { tramInterior, type Readout } from './instruments'
import { landscape } from './landscape'
import { displayGroup, type PlatformTime } from './signs'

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
  // Only the camera, the cab and the ground move. Update each static mesh once, when
  // its section enters the view, instead of walking the whole scene per frame.
  scene.matrixWorldAutoUpdate = false
  const camera = new PerspectiveCamera(60, 1, 0.12, 400)
  const fog = new Fog('#b6cdd4', 65, 320)
  scene.fog = fog
  const day = fog.color.clone(),
    night = new Color('#141522')
  const floor = new Mesh(new PlaneGeometry(1000, 1000), new MeshBasicMaterial({ color: '#94b469' }))
  floor.rotation.x = -Math.PI / 2
  const buildings = new Group()
  scene.add(floor, buildings, cab.root, terrain.mesh)
  let town: ReturnType<typeof neighborhood> | undefined
  const sections = new Map<number, { group: Group; screens?: ReturnType<typeof displayGroup> }>()
  const blocks = new Map<number, { detail: boolean; mesh: Mesh }>()
  let requested = false,
    closed = false
  let previousSection: number | undefined,
    previousEnd: number | undefined,
    previousTile: number | undefined
  let trackQueue: number[] = []
  let queue: [number, boolean][] = []
  function prepareScenery() {
    requested = true
    void loadScenery()
      .then(() => {
        if (closed) return
        town = neighborhood(rail, surfaces)
        refresh()
      })
      .catch(() => {
        if (!closed) noCity()
      })
  }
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
    cab.root.position.copy(camera.position)
    cab.root.quaternion.copy(camera.quaternion)
    cab.root.updateMatrixWorld(true)
    camera.rotateY(yaw)
    camera.rotateX(tilt)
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
    cab.show(reading, cover, yaw, tilt)
    fog.color.copy(day).lerp(night, cover)
    fog.near = 65 - 50 * cover
    fog.far = 320 - 206 * cover
    const current = Math.floor(s / sectionLength)
    const end = Math.floor(Math.min(trackLimit(rail), s + sight.prepareTrack) / sectionLength)
    if (current !== previousSection || end !== previousEnd) {
      previousSection = current
      previousEnd = end
      for (const [id, chunk] of sections)
        if (id < current - 1 || id > end) {
          dispose(chunk.group, surfaces)
          sections.delete(id)
        }
      trackQueue = []
      for (let id = current; id <= end; id++) if (!sections.has(id)) trackQueue.push(id)
      if (!sections.has(current - 1)) trackQueue.push(current - 1)
    }
    // A seek can replace every section. Draw the foreground immediately,
    // then share a small build budget between distant track and streets.
    const deadline = performance.now() + 2.5
    while (trackQueue.length) {
      const id = trackQueue[0]
      if (id > current + 1 && performance.now() >= deadline) break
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
    if (sight.prepareTown && !requested) prepareScenery()
    const tile = town?.key(eye[0], eye[2])
    if (town && sight.prepareTown && previousTile !== tile) {
      const ids = town.nearby(eye[0], eye[2])
      for (const [id, block] of blocks)
        if (!ids.has(id)) {
          dispose(block.mesh, surfaces)
          blocks.delete(id)
        }
      queue = [...ids]
        .filter(([id, detail]) => blocks.get(id)?.detail !== detail)
        .sort((a, b) => Number(a[1]) - Number(b[1]))
      previousTile = tile
    }
    // Load the nearest blocks first and spread new streets across frames.
    // Keep an old level of detail until its replacement is available.
    if (town && sight.prepareTown) {
      while (queue.length && performance.now() < deadline) {
        const [id, detail] = queue.pop()!
        const old = blocks.get(id)
        const mesh = town.build(id, detail)
        if (old) dispose(old.mesh, surfaces)
        blocks.set(id, { mesh, detail })
        buildings.add(mesh)
        mesh.updateMatrixWorld(true)
      }
    }
    const info = platformTime()
    for (const { screens } of sections.values()) screens?.refresh(info)
    renderer.render(scene, camera)
    return trackQueue.length > 0 || (sight.prepareTown && queue.length > 0)
  }
  function resize(w: number, h: number) {
    if (w === width && h === height) return
    width = w
    height = h
    ratio = 0
    if (w < 1 || h < 1) return
    camera.aspect = w / h
    camera.fov = clamp(88 - 20 * camera.aspect, 52, 85)
    camera.updateProjectionMatrix()
    cab.resize(w, h, camera.fov)
  }
  return {
    draw,
    resize,
    restore() {
      ratio = 0
      cab.restore()
    },
    dispose() {
      closed = true
      for (const chunk of sections.values()) dispose(chunk.group, surfaces)
      for (const { mesh } of blocks.values()) dispose(mesh, surfaces)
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
