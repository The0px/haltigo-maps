import type { MercatorCoordinate } from 'maplibre-gl'
import { VehicleCanvas } from './vehicleCanvas'
import { correctionSeconds } from '../../shared/vehicleMotion'
import { clamp, move } from '../../shared/geo'
import { bounds, includeTram } from './surface'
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

export class Trams extends VehicleCanvas {
  readonly id = 'trams'
  private models = new Map<string, Model>()
  private assets = new TramModels()
  private parallel = false
  constructor(coordinate: typeof MercatorCoordinate) {
    super(coordinate)
    this.scene.add(this.assets.group)
  }
  protected override resetTime() {
    this.lastUpdate = 0
  }
  private selected?: string
  private layout?: (vehiclesOnly?: boolean) => void
  private nextLayout = 0
  private nextLabel = 0
  private lastUpdate = 0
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
      const smooth =
        animate && from.rail && from.rail === to.rail && Math.abs(delta) > 0 && Math.abs(delta) < 1600
      m.from = from
      m.to = to
      m.time = time
      m.duration = smooth
        ? fix && !pause && Math.abs(delta) > 40
          ? Math.max(interval, correctionSeconds(delta, 25) * 1000)
          : interval
        : 0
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

  private renderTrams(quality: number, overview: boolean) {
    const { width, height, cameraMatrix, assets } = this
    const area = bounds()
    assets.begin(this.models.size, overview)
    for (const m of this.models.values()) {
      if (!m.visible || !m.pose) continue
      if (includeTram(area, cameraMatrix, width, height, m.x, m.y, m.scale))
        assets.add(m.x, m.y, m.scale, m.pose)
    }
    assets.finish()
    this.drawRegion(area, quality)
  }
  protected paint(time: number, quality: number) {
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
        const travel = time < m.time + m.duration ? Math.abs(m.to.offset - m.from.offset) : 0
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
        speed = Math.max(
          speed,
          (1000 * Math.abs(m.to.offset - m.from.offset)) / (m.duration * metersPerPx),
        )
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
  protected disposeAssets() {
    this.assets.dispose()
    this.models.clear()
  }
}
