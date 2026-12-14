import type { Coord } from '../../shared/types'
import type { AreaTrack } from '../../shared/transit'
import { distance } from '../../shared/geo'
import { lineOffset } from '../../shared/railSurvey'
import { pathFor } from './geometry'
import { routeColor, type Pattern, type Node } from './network'

type Edge = { path: Coord[]; colors: Map<string, string> }
const byLength = (a: Pattern, b: Pattern) => b.nodes.length - a.nodes.length

// Draw a common track once per stop pair. Within a shared corridor each
// line gets its own stroke, in the same order as in the detailed map.
export function corridors(patterns: Set<Pattern>, nearby: Set<Node>): AreaTrack[] {
  const edges = new Map<string, Edge>()
  const local = [...patterns].filter(
    (p) => p.route.line.mode === 'metro' || p.route.line.mode === 'tram',
  )
  if (!local.length) return []
  const rails = local.sort(byLength)
  const selected = new Set<string>()
  let remaining = 6000
  for (const p of rails) {
    const { line } = p.route
    const id = line.id
    if (remaining <= 0 || selected.size >= 44) break
    for (let i = 1; i < p.nodes.length; i++) {
      const a = p.nodes[i - 1],
        b = p.nodes[i]
      if (a === b || (!nearby.has(a) && !nearby.has(b))) continue
      const key = p.agency.id + '/' + Math.min(a.id, b.id) + '/' + Math.max(a.id, b.id)
      let edge = edges.get(key)
      if (!edge) {
        const g = pathFor(p)
        if (g.schematic) break
        const start = g.offsets[i - 1],
          end = g.offsets[i]
        if (end <= start || end - start > 1200 || distance(a.stop.coord, b.stop.coord) > 4200) continue
        const path: Coord[] = []
        for (let j = start; j <= end; j++) {
          const [x, y] = g.path[j]
          if (j !== start && j !== end && distance(g.path[j], path.at(-1)!) < 2.8) continue
          path.push([Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6])
        }
        remaining -= path.length
        selected.add(p.agency.id + '/' + p.id)
        edges.set(key, (edge = { path, colors: new Map() }))
      }
      edge.colors.set(id, routeColor(line))
    }
  }
  const lines: AreaTrack[] = []
  for (const { path, colors } of edges.values()) {
    const hues = [...new Set([...colors.keys()].sort().map((id) => colors.get(id)!))].slice(0, 3)
    for (const [i, color] of hues.entries()) {
      lines.push({ path, color, offset: hues.length > 1 ? lineOffset(hues.length, i) * 0.7 : undefined })
    }
  }
  return lines
}
