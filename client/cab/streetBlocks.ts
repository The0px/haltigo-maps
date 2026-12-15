import type { Geometry } from 'geojson'
import type { Map as GlMap } from 'maplibre-gl'
import { Group, type MeshBasicMaterial, type Scene } from 'three'
import { clamp, distance } from '../../shared/geo'
import type { Coord } from '../../shared/types'
import { Batch } from '../city/batch'
import { surface, tree } from '../city/blocks'
import { partyWalls } from '../city/architecture'
import { bounds, seedAt, type Feature } from '../city/plan'
import { location, origin } from '../city/space'
import { platformsAt } from '../../shared/platforms'
import { avenue, structure } from '../city/streets'
import { dispose } from './camera'
import { building } from './facades'
import type { ServiceCourse } from '../../shared/serviceCourse'

type Outline = {
  layer: { id: string }
  geometry: Geometry
  properties: Record<string, unknown> | null
}
type XY = readonly [number, number]
type Block = { home: Feature; near: number; detail: boolean }
const rad = Math.PI / 180
const layers = [
  'flat-buildings',
  'water',
  'fields',
  'woods',
  'gardens',
  'park',
  'minor-roads',
  'main',
  'waterway',
  'rail',
  'city',
  'factories',
]
const grass: Record<string, string> = {
  woods: '#71916a',
  fields: '#aabc7a',
  park: '#83af68',
  gardens: '#95b47b',
}
const longitudeScale = (point: Coord) => Math.cos(point[1] * rad) / Math.cos(origin[1] * rad)

// Quantise neighbouring outlines on the same grid, independently of the
// moving camera. Buffered tiles can include an identical building twice.
function outline(vertices: number[][], closed: boolean) {
  const path: number[] = []
  for (const point of vertices) {
    const [u, v] = location([point[0], point[1]])
    const x = Math.round(u * 8) / 8,
      z = Math.round(v * 8) / 8
    if (!Number.isFinite(x + z)) return []
    if (path.at(-2) !== x || path.at(-1) !== z) path.push(x, z)
  }
  if (closed && path.length && path[0] === path.at(-2) && path[1] === path.at(-1)) path.length -= 2
  return path
}

function inside(path: number[], x: number, z: number) {
  let yes = false
  for (let i = 0, j = path.length - 2; i < path.length; j = i, i += 2) {
    const u = path[i],
      v = path[i + 1],
      a = path[j],
      b = path[j + 1]
    if (v > z !== b > z && x < u + ((z - v) * (a - u)) / (b - v)) yes = !yes
  }
  return yes
}

function front(path: number[], x: number, z: number) {
  let edge = 0,
    near = Infinity,
    longest = 0
  for (let i = 0; i < path.length; i += 2) {
    const j = (i + 2) % path.length
    const u = x - path[i],
      v = z - path[i + 1],
      dx = path[j] - path[i],
      dz = path[j + 1] - path[i + 1]
    const len = dx * dx + dz * dz
    const t = clamp((u * dx + v * dz) / (len || 1), 0, 1)
    const d = (u - t * dx) ** 2 + (v - t * dz) ** 2
    longest = Math.max(longest, len)
    if (d < near) {
      near = d
      edge = i / 2
    }
  }
  return { edge, near, longest }
}

// Some station canopies appear as solid buildings in the source tile.
// Suppress only low outlines that run inside a measured platform. Keep
// adjoining buildings, even if they share one wall with the station.
export function stationCanopies(eye: Coord, heading: number) {
  return platformsAt(eye, heading, 8).map((p) => {
    const [x, z] = location(p.center)
    const sin = Math.sin(p.direction * rad),
      cos = Math.cos(p.direction * rad)
    const factor = longitudeScale(eye)
    return (ring: number[]) => {
      let near = Infinity,
        far = -Infinity
      for (let i = 0; i < ring.length; i += 2) {
        const dx = (ring[i] - x) * factor,
          dz = ring[i + 1] - z
        if (Math.abs(dx * cos + dz * sin) > p.width / 2 + 2) return false
        const along = dx * sin - dz * cos
        near = Math.min(near, along)
        far = Math.max(far, along)
      }
      return Math.min(far, p.length / 2) - Math.max(near, -p.length / 2) > 5
    }
  })
}

