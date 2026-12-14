import type { Batch, Tile } from '../city/batch'
import { place, point, type Frame, type Vec } from '../city/space'

export const front = place(0, 0)
export const sides = [-1, 1] as const
export const graphite = '#212735'
export const alloy = '#a4abb2'
export const enamel = '#ede9df'

// Use the same perimeter for a recessed window, a gasket and a raised
// instrument. Each ring joins its neighbour with shared edges, no decals.
type Profile = [inset: number, depth: number, colour: string, light?: number]
export function trim(
  g: Batch,
  f: Frame,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  moulding: Profile[],
  fill?: string,
  tile?: Tile,
) {
  function perimeter([inset, depth]: Profile) {
    const a = w / 2 - inset,
      b = h / 2 - inset
    const r = Math.min(a, b, Math.max(radius - inset, radius * 0.26))
    const p = (u: number, v: number) => point(f, x + u, y + v, depth)
    return [
      p(-a + r, -b),
      p(a - r, -b),
      p(a, -b + r),
      p(a, b - r),
      p(a - r, b),
      p(-a + r, b),
      p(-a, b - r),
      p(-a, -b + r),
    ]
  }
  let edge = perimeter(moulding[0])
  for (let k = 1; k < moulding.length; k++) {
    const ring = moulding[k]
    const inner = perimeter(ring)
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8
      const value = (ring[3] ?? 1) * (1 - 0.3 * Math.cos((i * Math.PI) / 4))
      g.quad(edge[i], edge[j], inner[j], inner[i], ring[2], value)
    }
    edge = inner
  }
  if (!fill) return
  // The straight part of the panel carries the fabric or enamel.
  g.quad(edge[0], edge[1], edge[4], edge[5], fill, 0.72, 1.14, tile)
  g.quad(edge[1], edge[2], edge[3], edge[4], fill, 0.62, 1)
  g.quad(edge[7], edge[0], edge[5], edge[6], fill, 0.57, 0.94)
}

// A tube following a bent centreline. Average the two tangents at each
// elbow so the mitres close, including the handholds near the camera.
export function tube(g: Batch, path: Vec[], r: number, colour: string, n = 6) {
  const flat = path.every((p) => Math.abs(p[1] - path[0][1]) < 0.00001)
  const frontPlane = path.every((p) => Math.abs(p[2] - path[0][2]) < 0.00001)
  let last: Vec[] = []
  for (let i = 0; i < path.length; i++) {
    const [x, y, z] = path[i]
    const a = path[Math.max(0, i - 1)],
      b = path[Math.min(path.length - 1, i + 1)]
    const u = flat || frontPlane ? b[0] - a[0] : b[2] - a[2]
    const v = flat ? b[2] - a[2] : b[1] - a[1]
    const len = Math.hypot(u, v)
    const ring: Vec[] = []
    for (let j = 0; j < n; j++) {
      const t = (2 * Math.PI * j) / n,
        c = (r * Math.cos(t)) / len,
        s = r * Math.sin(t)
      ring.push(
        flat
          ? [x - v * c, y + s, z + u * c]
          : [x + (frontPlane ? -v * c : s), y + u * c, z + (frontPlane ? s : -v * c)],
      )
    }
    if (i)
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n
        const light = 0.84 + 0.42 * Math.cos((2 * Math.PI * (j + 0.8)) / n)
        g.quad(last[j], last[k], ring[k], ring[j], colour, light)
      }
    last = ring
  }
}

export function disc(
  g: Batch,
  f: Frame,
  x: number,
  y: number,
  d: number,
  r: number,
  colour: string,
  n = 12,
) {
  const at = (i: number) =>
    point(f, x + Math.sin((i * 2 * Math.PI) / n) * r, y + Math.cos((i * 2 * Math.PI) / n) * r, d)
  const center = point(f, x, y, d)
  for (let i = 0; i < n; i++) g.triangle(at(i), at(i + 1), center, colour, 0.68, 1.3)
}
