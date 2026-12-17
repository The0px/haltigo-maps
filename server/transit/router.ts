import type { Language } from '../../shared/i18n'
import type { Connection, JourneyResult, TransitLeg, TransitRequests } from '../../shared/transit'
import { cutShape } from '../../shared/routeShape'
import { movingService, type Disruption } from '../../shared/transit'
import { viewTrip } from './explore'
import { canBoard, canExit } from './schema'
import {
  arr,
  scheduled,
  dep,
  info,
  matches,
  serves,
  platformStop,
  type Belgium,
  type Day,
  type Node,
  type Pattern,
  type Run,
  type Schedule,
} from './network'
import { geometryFor } from './geometry'
import { callTime } from './realtime'
import { distance } from '../../shared/geo'
import { stationEntrances } from '../../shared/stationAccess'
import type { Coord } from '../../shared/types'
import type { FootGraph } from '../foot'

type Request = TransitRequests['plan'][0]
type Walk = { metres: number; walk: number; access?: Coord }
type Step = { time: number; node: Node; link: Walk; prev?: Hop }
type Hop = { run: Run; start: number; end: number; prev: Step; time: number; node: Node }
type Solution = { hop: Hop; last: Walk; time: number; count: number }

const horizon = 12 * 3600
// These are conservative planning distances between nearby stops. The actual
// pavement route is requested only for the journey a rider opens.
function foot(metres: number, speed: number): Walk {
  const d = Math.round(metres * 1.32)
  return { metres: d, walk: Math.ceil(d / speed) }
}
// A line chosen by the rider can be farther away than the automatic
// search radius. Only widen access, never the walk between two vehicles.
function ends(net: Belgium, side: 'from' | 'to', request: Request, graph?: FootGraph) {
  const endpoint = request[side]
  const targets = new Map<Node, Walk>()
  const named = 'stop' in endpoint ? net.stop(endpoint.stop) : undefined
  const point = 'coord' in endpoint ? endpoint.coord : named?.stop.coord
  if (!point) return targets
  const pinned = named && serves(named, request)
  const extended = !pinned && (request.line || request.mode === 'metro')
  const close = net.nearby(point, extended ? 4000 : named ? 380 : 1450, request)
  const entries: { node: Node; access: Coord }[] = []
  for (const { node, metres } of close) {
    if (pinned && node !== named && node.agency === named.agency) continue
    if (extended && (targets.size >= 8 || metres > close[0].metres + 1500)) break
    if (targets.size >= 16 && !node.stop.modes.includes('train') && !node.stop.modes.includes('metro'))
      continue
    targets.set(node, foot(metres, request.speed))
    if (graph && metres >= 15) {
      const entrances = stationEntrances(node.stop.id.replace(/^tec:tec:/, 'tec:'))
      for (const access of entrances.length ? entrances : [node.stop.coord])
        entries.push({ node, access })
    }
  }
  if (!graph || !entries.length) return targets
  // One street search per endpoint, including all entrances. The reverse
  // table approaches the address from the station on one-way footpaths.
  const table = graph.search(
    {
      origin: point,
      points: entries.map((e) => e.access),
      mode: side,
      pace: request.speed < 1.18 ? 'relaxed' : request.speed > 1.45 ? 'brisk' : 'normal',
    },
    true,
  )
  if (Array.isArray(table)) {
    const measured = new Map<Node, Walk>()
    entries.forEach(({ node, access }, i) => {
      const result = table[i]
      if (!result || (measured.get(node)?.walk ?? Infinity) <= result.duration) return
      measured.set(node, {
        walk: result.duration,
        metres: Math.round(result.distance),
        access,
      })
    })
    for (const [node, link] of measured) targets.set(node, link)
  }
  return targets
}

function accessTime(link: Walk, margin: number) {
  return link.walk ? link.walk + margin : 0
}