// Work in the same east/south axes as the Charleroi streets. Only the free
// vector style is sampled. Google Maps is a separate display layer.
export function* streetPlan(
  features: Outline[],
  eye: Coord,
  track: XY[],
  clearance: number,
  canopies: ReturnType<typeof stationCanopies> = [],
) {
  const [x, z] = location(eye)
  const homes: Block[] = []
  const land: Feature[] = []
  const seen = new Set<string>()
  let count = 0
  for (const item of features) {
    const id = item.layer.id,
      geom = item.geometry
    if (item.properties?.brunnel === 'tunnel') continue
    const house = id === 'flat-buildings'
    if (house && Number(item.properties?.render_min_height) > 0) continue
    const polygon = geom.type === 'MultiPolygon' || geom.type === 'Polygon'
    const paths =
      geom.type === 'MultiPolygon'
        ? geom.coordinates.map((r) => r[0])
        : geom.type === 'Polygon'
          ? [geom.coordinates[0]]
          : geom.type === 'LineString'
            ? [geom.coordinates]
            : geom.type === 'MultiLineString'
              ? geom.coordinates
              : []
    for (const vertices of paths) {
      // OpenFreeMap groups thousands of polygons of the same height into
      // one feature. Yield within that feature as well as between layers.
      if (++count % 24 === 0) yield
      if (!vertices || vertices.length > 2000) continue
      const p = outline(vertices, polygon)
      if (p.length < (polygon ? 6 : 4)) continue
      const { left, right, top, bottom } = bounds(p)
      if (right < x - 221 || left > x + 221 || bottom < z - 221 || top > z + 221) continue
      const key = [id, left, right, top, bottom, p.length, p[0], p[1]].join('/')
      if (seen.has(key)) continue
      seen.add(key)
      if (!polygon) {
        land.push([
          id === 'rail' ? 'rail' : id === 'waterway' ? 'river' : id === 'main' ? 'avenue' : 'street',
          0,
          p,
        ])
      } else if (!house) {
        const terrain =
          id === 'factories' ? 'yard' : id === 'city' ? 'plaza' : id === 'water' ? 'water' : 'green'
        land.push([terrain, layers.indexOf(id), p])
      } else {
        const { near, edge, longest } = front(p, x, z)
        if (near > 220 ** 2 || longest < 1) continue
        // Some feeds approximate a corner with a straight segment. A
        // facade through the windscreen is worse than an omitted outline.
        const crosses = track.some(
          ([u, v]) =>
            u >= left - clearance &&
            u <= right + clearance &&
            v >= top - clearance &&
            v <= bottom + clearance &&
            (inside(p, u, v) || front(p, u, v).near < clearance ** 2),
        )
        if (crosses) continue
        const height = clamp(Number(item.properties?.render_height) || 8, 3, 80)
        if (height <= 12 && canopies.some((inside) => inside(p))) continue
        const use = String(item.properties?.class ?? '')
        const hall = /industrial|warehouse|hangar/.test(use)
        const home: Feature = [
          hall ? 'factory' : 'building',
          height,
          p,
          null,
          [
            edge,
            hall ? 'hall' : /retail|commercial/.test(use) ? 'shop' : height > 15 ? 'office' : 'house',
          ],
        ]
        homes.push({ home, near, detail: near < 90 ** 2 && p.length <= 56 && longest < 65 ** 2 })
      }
    }
    yield
  }
  homes.sort((a, b) => a.near - b.near)
  return { homes: homes.slice(0, 540), land }
}

