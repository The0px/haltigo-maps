import { AmbientLight, Camera, DirectionalLight, Matrix4, Scene, Vector3, WebGLRenderer } from 'three'
import {
  MercatorCoordinate,
  type Map as GlMap,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
} from 'maplibre-gl'
import { clamp, move } from '../../shared/geo'
import { renderLoop, renderScale, tramFrameRate } from '../render'
import { TramModels } from './tramModel'
import {
  articulation,
  modelLength,
  poseAt,
  type Articulation,
  type Motion,
  type Drawing,
  type Pose,
} from './motion'

type Frame = Articulation & { scale: number; laneScale: number; offset: number }
type Model = ReturnType<TramModels['create']> & Motion & { frame?: Frame }

// MapLibre supplies the camera, but train motion never invalidates the city.
// The transparent canvas sits between the map and its clickable HTML labels.
export class Trams implements CustomLayerInterface {
  readonly id = 'trams'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  private scene = new Scene()
  private camera = new Camera()
  private projection = new Matrix4()
  private map!: GlMap
  private renderer!: WebGLRenderer
  private models = new Map<string, Model>()
  private assets = new TramModels()
  private parallel = false
  private center = MercatorCoordinate.fromLngLat([4.445, 50.412])
  private unit = this.center.meterInMercatorCoordinateUnits()
  private transform = new Matrix4()
    .makeTranslation(this.center.x, this.center.y, 0)
    .scale(new Vector3(this.unit, -this.unit, this.unit))
  private selected?: string
  private layout?: () => void
  private ready = false
  private suspended = false
  private dirty = false
  private width = 0
  private height = 0
  private ratio = 0
  private lastUpdate = 0
  private loop = renderLoop((time) => this.paint(time))

  private refresh = () => {
    if (this.suspended || document.hidden) this.loop.cancel()
    else {
      this.dirty = true
      this.lastUpdate = 0
      this.loop.request()
    }
  }

  onAdd(map: GlMap) {
    this.map = map
    const light = new DirectionalLight('#fff8e9', 2.45)
    light.position.set(-30, -45, 60)
    this.scene.add(new AmbientLight('#f0f7ff', 1.96), light)
    const canvas = document.createElement('canvas')
    canvas.className = 'tram-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
    map.getCanvas().after(canvas)
    canvas.addEventListener('webglcontextrestored', this.refresh)
    document.addEventListener('visibilitychange', this.refresh)
  }

  setSuspended(value: boolean) {
    if (this.suspended === value) return
    this.suspended = value
    this.refresh()
  }

  update(
    drawings: ReadonlyMap<string, Drawing>,
    parallel: boolean,
    selected: string | undefined,
    interval: number,
    layout: () => void,
  ) {
    const time = performance.now()
    const animate = interval && this.lastUpdate && time - this.lastUpdate < 3000
    this.lastUpdate = time
    this.parallel = parallel
    this.selected = selected
    this.layout = layout
    for (const [key, { pose: to, fix, pause }] of drawings) {
      const m = this.models.get(key)
      if (!m) {
        const model = this.assets.create()
        this.scene.add(model.node)
        this.models.set(key, { ...model, from: to, to, time, duration: 0 })
        continue
      }
      if (
        m.to.rail === to.rail &&
        m.to.offset === to.offset &&
        m.to.coord[0] === to.coord[0] &&
        m.to.coord[1] === to.coord[1] &&
        m.to.bearing === to.bearing
      ) {
        if (!animate) m.duration = 0
        continue
      }
      const from = poseAt(m, time)
      const delta = to.offset - from.offset
      const smooth = animate && from.rail && from.rail === to.rail && delta > 0 && delta < 1000
      m.from = from
      m.to = to
      m.time = time
      m.duration = smooth ? (fix && !pause && delta > 40 ? 2000 : interval) : 0
      if (!to.rail || from.rail !== to.rail) m.frame = undefined
    }
    for (const [key, model] of this.models)
      if (!drawings.has(key)) {
        if (model.node.visible) this.dirty = true
        this.scene.remove(model.node)
        model.dispose()
        this.models.delete(key)
      }
    if (!this.suspended) this.loop.request()
  }

  // Labels and meshes must use exactly the same timestamp. Reading the
  // container's width between writes to each marker forces repeated layouts.
  pose(key: string) {
    const model = this.models.get(key)
    const f = model?.frame
    if (!f || !model.node.visible) return
    return {
      coord: f.coord,
      front: move(f.coord, f.front, 11.6 * f.scale),
      rear: move(f.coord, f.rear, -11.6 * f.scale),
    }
  }

  render(_gl: WebGL2RenderingContext, input: CustomRenderMethodInput) {
    const matrix = input.defaultProjectionData.mainMatrix
    const { clientWidth: width, clientHeight: height } = this.map.getContainer()
    if (!width || !height) return
    const ratio = renderScale(width, height)
    if (this.width !== width || this.height !== height || this.ratio !== ratio) {
      this.width = width
      this.height = height
      this.ratio = ratio
      this.renderer.setDrawingBufferSize(width, height, ratio)
      this.dirty = true
    }
    if (this.ready && !this.dirty && this.projection.elements.every((n, i) => n === matrix[i])) return
    this.ready = true
    this.projection.fromArray(matrix)
    this.camera.projectionMatrix.copy(this.projection).multiply(this.transform)
    this.dirty = true
    if (!this.suspended) this.loop.flush()
  }

  private paint(time: number) {
    if (!this.ready || this.suspended) return
    const zoom = this.map.getZoom()
    const metersPerPx = 1 / (this.unit * 512 * 2 ** zoom)
    const length = modelLength(zoom, this.width <= 760)
    const baseScale = clamp((length * metersPerPx) / 23, 0.95, 30)
    const laneScale = this.parallel ? metersPerPx : 0
    const visible = (p: Pose) => {
      const { x, y } = this.map.project(p.coord)
      return x >= -160 && x < this.width + 160 && y >= -160 && y < this.height + 160
    }
    let speed = 0
    for (const [key, m] of this.models) {
      const position = poseAt(m, time)
      const moving = time < m.time + m.duration
      const shown = visible(position)
      if (shown !== m.node.visible) this.dirty = true
      m.node.visible = shown
      if (moving && (shown || visible(m.to))) {
        const delta = Math.abs(m.to.offset - m.from.offset)
        speed = Math.max(speed, (1000 * delta) / (m.duration * metersPerPx))
      }
      if (!shown) continue
      const scale = baseScale * (key === this.selected ? 1.19 : 1)
      const cached = m.frame
      if (
        cached &&
        cached.scale === scale &&
        cached.laneScale === laneScale &&
        cached.offset === position.offset
      )
        continue
      const pose = {
        ...articulation(position, scale, laneScale),
        scale,
        laneScale,
        offset: position.offset,
      }
      m.frame = pose
      this.dirty = true
      const c = MercatorCoordinate.fromLngLat(pose.coord)
      m.node.position.set((c.x - this.center.x) / this.unit, (this.center.y - c.y) / this.unit, 0)
      m.node.scale.setScalar(scale)
      m.setPose(pose)
    }
    if (this.dirty) {
      this.renderer.render(this.scene, this.camera)
      this.dirty = false
    }
    this.layout?.()
    return tramFrameRate(speed)
  }
  onRemove() {
    this.loop.cancel()
    document.removeEventListener('visibilitychange', this.refresh)
    for (const model of this.models.values()) model.dispose()
    this.assets.dispose()
    this.models.clear()
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.refresh)
      this.renderer.domElement.remove()
      this.renderer.dispose()
      this.renderer.forceContextLoss()
    }
  }
}
