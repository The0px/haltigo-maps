import { distance } from '../../shared/geo'
import { accessPoints } from '../../shared/stationAccess'
import { stopTile, type TransitStop } from '../../shared/transit'
import type { Coord, Station } from '../../shared/types'
import { metroDirectory } from '../metroDirectory'
import { transit } from '../transit/common'
import { localStop } from '../transit/favorites'
import type { PlansSearch } from './protocol'

export type NearbyStop = TransitStop & { metres: number }

export function metroStops(stations: Station[], line: string | undefined, at: Coord): TransitStop[] {
  return stations
    .filter((s) => !line || s.lines.includes(line))
    .map((s) => {
      const coord = accessPoints(s).reduce((a, b) => (distance(at, a) <= distance(at, b) ? a : b))
      return { ...localStop(s), name: s.name, coord }
    })
}
export function nearestStops(stops: TransitStop[], at: Coord): NearbyStop[] {
  return stops
    .map((s) => ({ ...s, metres: distance(s.coord, at) }))
    .filter((s) => s.metres <= 3000)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, 5)
}
export async function nearbyStops(
  { local, line, operator, mode }: PlansSearch,
  at: Coord,
  signal: AbortSignal,
) {
  const stops = local
    ? metroStops(Object.values(metroDirectory().stations), line, at)
    : await transit('stops', { tile: stopTile(at), operator, mode }, signal)
  return nearestStops(stops, at)
}