function describe(
  solution: Solution,
  reverse: boolean,
  lang: Language,
  now: number,
  margin: number,
): Connection {
  const alerts = new Map<string, Disruption>()
  const hops: Hop[] = []
  for (let h: Hop | undefined = solution.hop; h; h = h.prev.prev) hops.push(h)
  if (!reverse) hops.reverse()
  const legs = hops.map(({ run, start, end, prev }, i): TransitLeg => {
    const p = run.pattern,
      { geometry: shape, platforms } = geometryFor(run)
    const call = (i: number) => ({ stop: platformStop(p, i, lang, platforms[i]), ...callTime(run, i) })
    const from = call(start)
    const to = call(end)
    // Report the inbound vehicle even before the passenger gets on. Send
    // just the short motion trace, never a second copy of the full line.
    const active = dep(run, 0) <= now + 300 && to.arrival >= now && from.departure >= now - 60
    const vehicle = active ? movingService(viewTrip(run, lang, now), now) : undefined
    const live = p.agency.rt?.status(
      lang,
      [p.route],
      new Set(p.nodes.slice(start, end + 1).map((node) => node.id)),
    )
    if (Math.abs(from.departure - now) < 10 * 3600)
      for (const alert of live?.alerts ?? [])
        if (!alert.network) alerts.set(alert.title + '\n' + alert.detail, alert)
    const updatedAt = from.status === 'updated' || to.status === 'updated' ? live?.time : undefined
    const walk = reverse ? (i ? hops[i - 1].prev.link : solution.last) : prev.link
    return {
      ...info(run, lang),
      start,
      end,
      from,
      to,
      updatedAt,
      vehicle,
      ...walk,
      ...cutShape(shape, shape.offsets[start], shape.offsets[end]),
    }
  })
  const last = reverse ? hops.at(-1)!.prev.link : solution.last
  return {
    legs,
    alerts: alerts.size ? [...alerts.values()].slice(0, 5) : undefined,
    departure: legs[0].from.departure - accessTime(legs[0], margin),
    arrival: legs.at(-1)!.to.arrival + last.walk,
    ...last,
  }
}

