import { AmbientLight, Camera, DirectionalLight, Matrix4, Scene, Vector3, WebGLRenderer } from 'three'
import {
  MercatorCoordinate,
  type Map as GlMap,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
} from 'maplibre-gl'
import type { Train } from '../../shared/metro'
import { clamp, move } from '../../shared/geo'
import { nowSeconds } from '../../shared/time'
import { TramModels } from './tramModel'
import type { RailNetwork } from './railNetwork'
import {
  articulation,
  livePose,
  modelLength,
  poseAt,
  targetPose,
  type Articulation,
  type Motion,
} from './motion'

type Frame = Articulation & { scale: number; laneScale: number; offset: number }
type Model = ReturnType<TramModels['create']> & Motion & { frame?: Frame }
export class Trams implements CustomLayerInterface {
  readonly id = 'trams'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  private scene = new Scene()
  private camera = new Camera()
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
  private frame?: () => void
  private move = 0
  private repaint?: number
  onAdd(map: GlMap, gl: WebGL2RenderingContext) {
    this.map = map
    const light = new DirectionalLight('#fff8e9', 2.45)
    light.position.set(-30, -45, 60)
    this.scene.add(new AmbientLight('#f0f7ff', 1.96), light)
    this.renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true })
    this.renderer.autoClear = false
  }
  update(
    trains: Train[],
    network: RailNetwork,
    parallel: boolean,
    selected: string | undefined,
    interval: number,
    frame: () => void,
  ) {
    const time = performance.now()
    const at = nowSeconds()
    this.parallel = parallel
    this.selected = selected
    this.frame = frame
    const seen = new Set<string>()
    for (const train of trains) {
      const key = train.key
      seen.add(key)
      const base = targetPose(train, network)
      const to = interval ? livePose(train, base, at) : base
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
        if (!interval) m.duration = 0
        continue
      }
      const from = poseAt(m, time)
      const smooth =
        interval && from.rail && from.rail === to.rail && Math.abs(from.offset - to.offset) < 1000
      m.from = from
      m.to = to
      m.time = time
      m.duration = smooth
        ? train.observation && Math.abs(to.offset - from.offset) > 40
          ? 2000
          : interval
        : 0
      m.frame = undefined
      this.move = Math.max(this.move, time + m.duration)
    }
    for (const [key, model] of this.models)
      if (!seen.has(key)) {
        this.scene.remove(model.node)
        model.dispose()
        this.models.delete(key)
      }
    this.map?.triggerRepaint()
  }
  // The mesh and HTML label use the same articulated pose, including at a new zoom.
  private frameFor(key: string, m: Model, time: number) {
    const zoom = this.map.getZoom()
    const metersPerPx = 1 / (this.unit * 512 * 2 ** zoom)
    const length = modelLength(zoom, this.map.getContainer().clientWidth <= 760)
    const scale = clamp((length * metersPerPx) / 23, 0.95, 30) * (key === this.selected ? 1.19 : 1)
    const laneScale = this.parallel ? metersPerPx : 0
    const pose = poseAt(m, time)
    const cached = m.frame
    if (
      cached &&
      cached.scale === scale &&
      cached.laneScale === laneScale &&
      cached.offset === pose.offset
    )
      return cached
    const f = { ...articulation(pose, scale, laneScale), scale, laneScale, offset: pose.offset }
    m.frame = f
    return f
  }
  pose(key: string) {
    const m = this.models.get(key)
    if (!m) return
    const f = this.frameFor(key, m, performance.now())
    return {
      coord: f.coord,
      front: move(f.coord, f.front, 11.6 * f.scale),
      rear: move(f.coord, f.rear, -11.6 * f.scale),
    }
  }
  render(_gl: WebGL2RenderingContext, input: CustomRenderMethodInput) {
    const time = performance.now()
    const { clientWidth: w, clientHeight: h } = this.map.getContainer()
    let visibleMotion = false
    for (const [key, m] of this.models) {
      const pose = this.frameFor(key, m, time)
      const p = this.map.project(pose.coord)
      m.node.visible = p.x >= -160 && p.x < w + 160 && p.y >= -160 && p.y < h + 160
      if (!m.node.visible) continue
      if (time < m.time + m.duration) visibleMotion = true
      const c = MercatorCoordinate.fromLngLat(pose.coord)
      m.node.position.set((c.x - this.center.x) / this.unit, (this.center.y - c.y) / this.unit, 0)
      m.node.scale.setScalar(pose.scale)
      m.setPose(pose)
    }
    this.camera.projectionMatrix
      .fromArray(input.defaultProjectionData.mainMatrix)
      .multiply(this.transform)
    this.renderer.resetState()
    this.renderer.clearDepth()
    this.renderer.render(this.scene, this.camera)
    if (this.move) {
      this.frame?.()
      if (!visibleMotion || document.hidden) this.move = 0
      else if (w > 760) this.map.triggerRepaint()
      else if (this.repaint == null) {
        // Leave the phone GPU idle between frames. Map gestures still repaint immediately.
        this.repaint = window.setTimeout(() => {
          this.repaint = undefined
          if (!document.hidden) this.map.triggerRepaint()
        }, 24)
      }
    }
  }
  onRemove() {
    window.clearTimeout(this.repaint)
    for (const model of this.models.values()) model.dispose()
    this.assets.dispose()
    this.renderer?.dispose()
    this.models.clear()
  }
}
