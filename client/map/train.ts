import {
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Camera,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  MercatorCoordinate,
  type Map as GlMap,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
} from 'maplibre-gl'
import type { Train } from '../../shared/metro'
import type { Coord } from '../../shared/types'
import { clamp, distance, mix } from '../../shared/geo'

function tramGeometry() {
  const parts: BufferGeometry[] = []
  const yellow = '#ffbc00',
    sun = '#ffd22c',
    black = '#172032',
    window = '#243346',
    trim = '#111722'
  function add(g: BufferGeometry, color: string, x: number, y: number, z: number) {
    const mesh = g.index ? g.toNonIndexed() : g
    mesh.translate(x, y, z)
    const len = mesh.getAttribute('position').count
    const values = new Float32Array(len * 3)
    const paint = new Color(color)
    for (let i = 0; i < len; i++) paint.toArray(values, i * 3)
    mesh.setAttribute('color', new BufferAttribute(values, 3))
    parts.push(mesh)
  }
  function box(w: number, l: number, h: number, c: string, x: number, y: number, z: number, r = 0) {
    add(r ? new RoundedBoxGeometry(w, l, h, 2, r) : new BoxGeometry(w, l, h), c, x, y, z)
  }
  function bar(a: Vector3, b: Vector3, r: number, c: string) {
    const dir = b.clone().sub(a)
    const g = new CylinderGeometry(r, r, dir.length(), 5)
    const rot = new Matrix4().lookAt(new Vector3(), dir, new Vector3(0, 0, 1))
    g.rotateX(Math.PI / 2).applyMatrix4(rot)
    const center = b.clone().add(a).multiplyScalar(0.5)
    add(g, c, center.x, center.y, center.z)
  }
  box(3.2, 21.5, 0.85, trim, 0, 0, 0.68, 0.2)
  box(3.7, 1.35, 3.55, '#495263', 0, 0, 2.4, 0.15)
  for (let i = -2; i <= 2; i++) box(3.82, 0.12, 3.6, '#87919c', 0, i * 0.22, 2.4, 0.045)
  for (const sign of [-1, 1]) {
    const y = sign * 5.96
    box(4.12, 10.96, 3.85, yellow, 0, y, 2.52, 0.62)
    box(4.19, 11, 2.05, black, 0, y, 3.02, 0.37)
    box(4.08, 10.8, 0.46, sun, 0, y, 4.2, 0.22)
    box(3.63, 10.22, 0.25, '#f8f6ec', 0, y, 4.42, 0.12)
    box(3.6, 0.38, 0.32, trim, 0, sign * 11.37, 1.08, 0.12)
    box(3.42, 0.19, 1.46, window, 0, sign * 11.47, 2.89, 0.09)
    box(2.07, 0.15, 0.23, '#ffd44a', 0, sign * 11.54, 3.58)
    box(3, 0.09, 0.11, '#627e93', 0, sign * 11.58, 3.26)
    box(3.7, 0.1, 0.18, '#e95227', 0, sign * 11.43, 1.86)
    for (const side of [-1, 1]) {
      box(0.71, 0.2, 0.3, sign === 1 ? '#fffbd3' : '#ec2f1e', side * 1.31, sign * 11.46, 1.52, 0.08)
      box(0.19, 10.3, 0.16, '#e74f25', side * 1.97, y, 1.43)
      box(0.12, 1.76, 2.78, trim, side * 2.08, sign * 8.46, 2.25)
      for (const delta of [-0.4, 0.4]) {
        box(0.08, 0.72, 2.6, sun, side * 2.15, sign * 8.46 + delta, 2.24)
        box(0.085, 0.56, 1.35, window, side * 2.2, sign * 8.46 + delta, 2.8)
      }
      for (const py of [1.73, 3.98, 6.21, 10.3]) {
        box(0.035, 1.8, 1.44, window, side * 2.1, sign * py, 3)
        box(0.045, 1.72, 0.13, '#5e7285', side * 2.12, sign * py, 3.57)
      }
      for (const py of [2.83, 5.08, 7.36, 9.43])
        box(0.065, 0.13, 1.98, yellow, side * 2.1, sign * py, 3.02)
      for (const py of [1.38, 7.8, 9.48]) {
        const wheel = new CylinderGeometry(0.56, 0.56, 0.45, 10).rotateZ(Math.PI / 2)
        add(wheel, trim, side * 1.45, sign * py, 0.57)
      }
    }
    box(2.74, 3.28, 0.45, '#bec6ce', 0, sign * 6.92, 4.68, 0.18)
    box(2.45, 2.67, 0.11, '#89939f', 0, sign * 6.92, 4.91, 0.05)
    for (let i = -3; i <= 3; i++) box(2.4, 0.13, 0.06, '#dbe0e6', 0, sign * 6.92 + i * 0.34, 5)
    box(2.26, 1.81, 0.36, '#98a5af', 0, sign * 1.8, 4.67, 0.16)
  }
  for (const x of [-0.76, 0.76]) {
    bar(new Vector3(x, -4.4, 4.65), new Vector3(x, -2.2, 5.72), 0.087, trim)
    bar(new Vector3(x, -2.2, 5.72), new Vector3(x, -4.7, 6.28), 0.08, trim)
  }
  box(3, 0.18, 0.16, black, 0, -4.7, 6.28)
  const geometry = mergeGeometries(parts, false)!
  for (const g of parts) g.dispose()
  return geometry
}
function shadow() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 352
  const ctx = canvas.getContext('2d')!
  ctx.filter = 'blur(9px)'
  ctx.fillStyle = 'rgba(15,20,35,.65)'
  ctx.beginPath()
  ctx.roundRect(35, 36, 58, 280, 17)
  ctx.fill()
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return new Mesh(
    new PlaneGeometry(10.7, 29.3),
    new MeshBasicMaterial({ map: texture, transparent: true, side: DoubleSide, depthWrite: false }),
  )
}
type Pose = { coord: Coord; bearing: number }
type Model = { node: Group; from: Pose; to: Pose; time: number; duration: number }
export function poseAt(m: Model, now: number): Pose {
  const pct = m.duration ? clamp((now - m.time) / m.duration, 0, 1) : 1
  const diff = ((((m.to.bearing - m.from.bearing) % 360) + 540) % 360) - 180
  return { coord: mix(m.from.coord, m.to.coord, pct), bearing: m.from.bearing + diff * pct }
}

