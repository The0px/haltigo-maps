import type { Coord } from '../../shared/types'
import { clamp, transitBounds, turnAngle } from '../../shared/geo'

export type Geographic = { lng: number; lat: number }
export type Center = Coord | Geographic
export type Pixel = { x: number; y: number }
export type Edges = { top: number; left: number; right: number; bottom: number }
export type Camera = { center: Coord; zoom: number; bearing: number; pitch: number }
export type Lens = Camera & { width: number; height: number; scale: number; focal: number }
export type Change = Partial<Omit<Camera, 'center'>> & {
  center?: Center
  padding?: Edges
  duration?: number
  offset?: Coord
}
export const zeroEdges = { left: 0, right: 0, top: 0, bottom: 0 }
const rad = Math.PI / 180
export const coord = (p: Center): Coord => (Array.isArray(p) ? p : [p.lng, p.lat])
export const lngLat = ([lng, lat]: Coord) => ({ lng, lat, toArray: (): Coord => [lng, lat] })
export const world = ([lon, lat]: Coord) => ({
  x: (lon + 180) / 360,
  y: (1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) * 0.5,
})
export const geographic = (x: number, y: number): Coord => [
  x * 360 - 180,
  Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / rad,
]
// Google rounds the minimum for strict bounds up to whole zoom levels.
// The app uses 512 px world tiles, one level below Google's 256 px zoom.
export function minTransitZoom({ width, height }: Pick<Lens, 'width' | 'height'>) {
  const { west, south, east, north } = transitBounds
  const p = world([west, north]),
    q = world([east, south])
  const pixels = Math.max(width / (q.x - p.x), height / (q.y - p.y))
  return Math.max(7, Math.ceil(Math.log2(pixels / 512)))
}

export class MercatorPoint {
  static fromLngLat(value: Center) {
    const c = coord(value)
    const { x, y } = world(c)
    return { x, y, meterInMercatorCoordinateUnits: () => 1 / (40030228.88 * Math.cos(c[1] * rad)) }
  }
}
export class Extent {
  west = Infinity
  south = Infinity
  north = -Infinity
  east = -Infinity
  extend([lng, lat]: Coord) {
    this.west = Math.min(this.west, lng)
    this.east = Math.max(this.east, lng)
    this.north = Math.max(this.north, lat)
    this.south = Math.min(this.south, lat)
    return this
  }
  getWest() {
    return this.west
  }
  getEast() {
    return this.east
  }
  getSouth() {
    return this.south
  }
  getNorth() {
    return this.north
  }
}

// The camera reported by getCenter() can already refer to the next frame
// during a pinch. Use four ground rays from the SAME draw as the tiles.
// Horizontal rays determine true scale and bearing. The unequal north/south
// spans give the perspective divide, even when Google limits tilt on zoom.
export function lens(
  view: Camera,
  width: number,
  height: number,
  ray?: (x: number, y: number) => Coord | undefined,
): Lens {
  const fallback = {
    ...view,
    width,
    height,
    scale: 512 * 2 ** view.zoom,
    focal: Math.max(1, height * 1.5),
  }
  if (!ray || width < 2 || height < 2) return fallback
  const x = width / 2,
    y = height / 2,
    d = Math.min(96, width / 4, height / 5)
  const center = ray(x, y),
    right = ray(x + d, y),
    above = ray(x, y - d),
    below = ray(x, y + d)
  if (!center || !right || !above || !below) return fallback
  const origin = world(center),
    east = world(right),
    top = world(above),
    bottom = world(below)
  const rx = east.x - origin.x,
    ry = east.y - origin.y
  const scale = d / Math.hypot(rx, ry)
  if (!Number.isFinite(scale) || scale < 1e3 || scale > 3e9) return fallback
  const angle = Math.atan2(ry, rx)
  const vertical = (p: Pixel) =>
    scale * ((p.y - origin.y) * Math.cos(angle) - (p.x - origin.x) * Math.sin(angle))
  const up = -d / vertical(top),
    down = d / vertical(bottom)
  const cos = (up + down) / 2
  if (!Number.isFinite(cos) || cos < 0.25 || cos > 1.002 || up <= 0 || down <= 0) return fallback
  const t = cos > 1 - 1e-8 ? 0 : Math.acos(cos)
  const f = (2 * d * Math.sin(t)) / (down - up)
  const focal = Number.isFinite(f) && f > height * 0.25 && f < height * 10 ? f : fallback.focal
  // Match model scale and label thresholds to the actual rendered zoom.
  const zoom = Math.log2(scale / 512)
  return {
    center,
    width,
    height,
    scale,
    focal,
    bearing: angle / rad,
    pitch: t / rad,
    zoom: Math.abs(zoom - view.zoom) < 1e-6 ? view.zoom : zoom,
  }
}

