import type { Coord } from '../../shared/types'
import type { Gap } from '../../shared/routeShape'
import { bearing, distance, move, track, turnAngle, type Track } from '../../shared/geo'
import { boardingAxis } from '../../shared/platforms'

// A schematic junction at the end of an Infrabel section is occasionally
// perpendicular to a platform. Keep the line outside the station untouched,
// including curves and real reversals, and anchor a short straight at the stop.
function approach(
  path: Track,
  station: Coord,
  at: number,
  before: number,
  after: number,
  reach: number,
) {
  const centre = path.at(at)
  if (distance(station, centre) > 85 || (!before && !after)) return
  const arm = (space: number) => Math.min(reach, 0.42 * space)
  const left = arm(before),
    right = arm(after)
  if ((left && left < 75) || (right && right < 75)) return
  const start = path.at(at - left)
  const end = path.at(at + right)
  const inbound = left ? bearing(start, centre) : bearing(centre, end)
  const outbound = right ? bearing(centre, end) : inbound
  const turn = turnAngle(inbound, outbound)
  const reversing = Math.abs(turn) > 144
  if (!reversing && Math.abs(turn) > 57) return
  const direction = inbound + (reversing ? turnAngle(inbound, outbound + 180) : turn) / 2
  let axis = boardingAxis(station, direction)
  if (!axis) {
    // When the platform footprint is absent, only repair an abrupt kink
    // inside an otherwise straight approach. Preserve the stop coordinate.
    if (reach > 228 || reversing || Math.abs(turn) > 25) return
    const err = (a: Coord, b: Coord) => Math.abs(turnAngle(direction, bearing(a, b)))
    const closeIn = path.at(at - 26),
      closeOut = path.at(at + 26)
    const beforeKink =
      left && (err(closeIn, centre) >= 12 || err(path.at(at - 71), path.at(at - 34)) > 15)
    const afterKink =
      right && (err(centre, closeOut) >= 12 || err(path.at(at + 34), path.at(at + 71)) > 15)
    if (!beforeKink && !afterKink) return
    if (
      (left && err(start, path.at(at - left / 2)) > 14) ||
      (right && err(path.at(at + right / 2), end) > 14)
    )
      return
    axis = { coord: centre, heading: direction, length: 150 }
  }
  if (distance(axis.coord, centre) > 63) return
  const { coord, heading, length } = axis
  const straight = Math.min(78, length * 0.34)
  const incoming = left ? move(coord, heading, -Math.min(straight, left * 0.44)) : undefined
  const outgoing = right
    ? move(coord, heading, (reversing ? -1 : 1) * Math.min(straight, right * 0.44))
    : undefined
  // Do not turn a bad match or a short spur into a new hairpin.
  if (incoming && Math.abs(turnAngle(heading, bearing(start, incoming))) > 26) return
  if (outgoing && Math.abs(turnAngle(reversing ? heading + 180 : heading, bearing(outgoing, end))) > 26)
    return
  return { coord, incoming, outgoing, left, right }
}

export function fitPlatforms(points: Coord[], indices: number[], stops: Coord[], missing: Gap[]) {
  const rail = track(points)
  const loc = indices.map((i) => rail.lengths[i])
  const gaps: Gap[] = []
  const path: Coord[] = []
  const offsets: number[] = []
  const open = (i: number) => !missing.some(([a, b]) => i >= a && i < b)
  const aligned = loc.map((s, i) => {
    const before = i > 0 && open(i - 1) ? s - loc[i - 1] : 0
    const after = i + 1 < loc.length && open(i) ? loc[i + 1] - s : 0
    // At major termini the junction can be farther from the station. A
    // second, wider approach is accepted only with a measured platform.
    return (
      approach(rail, stops[i], s, before, after, 228) ?? approach(rail, stops[i], s, before, after, 385)
    )
  })
  for (let i = 0; i < loc.length; i++) {
    const stop = aligned[i]
    if (i > 0) {
      const last = aligned[i - 1]
      const a = loc[i - 1] + (last?.right ?? 0)
      const b = loc[i] - (stop?.left ?? 0)
      if (last?.outgoing) path.push(last.outgoing, rail.at(a))
      for (let j = indices[i - 1] + 1; j < indices[i]; j++)
        if (rail.lengths[j] > a + 0.5 && rail.lengths[j] < b - 0.5) path.push(points[j])
      if (stop?.incoming) path.push(rail.at(b), stop.incoming)
    }
    offsets.push(path.length)
    path.push(stop?.coord ?? points[indices[i]])
  }
  for (const [a, b] of missing) gaps.push([offsets[a], offsets[b]])
  const completeGap = gaps.length === 1 && gaps[0][1] - gaps[0][0] === path.length - 1
  return {
    path,
    offsets,
    schematic: !!gaps.length,
    gaps: gaps.length && !completeGap ? gaps : undefined,
  }
}
