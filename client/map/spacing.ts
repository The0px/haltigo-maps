import type { MovingService } from '../../shared/transit'
import { proportions } from './dimensions'
import { fleetFor, footprint, stock, type Fleet } from '../../shared/fleet'
import type { Placement } from './convoy'

export function mapScale(
  name: Fleet,
  zoom: number,
  phone: boolean,
  focus: boolean,
  metresPerPixel: number,
) {
  const v = stock[name]
  return Math.max(0.96, (footprint(name, zoom, phone, focus) * metresPerPixel) / (v.unit * v.count))
}

export type Slot = {
  run: MovingService
  pose: Placement
  x: number
  y: number
  scale: number
}
export const runKey = (v: MovingService) => v.line.operator + '/' + v.day + '/' + v.ref

function box(slot: Slot) {
  const { run, pose, scale } = slot
  const name = fleetFor(run.line)
  const v = stock[name]
  const angle = (pose.heading * Math.PI) / 180
  const width = v.width * (name === 'bn' ? 1 : proportions(v, scale).width)
  return {
    ...slot,
    key: runKey(run),
    sin: Math.sin(angle),
    cos: Math.cos(angle),
    length: (v.unit * v.count * scale) / 2,
    width: (width * scale) / 2,
    priority: run.source === 'gps' ? 2 : run.source === 'network' ? 1 : 0,
    others: [] as MovingService[],
  }
}

type Box = ReturnType<typeof box>
function overlap(a: Box, b: Box, together: boolean) {
  const dx = a.x - b.x,
    dy = a.y - b.y
  if (Math.abs(dx) + Math.abs(dy) > (a.length + b.length) * 2.2) return false
  // Test in both vehicle frames, so parallel tracks can stay separate even
  // when the long dimension of a train spans several city blocks.
  const cos = Math.abs(a.sin * b.sin + a.cos * b.cos)
  const sin = Math.abs(a.sin * b.cos - a.cos * b.sin)
  const margin = (a.width + b.width) * (together ? 0.055 : 0)
  const hits = (p: Box, q: Box) =>
    Math.abs(dx * p.sin + dy * p.cos) < p.length + q.length * cos + q.width * sin + margin &&
    Math.abs(dx * p.cos - dy * p.sin) < p.width + q.width * cos + q.length * sin + margin
  return hits(a, b) && hits(b, a)
}

// A shared platform can host several services at the same reported point.
// Keep the original coordinates and make every service accessible from one pin.
export function groupVehicles(slots: Slot[], previous: ReadonlyMap<string, string>) {
  const groups: Box[] = []
  const owners = new Map<string, string>()
  const wasLead = (v: Box) => Number(previous.get(v.key) === v.key)
  for (const candidate of slots
    .map(box)
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        wasLead(b) - wasLead(a) ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
    )) {
    const old = previous.get(candidate.key)
    const head = groups.find((v) => overlap(v, candidate, old === v.key))
    if (head) head.others.push(candidate.run)
    else groups.push(candidate)
    owners.set(candidate.key, head?.key ?? candidate.key)
  }
  return { groups, owners }
}