export function modelLength(zoom: number, phone: boolean) {
  return clamp((phone ? 77 : 106) + (zoom - 14.4) * 12, phone ? 36 : 43, phone ? 98 : 131)
}
export class Trams implements CustomLayerInterface {
  readonly id = 'trams'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  private scene = new Scene()
  private camera = new Camera()
  private map!: GlMap
  private renderer!: WebGLRenderer
  private models = new Map<string, Model>()
  private geometry = tramGeometry()
  private body = new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.65 })
  private shade = shadow()
  private center = MercatorCoordinate.fromLngLat([4.445, 50.412])
  private unit = this.center.meterInMercatorCoordinateUnits()
  private transform = new Matrix4()
    .makeTranslation(this.center.x, this.center.y, 0)
    .scale(new Vector3(this.unit, -this.unit, this.unit))
  private selected?: string
  private frame?: () => void
  private move = 0
  onAdd(map: GlMap, gl: WebGL2RenderingContext) {
    this.map = map
    const light = new DirectionalLight('#fff8e9', 2.45)
    light.position.set(-30, -45, 60)
    this.scene.add(new AmbientLight('#f0f7ff', 1.96), light)
    this.renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true })
    this.renderer.autoClear = false
  }
  update(trains: Train[], selected: string | undefined, animate: boolean, frame: () => void) {
    const time = performance.now()
    this.selected = selected
    this.frame = frame
    const seen = new Set<string>()
    for (const train of trains) {
      const key = train.key
      seen.add(key)
      const to = { coord: train.position, bearing: train.bearing }
      const previous = this.models.get(key)
      if (previous) {
        if (
          previous.to.coord[0] === to.coord[0] &&
          previous.to.coord[1] === to.coord[1] &&
          previous.to.bearing === to.bearing
        )
          continue
        const from = poseAt(previous, time)
        const duration =
          animate && distance(from.coord, to.coord) < 1000 ? (train.observation ? 1900 : 970) : 0
        this.models.set(key, { ...previous, from, to, time, duration })
        this.move = Math.max(this.move, time + duration)
      } else {
        const node = new Group()
        const shade = this.shade.clone()
        shade.position.set(0.66, 0.65, 0.1)
        node.add(shade, new Mesh(this.geometry, this.body))
        this.scene.add(node)
        this.models.set(key, { node, from: to, to, time, duration: 0 })
      }
    }
    for (const [key, model] of this.models)
      if (!seen.has(key)) {
        this.scene.remove(model.node)
        this.models.delete(key)
      }
    this.map?.triggerRepaint()
  }
  pose(key: string) {
    const m = this.models.get(key)
    return m && poseAt(m, performance.now())
  }
  render(_gl: WebGL2RenderingContext, input: CustomRenderMethodInput) {
    const time = performance.now()
    const zoom = this.map.getZoom()
    const metersPerPx = 1 / (this.unit * 512 * 2 ** zoom)
    const container = this.map.getContainer()
    const length = modelLength(zoom, container.clientWidth <= 760)
    const scale = clamp((length * metersPerPx) / 23, 0.95, 30)
    const { clientWidth: w, clientHeight: h } = container
    for (const [key, m] of this.models) {
      const pose = poseAt(m, time)
      const p = this.map.project(pose.coord)
      m.node.visible = p.x >= -110 && p.x < w + 110 && p.y >= -110 && p.y < h + 110
      if (!m.node.visible) continue
      const c = MercatorCoordinate.fromLngLat(pose.coord)
      m.node.position.set((c.x - this.center.x) / this.unit, (this.center.y - c.y) / this.unit, 0)
      m.node.rotation.z = (-pose.bearing * Math.PI) / 180
      m.node.scale.setScalar(scale * (key === this.selected ? 1.19 : 1))
    }
    this.camera.projectionMatrix
      .fromArray(input.defaultProjectionData.mainMatrix)
      .multiply(this.transform)
    this.renderer.resetState()
    this.renderer.clearDepth()
    this.renderer.render(this.scene, this.camera)
    if (time < this.move) {
      this.frame?.()
      this.map.triggerRepaint()
    }
  }
  onRemove() {
    this.geometry.dispose()
    this.body.dispose()
    this.shade.geometry.dispose()
    this.shade.material.map?.dispose()
    this.shade.material.dispose()
    this.renderer?.dispose()
    this.models.clear()
  }
}
