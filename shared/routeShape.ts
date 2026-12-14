import type { Coord } from './types'

// Gaps use vertex indices and include both endpoints. A schematic shape
// without gaps has no matched sections (including on older servers).
export type Gap = [first: number, last: number]
export interface RouteShape {
  path: Coord[]
  schematic: boolean
  gaps?: Gap[]
}

export function hasAlignment(shape: RouteShape) {
  return !shape.schematic || !!shape.gaps?.length
}

export function cutShape(shape: RouteShape, from: number, to: number): RouteShape {
  const full = from === 0 && to === shape.path.length - 1
  const path = full ? shape.path : shape.path.slice(from, to + 1)
  if (!shape.schematic || !shape.gaps?.length) return { path, schematic: shape.schematic }
  const clipped: Gap[] = []
  for (const [a, b] of shape.gaps) {
    const left = Math.max(a, from)
    const right = Math.min(b, to)
    if (left < right) clipped.push([left - from, right - from])
  }
  if (!clipped.length) return { path, schematic: false }
  if (clipped.length === 1 && clipped[0][1] - clipped[0][0] === to - from)
    return { path, schematic: true }
  return { path, schematic: true, gaps: clipped }
}

export function routeSegments({ path, schematic, gaps }: RouteShape, color: string) {
  if (!schematic || !gaps?.length) return [{ path, color, dashed: schematic }]
  const segments: { path: Coord[]; color: string; dashed: boolean }[] = []
  let i = 0
  for (const [a, b] of gaps) {
    if (a > i) segments.push({ path: path.slice(i, a + 1), color, dashed: false })
    segments.push({ path: path.slice(a, b + 1), color, dashed: true })
    i = b
  }
  if (i < path.length - 1) segments.push({ path: path.slice(i), color, dashed: false })
  return segments
}
