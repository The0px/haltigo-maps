import surveyed from '../data/rails.json'
import type { Station, Coord, Line } from './types'
import { track, clamp } from './geo'
export type Span = [start: number, end: number]
const references = surveyed.map((r) => {
  const path = track(r.coords as Coord[])
  const distances = (spans: number[][]): Span[] =>
    spans.map(([a, b]) => [path.lengths[a], path.lengths[b]])
  return {
    line: r.line,
    path,
    platforms: r.platforms,
    tunnels: distances(r.tunnels),
    bridges: distances(r.bridges),
    upper: distances(r.upper),
    junctions: distances(r.junctions),
  }
})
// Match by line, direction and station order rather than relying on GTFS IDs staying stable.
// A new branch or a substantial detour keeps its published shape.
export function match(line: Line, stops: Pick<Station, 'coord'>[], scheduled: number[]) {
  for (const reference of references) {
    if (reference.line !== line) continue
    const points = stops.map((s) => reference.path.project(s.coord))
    if (
      points.every((p, i) => {
        if (p.distance > 115) return false
        if (!i) return true
        const length = p.offset - points[i - 1].offset
        const planned = scheduled[i] - scheduled[i - 1]
        return length > 25 && length > planned * 0.4 && length < planned * 1.8
      })
    )
      return { ...reference, offsets: points.map((p) => p.offset) }
  }
}

export function mapOffset(schedule: number[], offsets: number[], offset: number) {
  const i = schedule.findIndex((s, i) => i > 0 && s >= offset)
  if (i < 0) return offsets.at(-1)!
  const t = clamp((offset - schedule[i - 1]) / Math.max(0.01, schedule[i] - schedule[i - 1]), 0, 1)
  return offsets[i - 1] + t * (offsets[i] - offsets[i - 1])
}

// Smoothed tracks and the surveyed centreline can differ in length.
// Keep tunnel mouths, bridges and junctions relative to the same stop pair.
export function alignSpans(survey: number[], stops: number[], spans: Span[]) {
  const convert = (s: number) => mapOffset(survey, stops, s)
  return spans.map(([a, b]): Span => [convert(a), convert(b)]).filter(([a, b]) => b > a)
}

export const lineGap = (count: number) => (count > 2 ? 5.8 : 7)
export const lineOffset = (count: number, i: number) => (i - (count - 1) / 2) * lineGap(count)
