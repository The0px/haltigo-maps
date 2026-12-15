import { tr } from '../shared/i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { distance } from '../shared/geo'
import { connections, type Access, type Journey } from '../shared/journey'
import type { Timetable } from '../shared/metro'
import type { Coord, Line, Place, Walk, WalkingPace } from '../shared/types'
import { footRequest } from './footRequest'
import { requestMapService } from './map/standard'
import { footPoint, stationReference } from './city/access'
import type { Fix } from '../shared/tracking'
import { walkProgress, type WalkProgress } from '../shared/walking'
import type { Fields } from './components/Planner'

type AccessPair = { start: Access[]; end: Access[] }
type Details = { toStation?: Walk; fromStation?: Walk; key: string }
const empty = { start: [], end: [] }
const none: Journey[] = []

type WalkAccess = { station: string; origin: Coord; remaining: number; atStation: boolean }

// Keep the most recent walking cost while the phone is underground. Guidance
// still sees the actual stale/poor reading, so it cannot announce invented turns.
export function walkingAccess(
  previous: WalkAccess | undefined,
  station: string,
  origin: Coord | undefined,
  reading: WalkProgress | undefined,
  metresFromStation: number,
): WalkAccess | undefined {
  if (!reading || !origin || !station) return
  const same = previous?.station === station && distance(previous.origin, origin) < 1
  if (same && previous.atStation && metresFromStation <= 55) return previous
  if (reading.source === 'gps')
    return {
      station,
      origin,
      remaining: Math.ceil(reading.duration / 15) * 15,
      atStation: reading.atStation,
    }
  if (same && reading.source !== 'off-route') return previous
}
const message = (err: unknown) => (err instanceof Error ? err.message : tr('Aucun chemin trouvé.'))
export async function access(
  tt: Timetable,
  place: Place,
  mode: 'from' | 'to',
  line: Line | undefined,
  signal: AbortSignal,
  fixedId?: string,
  pace: WalkingPace = 'normal',
) {
  const exact = place.station ? tt.data.stations[place.station] : undefined
  const fixed = fixedId && tt.data.stations[fixedId]
  if (!fixed && exact && (!line || exact.lines.includes(line)))
    return [{ station: exact, duration: 0, distance: 0 }]
  const all = fixed ? [fixed] : tt.closest(place.coord, line, mode === 'from')
  if (!all.length) throw new Error(tr('Aucune station disponible sur cette ligne.'))
  const nearest = distance(place.coord, all[0].coord)
  if (
    distance(place.coord, stationReference(all[0], place.coord)) < 19 &&
    (fixed || place.source === 'gps' || place.source === 'pin')
  ) {
    return [{ station: all[0], distance: 0, duration: 0 }]
  }
  const stops = all.filter((s) => distance(place.coord, s.coord) < nearest + 1600).slice(0, 7)
  const result = await footRequest(
    {
      origin: footPoint(place, all[0].coord),
      points: stops.map((s) => footPoint(s, place.coord)),
      mode,
      pace,
    },
    signal,
  )
  const candidates = result
    .flatMap((leg, i) => (leg ? [{ station: stops[i], ...leg }] : []))
    .sort((a, b) => a.duration - b.duration)
  if (!candidates.length) throw new Error(tr('Aucune station accessible à pied depuis ce point.'))
  return candidates.filter((c) => c.duration <= candidates[0].duration + 1200)
}
export async function route(
  origin: Coord,
  end: Coord,
  signal: AbortSignal,
  pace: WalkingPace = 'normal',
  measured = false,
) {
  signal.throwIfAborted()
  const googleMaps = !measured && (await requestMapService('directions'))
  return footRequest({ origin, points: [end], mode: 'route', pace }, signal, googleMaps)
}

// A local matrix finds candidate platforms without spending one request per
// stop. The chosen walk can take longer. Use it for both sides of a deadline.
export function atWalkingPace(choices: Access[], id?: string, path?: Walk) {
  if (
    !id ||
    !path ||
    !choices.some(
      (c) => c.station.id === id && (c.distance !== path.distance || c.duration !== path.duration),
    )
  )
    return choices
  return choices
    .map((c) => (c.station.id === id ? { ...c, distance: path.distance, duration: path.duration } : c))
    .sort((a, b) => a.duration - b.duration)
}

