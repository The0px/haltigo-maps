import earcut from 'earcut'
import type { Batch } from './batch'
import type { dimensions } from './plan'
import type { Vec } from './space'

type Corner = { x: number; z: number; slopes: number[] }

// The bottom of four sloped planes describes a hip, including the ridge.
// Clip a triangle (closed) or a wall edge (open) against the same three seams.
function face(points: Corner[], side: number, closed: boolean) {
  for (let other = 0; other < 4 && points.length; other++) {
    if (other === side) continue
    const kept: Corner[] = []
    let prev = points[closed ? points.length - 1 : 0]
    let a = prev.slopes[side] - prev.slopes[other]
    for (const p of points) {
      const b = p.slopes[side] - p.slopes[other]
      if (a * b < 0) {
        const t = a / (a - b)
        kept.push({
          x: prev.x + (p.x - prev.x) * t,
          z: prev.z + (p.z - prev.z) * t,
          slopes: prev.slopes.map((value, i) => value + (p.slopes[i] - value) * t),
        })
      }
      if (b <= 0) kept.push(p)
      prev = p
      a = b
    }
    points = kept
  }
  return points
}

export function hipRoof(
  g: Batch,
  path: number[],
  { h, rise, hip }: ReturnType<typeof dimensions>,
  dx: number,
  dz: number,
  roof: string,
  wall: string,
) {
  let left = Infinity,
    right = -Infinity,
    near = Infinity,
    far = -Infinity
  const ring: Corner[] = []
  for (let i = 0; i < path.length; i += 2) {
    const x = path[i],
      z = path[i + 1],
      u = x * dx + z * dz,
      v = z * dx - x * dz
    left = Math.min(left, u)
    right = Math.max(right, u)
    near = Math.min(near, v)
    far = Math.max(far, v)
    ring.push({ x, z, slopes: [u, v] })
  }
  const half = (right - left) / 2,
    run = (far - near) * hip
  if (half < 0.05 || run < 0.05) return false
  for (const p of ring) {
    const [u, v] = p.slopes
    p.slopes = [(u - left) / half, (right - u) / half, (v - near) / run, (far - v) / run]
  }
  // Start with the actual footprint so a non-convex house keeps its recesses.
  const ids = earcut(path)
  const light = (dx + dz) * 0.154,
    cross = (dx - dz) * 0.154
  const shade = [-light, light, -cross, cross]
  const foot = (p: Corner): Vec => [p.x, h, p.z]
  for (let i = 0; i < 4; i++) {
    const top = (p: Corner): Vec => [p.x, h + rise * Math.min(1, Math.max(0, p.slopes[i])), p.z]
    for (let j = 0; j < ids.length; j += 3) {
      const polygon = face([ring[ids[j]], ring[ids[j + 1]], ring[ids[j + 2]]], i, true)
      for (let k = 2; k < polygon.length; k++)
        g.triangle(top(polygon[0]), top(polygon[k - 1]), top(polygon[k]), roof, 0.91 + shade[i])
    }
    for (let j = 0; j < ring.length; j++) {
      const [a, b] = face([ring[j], ring[(j + 1) % ring.length]], i, false)
      if (!b) continue
      const start = top(a),
        end = top(b)
      if (start[1] > h + 0.02 || end[1] > h + 0.02)
        g.quad(foot(a), foot(b), end, start, wall, 0.72, 0.91)
    }
  }
  return true
}
