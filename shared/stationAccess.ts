import type { Coord, Station } from './types'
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

// OSM railway=subway_entrance nodes that are explicit members of each
// Charleroi stop_area. Do not assign an unlinked door to the closest platform.
const mapped: [string, Coord[]][] = [
  [
    'tec:s-charleroijansonm',
    [
      [4.4514386, 50.4126136],
      [4.4518661, 50.4138693],
    ],
  ],
  [
    'tec:s-charleroiouestm',
    [
      [4.4373596, 50.4116772],
      [4.4377562, 50.4120191],
    ],
  ],
  [
    'tec:s-charleroiparcm',
    [
      [4.4483373, 50.4090565],
      [4.4493125, 50.4100192],
    ],
  ],
  [
    'tec:s-charleroisamaritainem',
    [
      [4.4605236, 50.4197417],
      [4.462027, 50.4201519],
    ],
  ],
  ['tec:s-fontainelevequefontainem', [[4.3263047, 50.4068567]]],
  ['tec:s-fontainelevequeparadism', [[4.3373977, 50.4051319]]],
  ['tec:s-gillygazomtrem', [[4.474731, 50.422113]]],
  ['tec:s-gillygillym', [[4.4786033, 50.4234499]]],
  ['tec:s-goutrouxmorgniesm', [[4.3640966, 50.4041611]]],
]
for (const [id, points] of mapped)
  approaches.set(
    id,
    points.map((door) => ({ door, approach: door })),
  )

export function stationAccess(id: string) {
  return approaches.get(id)
}

export function stationEntrances(id: string) {
  return approaches.get(id)?.map(({ approach }) => approach) ?? []
}

export function accessPoints(station: Station) {
  const entries = stationEntrances(station.id)
  return entries.length ? entries : [station.coord]
}
