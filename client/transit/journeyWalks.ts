import { useEffect, useMemo, useReducer } from 'react'
import { distance } from '../../shared/geo'
import { language } from '../../shared/i18n'
import type { Connection } from '../../shared/transit'
import type { Coord, Walk, WalkingPace } from '../../shared/types'
import { route } from '../routing'
import { useStandard } from '../map/standard'

export type Crossing = { index: number; from: Coord; to: Coord }
export function crossings(journey: Connection, origin?: Coord, end?: Coord) {
  const links: Crossing[] = []
  let prev = origin
  const add = (index: number, to: Coord, seconds: number) => {
    if (prev && seconds > 0 && distance(prev, to) >= 15) links.push({ index, from: prev, to })
  }
  journey.legs.forEach((leg, i) => {
    add(i, leg.access ?? leg.from.stop.coord, leg.walk)
    prev = leg.to.stop.coord
  })
  prev = journey.access ?? prev
  if (end) add(journey.legs.length, end, journey.walk)
  return links
}

// Directions refine only the selected itinerary. Retain the train's real
// departure and the transfer margin, even when a footpath takes longer.
export function refineJourney(base: Connection, walks: Map<number, Walk>, margin: number) {
  const final = walks.get(base.legs.length)
  const legs = base.legs.map((leg, i) => {
    const step = walks.get(i)
    return step ? { ...leg, walk: step.duration, metres: step.distance } : leg
  })
  const atRisk = legs.some(
    (leg, i) => i > 0 && legs[i - 1].to.arrival + leg.walk + margin > leg.from.departure,
  )
  const walk = final?.duration ?? base.walk
  return {
    journey: walks.size
      ? {
          ...base,
          legs,
          departure: base.departure + base.legs[0].walk - legs[0].walk,
          arrival: legs.at(-1)!.to.arrival + walk,
          walk,
          metres: final?.distance ?? base.metres,
        }
      : base,
    atRisk,
  }
}
const key = (from: Coord, to: Coord) => from.join(',') + '>' + to.join(',')
type Result = { controller: AbortController; task: Promise<Walk>; walk?: Walk; failed?: boolean }

// This pool belongs to a single open search. Polls and the preview button
// share in-flight work. No addresses or directions go into persistent storage.
export function useJourneyWalks(
  scope: object | null,
  base: Connection | undefined,
  origin: Coord | undefined,
  end: Coord | undefined,
  pace: WalkingPace,
  margin: number,
) {
  const google = useStandard()
  const lang = language()
  const [revision, notify] = useReducer((n: number) => n + 1, 0)
  const pool = useMemo(() => {
    const entries = new Map<string, Result>()
    function get(from: Coord, to: Coord, measured: boolean, retry = false) {
      const id = key(from, to)
      const prior = entries.get(id)
      if (prior && (!retry || !prior.failed)) return prior.task
      const controller = new AbortController()
      const task = route(from, to, controller.signal, pace, measured)
      const result: Result = { controller, task }
      entries.set(id, result)
      task.then(
        (walk) => {
          if (!controller.signal.aborted) {
            result.walk = walk
            notify()
          }
        },
        () => {
          if (!controller.signal.aborted) {
            result.failed = true
            notify()
          }
        },
      )
      return task
    }
    return { get, entries }
  }, [scope, lang, google, pace])
  useEffect(
    () => () => {
      for (const r of pool.entries.values()) r.controller.abort()
      pool.entries.clear()
    },
    [pool],
  )
  const links = useMemo(
    () => (scope && base ? crossings(base, origin, end) : []),
    [scope, base, origin, end],
  )
  const get = useMemo(
    () =>
      (from: Coord, to: Coord, retry = false) => {
        const id = key(from, to)
        const link = links.find((l) => key(l.from, l.to) === id)
        const measured = !!(
          base &&
          link &&
          (link.index === base.legs.length ? base.access : base.legs[link.index].access)
        )
        return pool.get(from, to, measured, retry)
      },
    [links, base, pool],
  )
  useEffect(() => {
    if (!links.length) return
    const handle = setTimeout(() => {
      for (const { from, to } of links) get(from, to)
    }, 360)
    return () => clearTimeout(handle)
  }, [links, get])
  return useMemo(() => {
    const walks = new Map<number, Walk>()
    let failed = false
    for (const { index, from, to } of links) {
      const item = pool.entries.get(key(from, to))
      if (item?.walk && (google || item.walk.source !== 'google')) walks.set(index, item.walk)
      if (item?.failed) failed = true
    }
    const result = base ? refineJourney(base, walks, margin) : undefined
    const mapped = Array.from(walks.values()).filter((w) => w.source === 'google')
    const notice = mapped.length
      ? { ...mapped[0], warnings: [...new Set(mapped.flatMap((w) => w.warnings ?? []))] }
      : undefined
    return { walks, failed, notice, get, journey: result?.journey, atRisk: result?.atRisk }
  }, [base, links, pool, margin, revision, google, get])
}
