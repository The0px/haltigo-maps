import type { Coord, Place, Station } from '../../shared/types'
import { distance } from '../../shared/geo'
import { coordinates, offset, place } from './space'
import { stationAccess } from '../../shared/stationAccess'
export { stationEntrances, palaisAccess, waterlooAccess } from '../../shared/stationAccess'

// The façade faces Place Verte. The approach is on the footway, with
// a separate sight line to the recessed doors under the glass corner.
export const shoppingCentre = place(-304, 502, -65)
export const placeVerte = (block = shoppingCentre) => offset(block, 52.46, 0, -52.98)
const doors = offset(placeVerte(), 50, 0, 6.55)
const approach = coordinates(offset(doors, 0, 0, -5.27))
export function shoppingDoor(target: Coord, end: Coord) {
  if (distance(target, approach) < 1 && distance(end, approach) < 3) return coordinates(doors)
}

function nearest(id: string | undefined, point: Coord) {
  const doors = id && stationAccess(id)
  if (doors)
    return doors.reduce((best, p) =>
      distance(p.approach, point) < distance(best.approach, point) ? p : best,
    )
}

export function footPoint(point: Station | Place, toward: Coord) {
  return nearest('id' in point ? point.id : point.station, toward)?.approach ?? point.coord
}

// At zero walking distance a recalculation has no path. Recognise both the
// platform and the closest entrance, even if the original route used another.
export function stationReference(station: Station, position: Coord) {
  const entrance = footPoint(station, position)
  return distance(entrance, position) < distance(station.coord, position) ? entrance : station.coord
}

export function entryAt(stationId: string | undefined, end: Coord) {
  const entrance = nearest(stationId, end)
  if (entrance && distance(entrance.approach, end) < 12 && distance(entrance.door, end) > 0.5)
    return entrance.door
}