export function useRoutes(
  tt: Timetable,
  at: number,
  fields: Fields,
  line: Line | undefined,
  enabled: boolean,
  margin: number,
  walking: boolean,
  fix?: Fix,
  arriveBy?: number,
  pace: WalkingPace = 'normal',
) {
  const { origin, destination } = fields
  const [pair, setPair] = useState<AccessPair>()
  const [error, setError] = useState('')
  const [detailError, setDetailError] = useState('')
  const [details, setDetails] = useState<Details>()
  const [journeyId, setJourneyId] = useState('')
  const [stationId, setStationId] = useState('')
  const [override, setOverride] = useState('')
  const [version, setVersion] = useState(0)
  const fixedId = walking ? stationId : override
  function selectStation(id: string) {
    setStationId(id)
    setJourneyId('')
    setDetailError('')
    if (override || (id && !pair?.start.some((s) => s.station.id === id))) {
      if (id !== override) {
        setPair(undefined)
        setOverride(id)
      }
    }
  }
  const index = useRef(tt)
  index.current = tt
  useEffect(() => {
    if (!enabled || !origin) {
      setPair(undefined)
      setError('')
      setDetails(undefined)
      setDetailError('')
      setJourneyId('')
      setStationId('')
      setOverride('')
      return
    }
    const signal = new AbortController()
    setError('')
    if (
      (origin.station && origin.station === destination?.station) ||
      (destination && distance(origin.coord, destination.coord) < 4)
    ) {
      setPair(empty)
      setError(tr('Ton arrivée et ton départ coïncident. Sélectionne une autre adresse.'))
      return
    }
    Promise.all([
      access(index.current, origin, 'from', line, signal.signal, fixedId, pace),
      destination
        ? access(index.current, destination, 'to', line, signal.signal, undefined, pace)
        : Promise.resolve([]),
    ])
      .then(([start, end]) => {
        if (!signal.signal.aborted) setPair({ start, end })
      })
      .catch((e) => {
        if (!signal.signal.aborted) {
          setPair(empty)
          setError(message(e))
        }
      })
    return () => signal.abort()
  }, [enabled, origin, destination, line, version, fixedId, pace])
  const watched = tt.data.stations[stationId]
  const reference = watched && fix ? stationReference(watched, fix.coord) : watched?.coord
  const lastAccess = useRef<WalkAccess | undefined>(undefined)
  const walkState = useMemo(
    () => (walking && enabled ? walkProgress(details?.toStation, at, fix, reference) : undefined),
    [walking, enabled, details, at, fix, reference],
  )
  const progress = walkingAccess(
    lastAccess.current,
    stationId,
    origin?.coord,
    walkState,
    fix && reference ? distance(reference, fix.coord) : Infinity,
  )
  useEffect(() => {
    lastAccess.current = progress
  }, [progress])
  const remaining = progress?.remaining
  const atStation = !!progress?.atStation
  const effective = useMemo(() => {
    if (!pair) return
    let start = stationId ? pair.start.filter((a) => a.station.id === stationId) : pair.start
    if (!start.length && !walking) start = pair.start
    if (walking && remaining != null)
      start = start.map((a) => ({ ...a, distance: atStation ? 0 : a.distance, duration: remaining }))
    return { ...pair, start }
  }, [pair, stationId, remaining, walking, atStation])
  const tick = Math.floor(at / 15)
  const options = useMemo(
    () =>
      !destination || !effective ? none : connections(tt, at, { ...effective, line, margin, arriveBy }),
    [tt, effective, destination, tick, line, margin, arriveBy],
  )
  // Remove a departure immediately when reaching it is no longer possible, even
  // between timetable refreshes. The other proposals already meet the deadline.
  const routes = arriveBy == null ? options : options.filter((j) => j.leave >= at)

  const selected = routes.find((j) => j.id === journeyId) ?? routes[0]
  // A missed departure must not erase a walk already in progress.
  const accessPoint = selected?.start ?? (!destination || walking ? effective?.start[0] : undefined)
  const departCoord = accessPoint && origin && footPoint(accessPoint.station, origin.coord)
  const arriveCoord = selected && destination && footPoint(selected.end.station, destination.coord)
  const startCoord = origin && departCoord && footPoint(origin, departCoord)
  const endCoord = destination && arriveCoord && footPoint(destination, arriveCoord)
  const startWalk = !!pair?.start.find((a) => a.station.id === accessPoint?.station.id)?.duration
  const endWalk = !!selected?.end.duration
  const key = JSON.stringify([startCoord, departCoord, arriveCoord, endCoord, pace])
  useEffect(() => {
    if (!enabled || !startCoord || !departCoord) return
    const c = new AbortController()
    setDetailError('')
    Promise.allSettled([
      startWalk ? route(startCoord, departCoord, c.signal, pace) : undefined,
      endCoord && arriveCoord && endWalk ? route(arriveCoord, endCoord, c.signal, pace) : undefined,
    ]).then(([toStation, fromStation]) => {
      if (c.signal.aborted) return
      const before = toStation.status === 'fulfilled' ? toStation.value : undefined
      const after = fromStation.status === 'fulfilled' ? fromStation.value : undefined
      setDetails({ toStation: before, fromStation: after, key })
      if (!walking)
        setPair((prev) => {
          if (!prev || prev !== pair) return prev
          const start = atWalkingPace(prev.start, accessPoint?.station.id, before)
          const end = atWalkingPace(prev.end, selected?.end.station.id, after)
          return start === prev.start && end === prev.end ? prev : { start, end }
        })
      const missing =
        toStation.status === 'rejected' && fromStation.status === 'rejected'
          ? tr('Les deux chemins à pied sont indisponibles')
          : toStation.status === 'rejected'
            ? tr('Le chemin à pied vers la station est indisponible')
            : fromStation.status === 'rejected'
              ? tr('Le chemin à pied depuis la station est indisponible')
              : ''
      setDetailError(missing ? missing + tr('. Les durées de marche sont incluses.') : '')
    })
    return () => c.abort()
  }, [enabled, key, startWalk, endWalk, version])
  return {
    pair: effective ?? pair,
    candidates: pair?.start,
    atStation,
    selected,
    accessPoint,
    routes,
    walkState,
    stationId,
    details: details?.key === key || (walking && accessPoint) ? details : undefined,
    selectJourney: setJourneyId,
    selectStation,
    error,
    detailError,
    loading: !error && (!pair || (!!accessPoint && details?.key !== key && !(walking && details))),
    retry: () => {
      setError('')
      setDetailError('')
      setPair(undefined)
      setVersion((n) => n + 1)
    },
  }
}
export type RouteState = ReturnType<typeof useRoutes>
