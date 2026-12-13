import { clamp, track } from '../../shared/geo'
import { rounded, type Rail, type Span } from '../map/railNetwork'
import { coordinates, location } from '../city/space'
import { design } from './stations'

type Survey = NonNullable<Rail['survey']>
type Extension = { buffer: boolean; path: [number, number][]; portal?: [number, number] }

// Short, mapped sight lines past the last stop node. The first point
// identifies the correct end of a route, the others lead into the yard.
const extensions: Extension[] = [
  {
    buffer: false,
    path: [
      [-567, 99],
      [-571, 114],
      [-584, 155],
      [-588, 179],
      [-596, 210],
      [-602, 231],
      [-608, 251],
      [-614, 270],
    ],
    portal: [-584, 155],
  },
  {
    buffer: true,
    path: [
      [-469, 764],
      [-477, 767],
      [-493, 769],
      [-507, 768],
      [-519, 765],
      [-533, 767],
      [-549, 765],
      [-603, 756],
    ],
  },
  {
    buffer: true,
    path: [
      [-329, -7244],
      [-326, -7248],
    ],
  },
  {
    buffer: false,
    path: [
      [4090, -2064],
      [4108, -2073],
      [4119, -2073],
      [4130, -2067],
      [4138, -2058],
      [4140, -2045],
      [4137, -2034],
      [4130, -2027],
      [4121, -2022],
      [4062, -2027],
      [4043, -2029],
      [4030, -2028],
      [4013, -2023],
      [4001, -2018],
    ],
  },
  {
    buffer: true,
    path: [
      [-12294, 691],
      [-12315, 691],
      [-12336, 692],
      [-12369, 693],
      [-12388, 696],
      [-12401, 700],
      [-12412, 707],
      [-12421, 716],
      [-12427, 727],
      [-12441, 751],
      [-12459, 797],
      [-12472, 828],
      [-12488, 868],
    ],
  },
]

// Match a continuous subsequence, never a set of independently nearest
// stops. The latter can jump a station at staggered platforms. A shortened
// service may start or end partway along the mapped route.
function firstQuay({ path, offsets, platforms }: Survey) {
  let best = -1,
    score = Infinity
  for (let start = 0; start + offsets.length <= platforms.length; start++) {
    let max = 0,
      sum = 0
    for (const [i, s] of offsets.entries()) {
      const delta = Math.abs(s - path.lengths[platforms[start + i][0]])
      max = Math.max(max, delta)
      sum += delta
    }
    if (max < 325 && sum < score && sum < offsets.length * 140) {
      best = start
      score = sum
    }
  }
  return best
}

// Map progress to the centre of each direction's own OSM platform rather
// than the common stop used to draw the network. Only the scenery uses this
// transformation. Timings, GPS fixes and notification distances are untouched.
function align(rail: Rail, ref: Survey): Rail {
  const start = firstQuay(ref)
  if (start < 0 || !rail.names || ref.offsets.length !== rail.offsets.length) return rail
  const [x, z] = location(ref.path.at(ref.path.total))
  const extra = extensions.find(({ path: [[u, v]] }) => Math.hypot(u - x, v - z) < 4)
  const tail = extra?.path.slice(1).map(([x, z]) => coordinates({ x, z })) ?? []
  const path = track(rounded([...ref.path.coords, ...tail], 16))
  const offsets: number[] = [],
    halfLengths: number[] = []
  for (const [i, name] of rail.names.entries()) {
    const [node, lon, lat, half] = ref.platforms[start + i]
    const anchor = path.project(ref.path.coords[node]).offset
    const centre = path.project([lon, lat], Math.max(0, anchor - 105), Math.min(path.total, anchor + 60))
    if (centre.distance > 25 || (i > 0 && centre.offset - offsets[i - 1] < 35)) return rail
    offsets.push(centre.offset)
    halfLengths.push(clamp(half, design(name, rail.line).canopy === 'street' ? 15 : 21, 86))
  }
  const along = (s: number) => path.project(ref.path.at(s)).offset
  const spans = (pairs: Span[]) =>
    pairs.map(([a, b]): Span => [along(a), along(b)]).filter(([a, b]) => b > a)
  const tunnels = spans(ref.tunnels)
  const single = spans(ref.junctions)
  const switches = ref.junctions.filter(([a, b]) => a === b).map(([s]) => along(s))
  // The two M3 directions serve different streets around Gosselies.
  if (rail.line === 'M3' && switches.length === 2) single.push([switches[0], switches[1]])
  // On the M4, the tracks cross between Waterloo and Samaritaine.
  // Both directions use the left-hand track on the Soleilmont side.
  let left: Span | undefined
  if (rail.line === 'M4' && switches.length === 1)
    left = path.at(0)[0] > path.at(path.total)[0] ? [0, switches[0]] : [switches[0], path.total]
  if (extra?.portal && tunnels.length) {
    const [x, z] = extra.portal
    tunnels.at(-1)![1] = path.project(coordinates({ x, z })).offset
  }
  // The cut-and-cover halls at Leernes and Morgnies have open side bays.
  // Model their covered platforms but keep the sky and trees visible.
  const enclosed = tunnels.filter(
    ([a, b]) =>
      b - a > 175 ||
      !offsets.some((s, i) => s >= a && s <= b && design(rail.names![i], rail.line).canopy === 'truss'),
  )
  // The straight tracks in the Palais hall stay level all the way to
  // the viaduct. Start the ramp beyond the far end of the platform.
  const upper = spans(ref.upper)
  const palais = rail.names.indexOf('Palais')
  if (palais >= 0) {
    const s = offsets[palais],
      limit = halfLengths[palais] + 8
    for (const interval of upper) {
      if (Math.abs(interval[0] - s) < 70) interval[0] = s - limit
      if (Math.abs(interval[1] - s) < 70) interval[1] = s + limit
    }
  }
  return {
    ...rail,
    path,
    offsets,
    schedule: rail.offsets,
    tunnels: enclosed,
    bridges: spans(ref.bridges),
    upper,
    cab: { halfLengths, buffer: extra?.buffer ?? false, single, left },
  }
}

const cache = new WeakMap<Rail, Rail>()
export function cabRoute(rail: Rail) {
  if (rail.cab || !rail.survey) return rail
  let cab = cache.get(rail)
  if (!cab) {
    cab = align(rail, rail.survey)
    cache.set(rail, cab)
  }
  return cab
}

export function trackLimit(rail: Rail) {
  return rail.cab ? rail.path.total : Infinity
}
