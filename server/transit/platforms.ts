import type { Coord } from '../../shared/types'
import type { Gap } from '../../shared/routeShape'
import { bearing, distance, mix, move, track, turnAngle, type Track } from '../../shared/geo'
import { railPosition, runningAxis } from './stationWays'
import type { Platform } from './schema'
import { boardingAxis } from '../../shared/platforms'

// Work outwards from a numbered stop in both directions. Each arm follows
// the actual rail until the first switch (the extract ends there). Join it
// tangentially to the published corridor without guessing a switch branch.
function measuredApproach(
  path: Track,
  at: number,
  before: number,
  after: number,
  stop: NonNullable<ReturnType<typeof railPosition>>,
) {
  const { point: coord, line, offset } = stop
  const gap = distance(path.at(at), coord)
  if (gap > 145) {
    // Timetable centroids sometimes lie a full platform length away.
    // Accept a large displacement only along an existing stretch of
    // rail. Beyond a terminus, also require a matching operator ID.
    if (gap > 345) return
    const hit = path.project(coord, at - Math.min(before, 360), at + Math.min(after, 360))
    if (hit.distance > (stop.id ? 42 : 14)) {
      if (!stop.id || (before && after) || (!before && !after)) return
      const origin = path.at(at)
      const direction = bearing(path.at(at + (before ? -1 : 1) * Math.min(125, before || after)), origin)
      if (Math.abs(turnAngle(direction, bearing(origin, coord))) > 10) return
    }
  }
  const stationHeading = line.bearingAt(offset, 32)
  function arm(sign: -1 | 1, space: number) {
    if (!space) return { reach: 0, points: [] as Coord[], side: 0 }
    let previous = 0
    for (const range of [192, 284, 400, 525, 640]) {
      const reach = Math.min(range, space * 0.42)
      if (reach === previous || reach < 85) break
      previous = reach
      const end = path.at(at + reach * sign)
      const span = distance(coord, end)
      if (span < 78 || span < reach * 0.45 || span > reach * 1.65) continue
      const outward = bearing(coord, end)
      const side = Math.abs(turnAngle(stationHeading, outward)) <= 90 ? 1 : -1
      const length = Math.min(93, span * 0.39, side > 0 ? line.total - offset : offset)
      if (length < 8) continue
      const cut = offset + side * length
      const start = line.at(cut)
      const h1 = bearing(line.at(cut - side * Math.min(18, length)), start)
      const h2 = bearing(end, path.at(at + (reach + 36) * sign))
      const heading = bearing(start, end)
      const first = Math.abs(turnAngle(h1, heading)),
        last = Math.abs(turnAngle(heading, h2))
      if (first > 39 || last > 38 || Math.abs(turnAngle(h1, h2)) > 67) continue
      const points = side > 0 ? line.slice(offset, cut) : line.slice(cut, offset).reverse()
      points.shift()
      const d = distance(start, end) / 3
      const a = move(start, h1, d),
        b = move(end, h2, -d)
      const count = Math.ceil(Math.max(first, last) / 5)
      for (let i = 1; i < count; i++) {
        const t = i / count,
          middle = mix(a, b, t)
        points.push(mix(mix(mix(start, a, t), middle, t), mix(middle, mix(b, end, t), t), t))
      }
      return { reach, points, side }
    }
  }
  const left = arm(-1, before),
    right = arm(1, after)
  if (!left || !right) return
  if (left.side && left.side === right.side) {
    // A real reversal must also be present in the original network route.
    const arrival = bearing(path.at(at - left.reach), path.at(at))
    const departure = bearing(path.at(at), path.at(at + right.reach))
    if (Math.abs(turnAngle(arrival, departure)) < 144) return
  }
  return {
    coord,
    left: left.reach,
    right: right.reach,
    incoming: left.reach ? left.points.reverse() : undefined,
    outgoing: right.reach ? right.points : undefined,
  }
}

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
  measured?: ReturnType<typeof railPosition>,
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
  const surveyed = measured && runningAxis(measured, direction)
  let axis = surveyed ?? boardingAxis(station, direction)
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
  if (distance(axis.coord, centre) > (surveyed ? Math.min(reach * 0.49, 140) : 63)) return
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
  return {
    coord,
    incoming: incoming ? [incoming] : undefined,
    outgoing: outgoing ? [outgoing] : undefined,
    left,
    right,
  }
}

export function fitPlatforms(
  points: Coord[],
  indices: number[],
  stops: Coord[],
  missing: Gap[],
  identifiers?: Platform[],
) {
  const rail = track(points)
  const original = indices.map((i) => rail.lengths[i])
  const surveys = original.map((_, i) => identifiers?.[i] && railPosition(identifiers[i]))
  const gaps: Gap[] = []
  const path: Coord[] = []
  const offsets: number[] = []
  const open = (i: number) => !missing.some(([a, b]) => i >= a && i < b)
  // A station label can be at the opposite end of the platforms. If
  // the stopping point is already on this rail, shift the anchor along it
  // first. Never search past an adjacent call or across a missing section.
  const loc = original.map((s, i) => {
    const surveyed = surveys[i]
    if (!surveyed || distance(surveyed.point, points[indices[i]]) < 65) return s
    const arm = (space: number) => Math.min(350, space * 0.4)
    const from = i && open(i - 1) ? s - arm(s - original[i - 1]) : s
    const to = i + 1 < original.length && open(i) ? s + arm(original[i + 1] - s) : s
    if (from === to) return s
    const hit = rail.project(surveyed.point, from, to)
    const yaw = Math.abs(
      turnAngle(rail.bearingAt(hit.offset, 28), surveyed.line.bearingAt(surveyed.offset, 28)),
    )
    return hit.distance < 14 && Math.min(yaw, 180 - yaw) < 22 ? hit.offset : s
  })
  const aligned = loc.map((s, i) => {
    const before = i > 0 && open(i - 1) ? s - loc[i - 1] : 0
    const after = i + 1 < loc.length && open(i) ? loc[i + 1] - s : 0
    // At major termini the junction can be farther from the station. A
    // second, wider approach is accepted only with a measured platform.
    const surveyed = surveys[i]
    return (
      (surveyed && measuredApproach(rail, s, before, after, surveyed)) ??
      approach(rail, stops[i], s, before, after, 228, surveyed) ??
      approach(rail, stops[i], s, before, after, 385, surveyed)
    )
  })
  for (let i = 0; i < loc.length; i++) {
    const stop = aligned[i]
    if (i > 0) {
      const last = aligned[i - 1]
      const a = loc[i - 1] + (last?.right ?? 0)
      const b = loc[i] - (stop?.left ?? 0)
      if (last?.outgoing) path.push(...last.outgoing, rail.at(a))
      for (let j = rail.lowerBound(a + 0.5); j < points.length && rail.lengths[j] < b - 0.5; j++)
        path.push(points[j])
      if (stop?.incoming) path.push(rail.at(b), ...stop.incoming)
    }
    offsets.push(path.length)
    path.push(stop?.coord ?? (loc[i] === original[i] ? points[indices[i]] : rail.at(loc[i])))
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
