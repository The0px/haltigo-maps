import type { Coord, Place, Station } from '../../shared/types'
import { distance } from '../../shared/geo'
import { coordinates, offset, place } from './space'

// The entrance fronts and the extent of the roof are from the three
// mapped pavilions around square Jules Hiernaux. The two shorter sides
// of each concrete shell are different, glazed at the rear.
export const waterlooAccess = [
  { at: place(373.05, -559.46, 37.4), width: 3.66, length: 10.12 },
  { at: place(381.08, -552.72, 38.9), width: 3.39, length: 7.09 },
  { at: place(377.21, -644, 24.5), width: 3.88, length: 10.12 },
]

export const palaisAccess = place(-71.96, -281.9, -12.2)

// Approach on the public side of the entrance. The router still snaps to a
// connected path and reports any remaining gap. TEC boarding coordinates
// stay on the platform and remain the reference for trams and transfers.
type Entrance = { approach: Coord; door: Coord }
const approaches = new Map<string, Entrance[]>([
  [
    'tec:s-charleroipalaism',
    [
      {
        approach: coordinates(offset(palaisAccess, 0, 0, -12.5)),
        door: coordinates(offset(palaisAccess, 0, 0, -7.2)),
      },
    ],
  ],
  [
    'tec:s-charleroiwaterloom',
    waterlooAccess.map(({ at, length }) => ({
      approach: coordinates(offset(at, 0, 0, -length / 2 - 3.5)),
      door: coordinates(offset(at, 0, 0, -length / 2)),
    })),
  ],
])

export function stationEntrances(id: string) {
  return approaches.get(id)?.map(({ approach }) => approach) ?? []
}

function nearest(id: string | undefined, point: Coord) {
  const doors = id && approaches.get(id)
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
  if (entrance && distance(entrance.approach, end) < 12) return entrance.door
}
