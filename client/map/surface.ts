import { Matrix4 } from 'three'
import { clamp } from '../../shared/geo'

export type Region = { x: number; y: number; width: number; height: number }
export type Bounds = {
  left: number
  top: number
  right: number
  bottom: number
  near?: number
  far?: number
}

export function bounds(): Bounds {
  return { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
}

// Project a box containing both articulated halves, their shadows and the
// pantograph. Use the same homogeneous division as WebGL, even at high pitch.
export function includeTram(
  area: Bounds,
  camera: Matrix4,
  width: number,
  height: number,
  x: number,
  y: number,
  scale: number,
  travel = 0,
  roof = 6.4 * scale,
) {
  const e = camera.elements
  const r = 16 * scale + travel
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity,
    near = Infinity,
    far = -Infinity,
    behind = 0
  for (let i = 0; i < 8; i++) {
    const u = x + (i & 1 ? r : -r)
    const v = y + (i & 2 ? r : -r)
    const z = i & 4 ? roof : 0
    const w = e[3] * u + e[7] * v + e[11] * z + e[15]
    if (w <= 0) {
      behind++
      continue
    }
    const depth = (e[2] * u + e[6] * v + e[10] * z + e[14]) / w
    near = Math.min(near, depth)
    far = Math.max(far, depth)
    const px = ((1 + (e[0] * u + e[4] * v + e[8] * z + e[12]) / w) * width) / 2
    const py = ((1 - (e[1] * u + e[5] * v + e[9] * z + e[13]) / w) * height) / 2
    left = Math.min(left, px)
    right = Math.max(right, px)
    top = Math.min(top, py)
    bottom = Math.max(bottom, py)
  }
  if (behind === 8) return false
  if (behind) {
    // The box crosses the eye plane. Its projection may cover the viewport.
    near = -1
    far = 1
    left = top = 0
    right = width
    bottom = height
  }
  if (right <= 0 || bottom <= 0 || left >= width || top >= height) return false
  area.near = Math.min(area.near ?? Infinity, near)
  area.far = Math.max(area.far ?? -Infinity, far)
  area.left = Math.min(area.left, left)
  area.right = Math.max(area.right, right)
  area.top = Math.min(area.top, top)
  area.bottom = Math.max(area.bottom, bottom)
  return true
}

// A stable, padded crop saves texture bandwidth without resizing the canvas
// on every small movement. Use the entire viewport while panning or zooming.
export function tramRegion(w: number, h: number, area: Bounds, previous?: Region): Region {
  const l = clamp(area.left, 0, w)
  const r = clamp(area.right, 0, w)
  const t = clamp(area.top, 0, h)
  const b = clamp(area.bottom, 0, h)
  if (l >= r || t >= b) return { x: 0, y: 0, width: 0, height: 0 }
  const size = (span: number, limit: number) => Math.min(limit, Math.ceil((span + 64) / 64) * 64)
  const width = size(r - l, w),
    height = size(b - t, h)
  if (
    previous &&
    previous.x <= l &&
    previous.y <= t &&
    previous.x + previous.width >= r &&
    previous.y + previous.height >= b &&
    previous.x + previous.width <= w &&
    previous.y + previous.height <= h &&
    previous.width * previous.height <= width * height * 1.65
  )
    return previous
  const x = clamp(Math.floor((l + r - width) / 2), 0, w - width)
  const y = clamp(Math.floor((t + b - height) / 2), 0, h - height)
  return { x, y, width, height }
}

export function clipCamera(out: Matrix4, full: Matrix4, w: number, h: number, region: Region) {
  const { x, y, width, height } = region
  out.makeScale(w / width, h / height, 1)
  out.setPosition((w - 2 * x) / width - 1, 1 - (h - 2 * y) / height, 0)
  return out.multiply(full)
}

// The transparent vehicle canvas has its own depth buffer. Use most of it for
// the visible fleet, leaving the screen projection and map landmarks unchanged.
export function fitDepth(camera: Matrix4, { near, far }: Bounds) {
  if (near == null || far == null) return
  const range = far - near
  if (!(range > 0 && range < 1.6)) return
  const e = camera.elements
  const midpoint = near + range / 2
  const gain = Math.min(1.7 / range, 1e5)
  for (let i = 2; i < 16; i += 4) e[i] = (e[i] - e[i + 1] * midpoint) * gain
}