function* build(
  group: Group,
  material: MeshBasicMaterial,
  features: Outline[],
  eye: Coord,
  course: ServiceCourse,
  s: number,
) {
  const track: XY[] = []
  for (let d = -230; d <= 230; d += 4) track.push(location(course.centerline(s + d)))
  const train = course.vehicle.kind === 'train'
  const canopies = train
    ? course.stops.flatMap((stop) =>
        Math.abs(stop - s) < 326 && course.aligned(stop)
          ? stationCanopies(course.centerline(stop), course.heading(stop))
          : [],
      )
    : []
  const { homes, land } = yield* streetPlan(features, eye, track, train ? 4.3 : 3.3, canopies)
  const [x, z] = location(eye)
  let plants = 0
  let g = new Batch()
  for (const feature of land) {
    const [kind, id, path] = feature
    if (kind === 'rail') {
      // The adjacent tracks come from the same vector tile as the map.
      // Their ballast sits below the high-detail running line.
      structure(g, feature)
    } else if (kind === 'yard' || kind === 'plaza') {
      // An urban railway station should not open onto a field. Keep these
      // base polygons below parks, streets, ballast and platform markings.
      const depot = kind === 'yard'
      surface(g, path, depot ? -0.428 : -0.44, depot ? '#aaa49c' : '#cbc4b9')
    } else if (kind === 'green' || kind === 'water') {
      const greenery = kind === 'green'
      const name = layers[id]
      surface(g, path, greenery ? -0.417 + id * 0.005 : -0.35, greenery ? grass[name] : '#549bc9')
      if (greenery && name !== 'fields' && plants < 90) {
        const { left, right, top, bottom } = bounds(path)
        const step = name === 'woods' ? 12 : 19
        for (
          let i = Math.ceil(Math.max(left, x - 125) / step) * step;
          i < Math.min(right, x + 125) && plants < 90;
          i += step
        )
          for (
            let j = Math.ceil(Math.max(top, z - 125) / step) * step;
            j < Math.min(bottom, z + 125) && plants < 90;
            j += step
          ) {
            const u = i + (seedAt(i, j) % 7),
              v = j + (seedAt(j, i) % 5)
            if (!inside(path, u, v) || track.some(([a, b]) => (a - u) ** 2 + (b - v) ** 2 < 53)) continue
            tree(g, u, v, (x - u) ** 2 + (z - v) ** 2 < 65 ** 2, -0.38)
            plants++
          }
      }
    } else avenue(g, path, kind)
    yield
  }
  if (land.length) group.add(g.finish(material))
  const detailed: Feature[] = [],
    plain: Feature[] = []
  for (const item of homes) (item.detail && detailed.length < 36 ? detailed : plain).push(item.home)
  for (const list of [detailed, plain]) {
    const detail = list === detailed
    const neighbours = partyWalls(list, detail)
    const size = detail ? 5 : 90
    for (let i = 0; i < list.length; i += size) {
      g = new Batch()
      for (const home of list.slice(i, i + size)) {
        building(g, home, seedAt(home[2][0], home[2][1]), detail, neighbours.get(home))
        yield
      }
      group.add(g.finish(material))
      yield
    }
  }
}

export function streetBlocks(
  map: GlMap,
  scene: Scene,
  course: ServiceCourse,
  material: MeshBasicMaterial,
  refresh: () => void,
) {
  let anchor: Coord | undefined
  let current: Group | undefined
  let next: Group | undefined
  let jobs: ReturnType<typeof build> | undefined
  let waiting = false,
    at = 0,
    size = 0,
    lastRequest = -Infinity
  function clear() {
    if (next) dispose(next, material)
    next = jobs = undefined
  }
  function collect() {
    if (!waiting || !anchor || map.isMoving() || !map.areTilesLoaded()) return
    waiting = false
    const w = map.getContainer().clientWidth / 2,
      h = map.getContainer().clientHeight / 2
    const r = Math.min(w, h) * 0.96
    try {
      const features = map.queryRenderedFeatures(
        [
          [w - r, h - r],
          [w + r, h + r],
        ],
        { layers },
      )
      next = new Group()
      jobs = build(next, material, features, anchor, course, at)
      refresh()
    } catch {
      clear()
    }
  }
  map.on('render', collect)
  return {
    move(eye: Coord, s: number, width: number, height: number, hidden: boolean) {
      if (current) current.visible = !hidden
      if (hidden) {
        // A tunnel exit is a new view, even after a rapid seek.
        if (waiting || jobs) {
          waiting = false
          clear()
          anchor = undefined
        }
        lastRequest = -Infinity
        return
      }
      const shortest = Math.min(width, height)
      const delta = anchor ? distance(anchor, eye) : Infinity
      const now = performance.now()
      // Do not chase each intermediate block when dragging the preview
      // slider. The last resting position always gets a complete scene.
      if (
        !anchor ||
        shortest !== size ||
        ((delta > 156 || (!waiting && !jobs && delta > 61)) && now - lastRequest >= 140)
      ) {
        clear()
        lastRequest = now
        size = shortest
        anchor = eye
        at = s
        waiting = true
        const zoom = clamp(
          Math.log2((40075016.686 * Math.cos(eye[1] * rad) * size) / (512 * 490)),
          14.58,
          17.1,
        )
        map.jumpTo({ center: eye, bearing: 0, pitch: 0, zoom })
        map.triggerRepaint()
      } else if (delta > 61 && now - lastRequest < 140) refresh()
      if (jobs && next) {
        const end = performance.now() + 2.8
        try {
          do {
            if (jobs.next().done) {
              if (current) dispose(current, material)
              current = next
              scene.add(current)
              jobs = next = undefined
              break
            }
          } while (performance.now() < end)
          if (jobs) refresh()
        } catch {
          clear()
        }
      }
      if (current) {
        const [x, z] = location(eye),
          factor = longitudeScale(eye)
        current.scale.x = factor
        current.position.set(-x * factor, 0, -z)
      }
    },
    dispose() {
      map.off('render', collect)
      clear()
      if (current) dispose(current, material)
    },
  }
}
