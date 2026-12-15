import type { MercatorCoordinate } from 'maplibre-gl'
import type { MovingService } from '../../shared/transit'
import { movingAt, hasRun } from '../../shared/transit'
import { clamp } from '../../shared/geo'
import { legAt } from '../../shared/trackLeg'
import { VehicleCanvas } from './vehicleCanvas'
import { groupVehicles, mapScale, type Slot } from './spacing'
import { fleetFor, fleetZoom, stock, modelCapacity } from '../../shared/fleet'
import { proportions } from './dimensions'
import { FleetModels } from './fleetModels'
import { locateService, solveConsist, type Placement, type UnitPose } from './convoy'
import { bounds, includeTram } from './surface'

type Item = {
  run: MovingService
  previous?: { start: number; from: number; duration: number }
  last?: { offset: number; scale: number; parts: UnitPose }
}
export class FleetLayer extends VehicleCanvas {
  readonly id = 'haltigo-fleet'
  private items: Item[] = []
  private assets = new FleetModels()
  private reduced = false
  private focus = false
  private shownAt = 0
  private wake?: number
  private failed = false
  constructor(
    coordinate: typeof MercatorCoordinate,
    private fallback: () => void,
  ) {
    super(coordinate, true)
    this.scene.add(this.assets.group)
  }
  usable() {
    return !this.failed && !this.paused && this.ready && this.map.getZoom() >= fleetZoom
  }
  private pose(item: Item, now: number): Placement | undefined {
    const pose = locateService(item.run, now)
    const prev = item.previous
    if (prev && pose?.path && !this.reduced) {
      const t = clamp((now - prev.start) / prev.duration, 0, 1)
      if (t < 1) {
        // Blend into a moving target, not a second frozen copy of the fix.
        pose.offset = prev.from + (pose.offset - prev.from) * t * (2 - t)
        pose.coord = pose.path.at(pose.offset)
        pose.heading = legAt(pose.path, pose.offset).heading(pose.offset)
      } else item.previous = undefined
    }
    return pose
  }
  position(run: MovingService, now: number) {
    const item = this.items.find((i) => i.run === run)
    return (item ? this.pose(item, now) : locateService(run, now))?.coord
  }
  private owners = new Map<string, string>()
  group(runs: MovingService[], focus: boolean, now: number) {
    const slots: Slot[] = []
    const zoom = this.map.getZoom()
    const px = 1 / (this.unit * 512 * 2 ** zoom)
    const center = this.map.project(this.map.getCenter())
    const priority = new Map<MovingService, number>()
    for (const run of runs) {
      const item = this.items.find((i) => i.run === run)
      const pose = item ? this.pose(item, now) : locateService(run, now)
      if (!pose) continue
      const { x, y } = this.map.project(pose.coord)
      const outside = Math.max(-x, -y, x - this.width, y - this.height)
      if (outside > 80 || !Number.isFinite(outside)) continue
      priority.set(run, Math.hypot(x - center.x, y - center.y) + (outside > 0 ? 10000 : 0))
      const c = this.coordinate.fromLngLat(pose.coord)
      slots.push({
        run,
        pose,
        x: (c.x - this.center.x) / this.unit,
        y: (this.center.y - c.y) / this.unit,
        scale: mapScale(fleetFor(run.line), zoom, this.width <= 760, focus, px),
      })
    }
    const { groups, owners } = groupVehicles(slots, this.owners)
    this.owners = owners
    return groups.length <= modelCapacity
      ? groups
      : groups.sort((a, b) => priority.get(a.run)! - priority.get(b.run)!).slice(0, modelCapacity)
  }
  update(runs: MovingService[], reduced: boolean, focus: boolean, now: number) {
    if (this.failed) return
    if (
      this.focus === focus &&
      this.reduced === reduced &&
      runs.length === this.items.length &&
      runs.every((v, i) => this.items[i].run === v) &&
      now - this.shownAt < (reduced ? 4 : 1)
    )
      return
    const items = runs.slice(0, modelCapacity).map((run): Item => {
      const old = this.items.find((i) => hasRun(i.run, run))
      if (old?.run === run) return old
      if (
        !reduced &&
        old &&
        run.time > old.run.time &&
        run.time - old.run.time < 46 &&
        (run.source === 'gps' || run.source === 'network')
      ) {
        const from = this.pose(old, now)
        const target = locateService(run, now)
        if (from && target?.path) {
          const hit = target.path.project(from.coord)
          const travel = target.offset - hit.offset
          if (hit.distance < 20 && Math.abs(travel) > 1 && travel > -45 && travel < 300) {
            return {
              run,
              previous: {
                start: now,
                from: hit.offset,
                duration: clamp(Math.abs(travel) / 22, 0.45, 2.2),
              },
            }
          }
        }
      }
      return { run }
    })
    this.items = items
    this.reduced = reduced
    this.focus = focus
    this.shownAt = now
    this.dirty = true
    if (!this.paused) this.loop.request()
  }
  protected paint(_time: number, quality: number) {
    if (!this.ready || this.paused || this.failed) return
    window.clearTimeout(this.wake)
    try {
      const zoom = this.map.getZoom()
      const area = bounds()
      const now = this.reduced ? this.shownAt : Date.now() / 1000
      const px = 1 / (this.unit * 512 * 2 ** zoom)
      this.assets.begin(!this.focus && zoom < 15.15)
      let speed = 0
      if (zoom >= fleetZoom)
        for (const item of this.items) {
          const pose = this.pose(item, now)
          if (!pose) continue
          const name = fleetFor(item.run.line),
            v = stock[name]
          const length = v.unit * v.count
          const scale = mapScale(name, zoom, this.width <= 760, this.focus, px)
          const c = this.coordinate.fromLngLat(pose.coord)
          const x = (c.x - this.center.x) / this.unit,
            y = (this.center.y - c.y) / this.unit
          if (
            !includeTram(
              area,
              this.cameraMatrix,
              this.width,
              this.height,
              x,
              y,
              scale,
              Math.max(0, length * 0.55 - 12) * scale,
              name === 'bn' ? 6.4 * scale : (v.height + 2) * proportions(v, scale).height * scale,
            )
          )
            continue
          if (!this.reduced) {
            if (item.previous) speed = Infinity
            else if (movingAt(item.run, now)) {
              const later = locateService(item.run, now + 0.25)
              if (later) speed = Math.max(speed, (Math.abs(later.offset - pose.offset) * 4) / px)
            }
          }
          if (!item.last || item.last.offset !== pose.offset || item.last.scale !== scale)
            item.last = { offset: pose.offset, scale, parts: solveConsist(name, pose, scale) }
          this.assets.add(name, pose.coord, x, y, scale, item.last.parts)
        }
      this.assets.finish()
      this.dirty = false
      this.drawRegion(area, quality)
      if (speed > 0 && speed < 10 && !this.map.isMoving()) {
        this.wake = window.setTimeout(
          () => {
            if (!this.paused && !document.hidden) this.loop.request()
          },
          clamp(195 / speed, 17, 180),
        )
        return false
      }
      return speed > 0
    } catch {
      this.failed = true
      this.renderer.domElement.hidden = true
      this.fallback()
      return false
    }
  }
  protected disposeAssets() {
    window.clearTimeout(this.wake)
    this.assets.dispose()
    this.owners.clear()
    this.items = []
  }
}
