import {
  CanvasTexture,
  Color,
  Fog,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three'
import { color } from '../../shared/metro'
import { clamp } from '../../shared/geo'
import { underground, type Rail } from '../map/railNetwork'
import { cameraView, point } from './path'
import { makeSection, sectionLength, type Board } from './track'
import { loadScenery, neighborhood } from './scenery'
import { paint } from './batch'

function stationMaterial(line: string, title: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 192
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#13233b'
  ctx.fillRect(0, 0, canvas.width, 192)
  ctx.fillStyle = color(line)
  ctx.fillRect(0, 0, 206, 192)
  ctx.fillStyle = '#ffcb24'
  ctx.fillRect(206, 180, 818, 12)
  ctx.fillStyle = line === 'M3' ? '#11223d' : '#fff'
  ctx.font = '800 95px Inter, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(line, 103, 129, 174)
  ctx.fillStyle = '#fff'
  ctx.font = '700 92px Inter, sans-serif'
  ctx.fillText(title, 614, 122, 770)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return new MeshBasicMaterial({ map: texture })
}
function stationBoard(spec: Board, material: MeshBasicMaterial) {
  const { at, x, y, width, turn } = spec
  const mesh = new Mesh(new PlaneGeometry(width, (width * 192) / 1024), material)
  mesh.position.set(...point(at, x, y, -0.078))
  mesh.rotation.y = -Math.atan2(at.sin, at.cos) + turn
  return mesh
}

function dispose(group: Group | Mesh) {
  group.removeFromParent()
  const cleaned = new Set<MeshBasicMaterial>()
  group.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose()
      if (object.material !== paint && !cleaned.has(object.material)) {
        cleaned.add(object.material)
        object.material.map?.dispose()
        object.material.dispose()
      }
    }
  })
}

export function cabWorld(
  canvas: HTMLCanvasElement,
  rail: Rail,
  stations: string[],
  refresh: () => void,
  noCity: () => void,
) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(60, 1, 0.12, 520)
  const fog = new Fog('#d3dedf', 65, 320)
  scene.fog = fog
  const day = new Color('#d3dedf'),
    night = new Color('#121d32')
  const floor = new Mesh(new PlaneGeometry(1000, 1000), new MeshBasicMaterial({ color: '#adb789' }))
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)
  const town = neighborhood(rail)
  const sections = new Map<number, Group>()
  const blocks = new Map<number, { detail: boolean; mesh: Mesh }>()
  let cityReady = false,
    closed = false
  let previousSection: number | undefined, previousTile: number | undefined
  void loadScenery()
    .then(() => {
      if (closed) return
      cityReady = true
      refresh()
    })
    .catch(() => {
      if (!closed) noCity()
    })
  function draw(s: number) {
    const { camera: eye, target } = cameraView(rail, s)
    camera.position.set(...eye)
    camera.lookAt(...target)
    floor.position.set(eye[0], -0.43, eye[2])
    const inTunnel = underground(rail, s)
    const exit = inTunnel ? rail.tunnels?.find(([a, b]) => s >= a && s <= b)?.[1] : undefined
    const cover = exit == null ? 0 : clamp((exit - s - 16) / 55, 0, 1)
    fog.color.copy(day).lerp(night, cover)
    fog.near = 65 - 50 * cover
    fog.far = 320 - 206 * cover
    const current = Math.floor(s / sectionLength)
    if (current !== previousSection) {
      previousSection = current
      for (const [id, chunk] of sections)
        if (id < current - 1 || id > current + 5) {
          dispose(chunk)
          sections.delete(id)
        }
      for (let id = current - 1; id <= current + 5; id++) {
        if (sections.has(id)) continue
        const part = new Group()
        const { mesh, boards } = makeSection(rail, id)
        part.add(mesh)
        const names = new Map<number, MeshBasicMaterial>()
        for (const board of boards) {
          let material = names.get(board.index)
          if (!material) {
            material = stationMaterial(rail.line, stations[board.index])
            names.set(board.index, material)
          }
          part.add(stationBoard(board, material))
        }
        sections.set(id, part)
        scene.add(part)
      }
    }
    const tile = town.key(eye[0], eye[2])
    const occluded = exit != null && exit - s > 150
    if (cityReady && previousTile !== tile && !occluded) {
      const ids = town.nearby(eye[0], eye[2])
      for (const [id, block] of blocks)
        if (ids.get(id) !== block.detail) {
          dispose(block.mesh)
          blocks.delete(id)
        }
      for (const [id, detail] of ids) {
        if (blocks.has(id)) continue
        const mesh = town.build(id, detail)
        blocks.set(id, { mesh, detail })
        scene.add(mesh)
      }
      previousTile = tile
    }
    for (const { mesh } of blocks.values()) mesh.visible = !occluded
    renderer.render(scene, camera)
  }
  function resize(w: number, h: number) {
    if (w < 1 || h < 1) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(2300000 / (w * h))))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.fov = clamp(77 - 16 * camera.aspect, 49, 73)
    camera.updateProjectionMatrix()
  }
  return {
    draw,
    resize,
    dispose() {
      closed = true
      for (const chunk of sections.values()) dispose(chunk)
      for (const { mesh } of blocks.values()) dispose(mesh)
      dispose(floor)
      paint.dispose()
      renderer.dispose()
      // React can immediately reuse this canvas after a timetable update.
      queueMicrotask(() => {
        if (!canvas.isConnected) renderer.forceContextLoss()
      })
    },
  }
}
