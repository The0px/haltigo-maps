import { AmbientLight, Camera, DirectionalLight, Matrix4, Scene, Vector3, WebGLRenderer } from 'three'
import {
  type MercatorCoordinate,
  type Map as GlMap,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
} from 'maplibre-gl'
import { clamp, move } from '../../shared/geo'
import { renderLoop, renderScale, watchContext } from '../render'
import { bounds, clipCamera, includeTram, tramRegion, type Region } from './surface'
import { TramModels } from './tramModel'
import {
  articulation,
  sampleMotion,
  sampleAt,
  type Samples,
  modelLength,
  poseAt,
  type Articulation,
  type Motion,
  type Drawing,
  laneMargin,
} from './motion'

type Model = Motion & {
  samples?: Samples | null
  pose?: Articulation
  visible?: boolean
  scale: number
  x: number
  y: number
}

// The active map supplies the camera, but train motion never invalidates the city.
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
  private readonly center: MercatorCoordinate
  private readonly unit: number
  private readonly transform: Matrix4
  constructor(private readonly coordinate: typeof MercatorCoordinate) {
    this.center = coordinate.fromLngLat([4.445, 50.412])
    this.unit = this.center.meterInMercatorCoordinateUnits()
    this.transform = new Matrix4()
      .makeTranslation(this.center.x, this.center.y, 0)
      .scale(new Vector3(this.unit, -this.unit, this.unit))
  }
  private selected?: string
  private layout?: (vehiclesOnly?: boolean) => void
  private ready = false
  private suspended = false
  private lost = false
  private stopWatching?: () => void
  private dirty = false
  private nextLayout = 0
  private nextLabel = 0
  private cameraMatrix = new Matrix4()
  private region?: Region
  private width = 0
  private height = 0
  private density = 0
  private ratio = 0
  private lastUpdate = 0
  private loop = renderLoop((time, quality) => this.paint(time, quality))

  private get paused() {
    return this.suspended || this.lost
  }

  private refresh = () => {
    if (this.paused || document.hidden) this.loop.cancel()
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
    this.scene.add(new AmbientLight('#f0f7ff', 1.96), light, this.assets.group)
    const canvas = document.createElement('canvas')
    canvas.className = 'tram-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
    map.getCanvas().after(canvas)
    this.stopWatching = watchContext(canvas, (lost) => {
      this.lost = lost
      this.region = undefined
      this.refresh()
    })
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
    layout: (vehiclesOnly?: boolean) => void,
  ) {
    const time = performance.now()
    const animate = interval && this.lastUpdate && time - this.lastUpdate < 3000
    this.lastUpdate = time
    if (parallel !== this.parallel || selected !== this.selected) this.dirty = true
    this.parallel = parallel
    this.selected = selected
    this.layout = layout
    this.nextLayout = 0
    for (const [key, { pose: to, fix, pause }] of drawings) {
      const m = this.models.get(key)
      if (!m) {
        this.models.set(key, { from: to, to, time, duration: 0, scale: 0, x: 0, y: 0 })
        continue
      }
      if (
        m.to.rail === to.rail &&
        m.to.displayRail === to.displayRail &&
        m.to.offset === to.offset &&
        m.to.coord[0] === to.coord[0] &&
        m.to.coord[1] === to.coord[1] &&
        m.to.bearing === to.bearing
      ) {
        if (!animate && m.duration) {
          m.duration = 0
          m.samples = undefined
        }
        continue
      }
      const from = poseAt(m, time)
      const delta = to.offset - from.offset
      const smooth = animate && from.rail && from.rail === to.rail && delta > 0 && delta < 1000
      m.from = from
      m.to = to
      m.time = time
      m.duration = smooth ? (fix && !pause && delta > 40 ? 2000 : interval) : 0
      m.samples = undefined
    }
    for (const [key, model] of this.models)
      if (!drawings.has(key)) {
        if (model.visible) this.dirty = true
        this.models.delete(key)
      }
    if (!this.paused) this.loop.request()
  }

  // Labels and meshes must use exactly the same timestamp. Reading the
  // container's width between writes to each marker forces repeated layouts.
  pose(key: string) {
    const model = this.models.get(key)
    if (!model?.visible || !model.pose) return
    const f = model.pose
    const { scale } = model
    return {
      coord: f.coord,
      front: move(f.coord, f.front, 11.6 * scale),
      rear: move(f.coord, f.rear, -11.6 * scale),
    }
  }

  position(key: string) {
    const m = this.models.get(key)
    return m?.visible ? m.pose?.coord : undefined
  }

  render(_gl: WebGL2RenderingContext, input: CustomRenderMethodInput | ArrayLike<number>) {
    const matrix = 'defaultProjectionData' in input ? input.defaultProjectionData.mainMatrix : input
    const { clientWidth: width, clientHeight: height } = this.map.getContainer()
    if (!width || !height) return
    const density = window.devicePixelRatio
    if (this.width !== width || this.height !== height || this.density !== density) {
      this.width = width
      this.height = height
      this.density = density
      this.region = undefined
      this.dirty = true
    }
    if (this.ready && !this.dirty && this.projection.elements.every((n, i) => n === matrix[i])) return
    this.ready = true
    this.projection.fromArray(matrix)
    this.cameraMatrix.copy(this.projection).multiply(this.transform)
    this.dirty = true
    if (!this.paused) this.loop.flush()
  }

  private renderTrams(quality: number, overview: boolean) {
    const { width, height, cameraMatrix, renderer, assets } = this
    const area = bounds()
    assets.begin(this.models.size, overview)
    for (const m of this.models.values()) {
      if (!m.visible || !m.pose) continue
      if (includeTram(area, cameraMatrix, width, height, m.x, m.y, m.scale))
        assets.add(m.x, m.y, m.scale, m.pose)
    }
    const canvas = renderer.domElement
    const previous = this.region
    const rect =
      this.map.isMoving() && area.left < area.right
        ? { x: 0, y: 0, width, height }
        : tramRegion(width, height, area, previous)
    if (!rect.width || !rect.height) {
      canvas.hidden = true
      return
    }
    if (canvas.hidden) canvas.hidden = false
    const ratio = renderScale(width, height, this.density, quality)
    if (rect.width !== previous?.width || rect.height !== previous.height || ratio !== this.ratio) {
      this.ratio = ratio
      renderer.setDrawingBufferSize(rect.width, rect.height, ratio)
      canvas.style.width = rect.width + 'px'
      canvas.style.height = rect.height + 'px'
    }
    if (previous?.x !== rect.x || previous.y !== rect.y)
      canvas.style.transform = `translate3d(${rect.x}px,${rect.y}px,0)`
    this.region = rect
    clipCamera(this.camera.projectionMatrix, cameraMatrix, width, height, rect)
    assets.finish()
    renderer.render(this.scene, this.camera)
  }

  private paint(time: number, quality: number) {
    if (!this.ready || this.paused) return
    const zoom = this.map.getZoom()
    const zooming = this.map.isZooming()
    const metersPerPx = 1 / (this.unit * 512 * 2 ** zoom)
    const length = modelLength(zoom, this.width <= 760)
    const baseScale = clamp((length * metersPerPx) / 23, 0.95, 30)
    const laneScale = this.parallel ? metersPerPx : 0
    const view = bounds()
    let speed = 0
    let redraw = this.dirty
    let layout = this.dirty || time >= this.nextLayout
    for (const [key, m] of this.models) {
      if (!this.dirty && m.samples === null) continue
      const scale = baseScale * (key === this.selected ? 1.19 : 1)
      if (this.dirty || !m.samples || m.samples.scale !== scale || m.samples.lane !== laneScale) {
        // The entire remaining arc fits in a box around its destination
        // padded by its length. Cull before solving any bogies or folds.
        const end = this.coordinate.fromLngLat(m.to.coord)
        const travel = time < m.time + m.duration ? m.to.offset - m.from.offset : 0
        const shown = includeTram(
          view,
          this.cameraMatrix,
          this.width,
          this.height,
          (end.x - this.center.x) / this.unit,
          (this.center.y - end.y) / this.unit,
          scale,
          travel + laneMargin(m.to.rail ?? m.to.displayRail, laneScale),
        )
        if (shown !== m.visible) {
          layout = true
          redraw ||= !!m.visible || shown
        }
        m.visible = shown
        if (!shown) {
          m.samples = null
          continue
        }
        m.scale = scale
        // Zoom changes the apparent wheelbase on every camera frame. In
        // that case solve only this pose, not a whole second of travel.
        if (zooming) m.samples = undefined
        else if (!m.samples || m.samples.scale !== scale || m.samples.lane !== laneScale)
          m.samples = sampleMotion(m, scale, laneScale)
      }
      if (!m.visible) continue
      const pose = m.samples
        ? sampleAt(m.samples, time)
        : articulation(poseAt(m, time), scale, laneScale)
      if (time < m.time + m.duration)
        speed = Math.max(speed, (1000 * (m.to.offset - m.from.offset)) / (m.duration * metersPerPx))
      if (pose === m.pose) continue
      m.pose = pose
      redraw = true
      const c = this.coordinate.fromLngLat(pose.coord)
      m.x = (c.x - this.center.x) / this.unit
      m.y = (this.center.y - c.y) / this.unit
    }
    if (redraw) {
      this.renderTrams(quality, (baseScale * 23) / metersPerPx < 43)
      this.dirty = false
    }
    if (layout || (!speed && redraw)) {
      this.layout?.()
      // Revisit collisions after a few pixels or when the camera moves.
      this.nextLayout = time + clamp(4000 / speed, 60, 1000)
      this.nextLabel = time + 300 / speed
    } else if (redraw && time >= this.nextLabel) {
      // Avoid invalidating DOM styles for tiny subpixel motion at city scale.
      this.layout?.(true)
      this.nextLabel = time + 300 / speed
    }
    return speed > 0
  }
  onRemove() {
    this.loop.cancel()
    document.removeEventListener('visibilitychange', this.refresh)
    this.assets.dispose()
    this.models.clear()
    if (this.renderer) {
      this.stopWatching?.()
      this.renderer.domElement.remove()
      this.renderer.dispose()
      this.renderer.forceContextLoss()
    }
  }
}