export class Ground {
  readonly matrix: number[]
  private origin: Pixel
  private right: number
  private down: number
  private cosine: number
  private sine: number
  constructor(readonly frame: Lens) {
    const { bearing, pitch, width, height, scale, focal } = frame
    this.origin = world(frame.center)
    const c = (this.right = Math.cos(rad * bearing)),
      s = (this.down = Math.sin(rad * bearing))
    const cp = (this.cosine = Math.cos(rad * pitch)),
      sp = (this.sine = Math.sin(rad * pitch))
    const k = scale / focal
    const dx = (2 * scale) / Math.max(1, width)
    const dy = (2 * scale) / Math.max(1, height)
    const { x, y } = this.origin
    // Column-major clip transform for Three.js. North is negative
    // Mercator y. The fleet renderer refits depth to its visible crop.
    const tx = -dx * (c * x + s * y)
    const ty = dy * cp * (c * y - s * x)
    const tz = k * sp * (c * y - s * x)
    this.matrix = [
      dx * c,
      dy * cp * s,
      k * sp * s,
      k * sp * s,
      dx * s,
      -dy * cp * c,
      -k * sp * c,
      -k * sp * c,
      0,
      dy * sp,
      -k * cp,
      -k * cp,
      tx,
      ty,
      tz,
      1 + tz,
    ]
  }
  project(value: Center) {
    return this.pixel(world(coord(value)))
  }
  pixel(point: Pixel): Pixel {
    const { width, height, scale, focal } = this.frame
    const x = (point.x - this.origin.x) * scale,
      y = (point.y - this.origin.y) * scale
    const u = this.right * x + this.down * y,
      v = this.right * y - this.down * x
    const w = 1 - (this.sine * v) / focal
    if (w < 0.001) return { x: -1e6, y: 1e6 }
    return { x: width / 2 + u / w, y: height / 2 + (v * this.cosine) / w }
  }
  delta(x: number, y: number) {
    const { focal, scale } = this.frame
    const v = y / Math.max(0.05, this.cosine + (this.sine * y) / focal)
    const u = x * (1 - (this.sine * v) / focal)
    return { x: (this.right * u - this.down * v) / scale, y: (this.down * u + this.right * v) / scale }
  }
  unproject([x, y]: Coord): Coord {
    const d = this.delta(x - this.frame.width / 2, y - this.frame.height / 2)
    return geographic(this.origin.x + d.x, this.origin.y + d.y)
  }
  shifted([x, y]: Coord): Coord {
    const d = this.delta(x, y)
    return geographic(this.origin.x - d.x, this.origin.y - d.y)
  }
}

export function padOffset(pad: Edges, offset: Coord = [0, 0]): Coord {
  return [(pad.left - pad.right) / 2 + offset[0], (pad.top - pad.bottom) / 2 + offset[1]]
}

export function target(current: Lens, change: Change, pad: Edges) {
  const view: Camera = {
    center: coord(change.center ?? current.center),
    zoom: clamp(change.zoom ?? current.zoom, minTransitZoom(current), 20.8),
    pitch: clamp(change.pitch ?? current.pitch, 0, 67.5),
    bearing: change.bearing ?? current.bearing,
  }
  const ground = new Ground({
    ...current,
    ...view,
    scale: current.scale * 2 ** (view.zoom - current.zoom),
  })
  return { ...view, center: ground.shifted(padOffset(pad, change.offset)) }
}

// Zoom is logarithmic. Interpolating two camera centres directly pulls the
// chosen stop sideways and back when there is a side panel. Project the
// same ground anchor at every intermediate scale instead.
export function interpolateView(from: Lens, to: Camera, t: number, pivot?: Coord): Camera {
  if (t <= 0) return from
  if (t >= 1) return to
  const w = t * t * (3 - 2 * t)
  const lerp = (a: number, b: number) => a + (b - a) * w
  const view = {
    zoom: lerp(from.zoom, to.zoom),
    pitch: lerp(from.pitch, to.pitch),
    bearing: from.bearing + turnAngle(from.bearing, to.bearing) * w,
  }
  if (pivot) {
    const fixed = new Ground(from).unproject([from.width / 2 + pivot[0], from.height / 2 + pivot[1]])
    return target(from, { ...view, center: fixed, offset: pivot }, zeroEdges)
  }
  return { ...view, center: [lerp(from.center[0], to.center[0]), lerp(from.center[1], to.center[1])] }
}

// Fit with the image already tilted. Google's native fitBounds resets
// tilt and heading and can put the first stop underneath the trip sheet.
export function fit(
  current: Lens,
  bounds: number[],
  options: Change & { maxZoom?: number },
  pad: Edges,
) {
  const [west, south, east, north] = bounds
  const corners: Coord[] = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
  ]
  const { width, height } = current
  const inner = options.padding ?? zeroEdges
  const edges = {
    left: pad.left + inner.left,
    right: pad.right + inner.right,
    top: pad.top + inner.top,
    bottom: pad.bottom + inner.bottom,
  }
  const center: Coord = [(west + east) / 2, (south + north) / 2]
  let lo = minTransitZoom(current),
    hi = Math.max(lo, options.maxZoom ?? 18.5)
  for (let n = 0; n < 16; n++) {
    const zoom = (lo + hi) / 2
    const cam = target(current, { ...options, center, zoom }, edges)
    const g = new Ground({ ...current, ...cam, scale: current.scale * 2 ** (zoom - current.zoom) })
    const inside = corners.every((p) => {
      const { x, y } = g.project(p)
      return x >= edges.left && x <= width - edges.right && y >= edges.top && y <= height - edges.bottom
    })
    if (inside) lo = zoom
    else hi = zoom
  }
  return target(current, { ...options, center, zoom: lo }, edges)
}