export function connections(
  net: Belgium,
  request: Request,
  lang: Language,
  now: number,
  graph?: FootGraph,
): JourneyResult {
  const { arriveBy: back, at, speed, margin } = request
  const sign = back ? -1 : 1
  const first = ends(net, back ? 'to' : 'from', request, graph)
  const last = ends(net, back ? 'from' : 'to', request, graph)
  const low = back ? Math.max(now, at - horizon) : at,
    high = back ? at : at + horizon
  const dates = new Map<Schedule, Day[]>()
  for (const a of net.agencies)
    if (!request.operator || request.operator === a.id) {
      const window = a.window(low, high)
      if (window.length) dates.set(a, window)
    }
  const checked = [...dates.keys()].map((a) => a.id)
  if (!first.size || !last.size || low >= high) return { journeys: [], checked }
  const destination = [...last.keys()][0].stop.coord
  const available = new Map<Pattern, Run[]>()
  function candidates(p: Pattern) {
    const found = available.get(p)
    if (found) return found
    const days = dates.get(p.agency)
    const active: Run[] = []
    if (days)
      for (const day of days) {
        for (let row = 0; row < p.data.length; row += p.width) {
          if (
            !scheduled(p, day, row) ||
            day.start + p.data[row + 2] > high + 1200 ||
            day.start + p.data[row + p.width - 2] < low - 7200
          )
            continue
          active.push({ pattern: p, row, day })
        }
      }
    available.set(p, active)
    return active
  }
  const solutions: Solution[] = []
  const usedFirst = new Set<string>()
  const identity = (run: Run) =>
    run.pattern.agency.id + '/' + run.pattern.id + '/' + run.row + '/' + run.day.date
  const deadline = performance.now() + 1400
  // Each round adds one ride. Walk links are expanded only immediately after
  // getting off, so short footpaths cannot chain into a cross-country walk.
  for (let alternative = 0; alternative < 3; alternative++) {
    const preferDirect = request.line && solutions[0]?.count === 1
    const best = new Map<Node, number>()
    let limit = back ? low : high
    let frontier: Step[] = []
    for (const [node, link] of first) {
      const time = at + sign * (back ? link.walk : accessTime(link, margin))
      best.set(node, time)
      frontier.push({ node, link, time })
    }
    let chosen: Solution | undefined
    for (let round = 1; round <= 5 && frontier.length; round++) {
      const reached = new Map<Node, Hop>()
      const boarded = new Map<Run, number>()
      frontier.sort((a, b) => sign * (a.time - b.time))
      for (const step of frontier) {
        if ((limit - step.time) * sign <= 0) continue
        if (performance.now() > deadline) break
        for (const { pattern: p, index: i } of step.node.services) {
          if (!(back ? canExit : canBoard)(p, i) || !matches(p.route, request)) continue
          let boarding = step
          const earlier = step.prev
          // Numbered bays share a timetable, yet changing platforms can take
          // several minutes. Charge the walk in both directions of the search.
          if (earlier && earlier.node === step.node && p.agency.id === 'delijn') {
            const platforms = p.agency.book.platforms
            const from = platforms[earlier.run.pattern.stops[back ? earlier.start : earlier.end]]
            const metres = distance(from.coord, platforms[p.stops[i]].coord)
            if (metres > 20) {
              const link = foot(metres, speed)
              const time = earlier.time + sign * (link.walk + margin)
              boarding = { ...step, link, time: sign * (time - step.time) > 0 ? time : step.time }
            }
          }
          let selected: Run | undefined,
            when = back ? -Infinity : Infinity
          const list = candidates(p)
          for (const run of list) {
            const planned = back ? arr(run, i) : dep(run, i)
            if (sign * (planned - boarding.time) < -7200 || sign * (planned - when) > 3600) continue
            const changes = p.agency.rt?.prediction(run.day.date, p, run.row)
            if (changes?.cancelled || changes?.calls[i]?.skipped) continue
            const adjusted = back ? changes?.calls[i]?.arrival : changes?.calls[i]?.departure
            const passage = p.agency.rt?.expected(run, i)
            if (!back && passage?.noBoard) continue
            const actual = adjusted ?? passage?.arrival ?? planned
            if (
              (actual - boarding.time) * sign < 0 ||
              (actual - when) * sign >= 0 ||
              sign * (limit - actual) < 0
            )
              continue
            if ((round === 1 || preferDirect) && usedFirst.size && usedFirst.has(identity(run))) continue
            selected = run
            when = actual
          }
          if (!selected) continue
          const visited = boarded.get(selected)
          if (visited != null && (visited - i) * sign <= 0) continue
          boarded.set(selected, i)
          const changes = p.agency.rt?.prediction(selected.day.date, p, selected.row)
          for (let j = i + sign; j >= 0 && j < p.nodes.length; j += sign) {
            if (visited != null && (j - visited) * sign > 0) break
            if (!(back ? canBoard : canExit)(p, j) || changes?.calls[j]?.skipped) continue
            const node = p.nodes[j]
            const planned = back ? dep(selected, j) : arr(selected, j)
            const adjusted = back ? changes?.calls[j]?.departure : changes?.calls[j]?.arrival
            const passage = p.agency.rt?.expected(selected, j)
            if (back && passage?.noBoard) continue
            const time = adjusted ?? passage?.arrival ?? planned
            if ((time - when) * sign <= 0 || (time - limit) * sign > 0) continue
            const old = reached.get(node)
            if (old && (time - old.time) * sign >= 0) continue
            const hop = {
              run: selected,
              start: Math.min(i, j),
              end: Math.max(i, j),
              prev: boarding,
              time,
              node,
            }
            reached.set(node, hop)
            const walk = last.get(node)
            if (walk) {
              const end = time + sign * (back ? accessTime(walk, margin) : walk.walk)
              if ((end - limit) * sign <= 0 && (!chosen || sign * (end - chosen.time) < 0)) {
                chosen = { hop, last: walk, time: end, count: round }
                limit = end
              }
            }
          }
        }
      }
      // For a line with a through service, show other direct departures before
      // asking the rider to change onto the very same vehicle one stop later.
      // Branches that need a transfer still get the normal multi-leg search.
      if (performance.now() > deadline || (preferDirect && chosen)) break
      const next = new Map<Node, Step>()
      function transfer(prev: Hop, node: Node, metres: number, min: number) {
        if (min < 0) return
        const link = foot(metres, speed)
        const train = node.stop.modes.includes('train') || prev.node.stop.modes.includes('train')
        const time = prev.time + sign * Math.max(min, train ? 240 : 60, link.walk + margin)
        const earlier = best.get(node)
        if ((time - limit) * sign >= 0 || (earlier != null && (time - earlier) * sign >= 0)) return
        if (distance(node.stop.coord, destination) / 100 > Math.abs(limit - time) + 45) return
        best.set(node, time)
        next.set(node, { time, node, prev, link })
      }
      for (const hop of reached.values()) {
        if ((limit - hop.time) * sign < 60) continue
        transfer(hop, hop.node, 0, hop.node.stop.transfer ?? 0)
        for (const { node, metres, min } of net.links(hop.node)) {
          const rule =
            back && node.agency === hop.node.agency
              ? (node.agency.transfers.get(node.id)?.get(hop.node.id) ?? 0)
              : min
          transfer(hop, node, metres, rule)
        }
      }
      frontier = [...next.values()]
    }
    if (!chosen) break
    solutions.push(chosen)
    let entry = chosen.hop
    while (entry.prev.prev) entry = entry.prev.prev
    usedFirst.add(identity(entry.run))
    if (performance.now() > deadline) break
  }
  const journeys = solutions
    .map((s) => describe(s, back, lang, now, margin))
    .filter(
      (j) =>
        j.departure >= low &&
        j.arrival <= high &&
        j.legs.every(
          (leg, i) =>
            leg.from.board &&
            leg.to.alight &&
            leg.from.departure < leg.to.arrival &&
            (!i || j.legs[i - 1].to.arrival + leg.walk + margin <= leg.from.departure),
        ),
    )
  return { journeys, checked }
}
