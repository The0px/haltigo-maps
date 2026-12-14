import {
  Camera,
  DoubleSide,
  Group,
  Matrix4,
  MeshBasicMaterial,
  Scene,
  WebGLRenderer,
  type Mesh,
} from 'three'
import type { Map as GlMap, CustomLayerInterface, CustomRenderMethodInput } from 'maplibre-gl'
import { cameraTools } from './standard'
import { Batch } from '../city/batch'
import { partyWalls } from '../city/architecture'
import { crossing, townHouse, tree } from '../city/blocks'
import { landmarks, replacedBuilding } from '../city/landmarks'
import { industry } from '../city/industry'
import {
  bounds,
  cityPlan,
  type Feature,
  type Scenery,
  type Crossing,
  type Planting,
  type Parked,
} from '../city/plan'
import { parkedCar, structure } from '../city/streets'
import { location, origin } from '../city/space'
import { clamp } from '../../shared/geo'
import { landmarkShadows, shadowMaterial } from './shadows'
import { outsideCity, ownsBuilding } from './coverage'

const span = 264
type Block = {
  x: number
  z: number
  homes: Feature[]
  maskedHomes?: Feature[]
  trees: Planting[]
  streets: Crossing[]
  parking: Parked[]
  bridges: Feature[]
}

export function cityBlocks(city: Scenery) {
  const blocks = new Map<number, Block>()
  const block = (x: number, z: number) => {
    const a = Math.floor(x / span),
      b = Math.floor(z / span)
    const key = a * 10000 + b
    if (!blocks.has(key))
      blocks.set(key, {
        x: (a + 0.5) * span,
        z: (b + 0.5) * span,
        homes: [],
        trees: [],
        streets: [],
        parking: [],
        bridges: [],
      })
    return blocks.get(key)!
  }
  for (const f of city.features) {
    if (f[0] !== 'building' && f[0] !== 'factory' && f[0] !== 'overpass') continue
    const { left, top, right, bottom } = bounds(f[2])
    const x = (left + right) / 2,
      z = (top + bottom) / 2
    if (f[0] === 'overpass') block(x, z).bridges.push(f)
    else if (!replacedBuilding(x, z)) block(x, z).homes.push(f)
  }
  for (const t of city.trees) block(t[0], t[1]).trees.push(t)
  for (const c of city.crossings) block(c[0], c[1]).streets.push(c)
  for (const c of city.parking) block(c[0], c[1]).parking.push(c)
  return [...blocks.values()]
}

export function blockGeometry(
  block: Block,
  detail = true,
  material?: MeshBasicMaterial,
  shadow?: MeshBasicMaterial,
  tiled = false,
) {
  const g = new Batch()
  // Only test buildings in visible blocks, once, regardless of level of detail.
  const homes = tiled
    ? (block.maskedHomes ??= block.homes.filter((f) => ownsBuilding(f[2])))
    : block.homes
  const shade = detail && shadow && (homes.length || block.trees.length) ? new Batch() : undefined
  const adjacent = partyWalls(homes, detail)
  for (const f of homes) townHouse(g, f, detail, shade, adjacent.get(f))
  for (const f of block.bridges) structure(g, f)
  for (const [x, z] of block.trees) tree(g, x, z, detail, 0.02, shade)
  if (detail) {
    for (const c of block.streets) crossing(g, c, 0.085)
    for (const car of block.parking) parkedCar(g, car, true)
  }
  const mesh = g.finish(material)
  if (shade) mesh.add(shade.finish(shadow))
  return mesh
}

function releaseBlock(mesh: Mesh) {
  mesh.removeFromParent()
  mesh.geometry.dispose()
  for (const child of mesh.children) (child as Mesh).geometry.dispose()
}

let indexed: Promise<Block[]> | undefined
function loadBlocks() {
  indexed ??= cityPlan()
    .then(cityBlocks)
    .catch((err) => {
      indexed = undefined
      throw err
    })
  return indexed
}

// MapLibre draws these static meshes into its own depth buffer. Tram animation
// uses a separate surface and never causes even a single city draw call.
export class CityLayer implements CustomLayerInterface {
  readonly id = 'city-details'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  private camera = new Camera()
  private scene = new Scene()
  private city = new Group()
  private view = new Matrix4()
  private map!: GlMap
  private renderer?: WebGLRenderer
  private objects = new Map<Block, { mesh: Mesh; detail: boolean }>()
  private blocks?: Block[]
  private queue: { block: Block; detail: boolean }[] = []
  private frame?: number
  private disposed = false
  private fetching = false
  private tiled = false
  private hidden = false
  private paint = new MeshBasicMaterial({ side: DoubleSide, vertexColors: true })
  private shade = shadowMaterial()

  constructor(private readonly opening: () => boolean) {}

  onAdd(map: GlMap, gl: WebGL2RenderingContext) {
    this.map = map
    const home = cameraTools(map).MercatorCoordinate.fromLngLat(origin)
    const u = home.meterInMercatorCoordinateUnits()
    this.view.set(u, 0, 0, home.x, 0, 0, u, home.y, 0, u, 0, 0, 0, 0, 0, 1)
    this.renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true })
    this.renderer.autoClear = false
    const models = landmarks.map((l) => {
      const g = new Batch()
      l.draw(g, l.at)
      return g.finish()
    })
    const works = new Batch()
    for (const l of industry) l.draw(works, l.at)
    const solids = models.filter((_, i) => !landmarks[i].mapOnly)
    this.scene.add(this.city, ...models, landmarkShadows(solids.map((m) => m.geometry)), works.finish())
    map.on('moveend', this.select)
    document.addEventListener('visibilitychange', this.select)
    this.select()
  }

  get preparing() {
    return (
      !this.hidden &&
      this.map.getPitch() >= 3 &&
      this.map.getZoom() >= 13 &&
      ((!this.blocks && this.fetching) || this.queue.length > 0)
    )
  }

  setHidden(hidden: boolean) {
    if (this.hidden === hidden) return
    this.hidden = hidden
    this.select()
    this.map.triggerRepaint()
  }

  private select = () => {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
    this.queue = []
    if (
      this.disposed ||
      document.hidden ||
      this.hidden ||
      this.map.getPitch() < 3 ||
      this.map.getZoom() < 13
    )
      return
    if (!this.blocks) {
      if (!this.fetching) {
        this.fetching = true
        void loadBlocks()
          .then((data) => {
            if (this.disposed) return
            // Keep the vector extrusions as fallback until the plan is ready.
            // The offline GeoJSON layer has its own ground feature filter.
            this.tiled = this.map.getSource('base')?.type === 'vector'
            if (this.tiled) this.map.setFilter('buildings', outsideCity())
            this.blocks = data
            this.select()
          })
          .catch(() => {
            this.fetching = false
            if (!this.disposed) this.map.triggerRepaint()
          })
      }
      return
    }
    const bounds = this.map.getBounds()
    const [left, top] = location(bounds.getNorthWest().toArray())
    const [right, bottom] = location(bounds.getSouthEast().toArray())
    const [x, z] = location(this.map.getCenter().toArray())
    const dist = (b: Block) => (b.x - x) ** 2 + (b.z - z) ** 2
    const zoom = this.map.getZoom()
    const budget = this.map.getContainer().clientWidth < 760 ? 74 : 112
    const wanted = new Set(
      this.blocks
        .filter(
          (b) => b.x >= left - span && b.x <= right + span && b.z >= top - span && b.z <= bottom + span,
        )
        .sort((a, b) => dist(a) - dist(b))
        .slice(0, budget),
    )
    for (const [b, { mesh }] of this.objects)
      if (!wanted.has(b)) {
        releaseBlock(mesh)
        this.objects.delete(b)
      }
    for (const block of wanted) {
      const detail = zoom > 15.55 && dist(block) < 760 ** 2
      const old = this.objects.get(block)
      if (!old || old.detail !== detail) this.queue.push({ block, detail })
    }
    if (this.queue.length) this.frame = requestAnimationFrame(this.build)
    else this.map.triggerRepaint()
  }
  private build = () => {
    this.frame = undefined
    if (this.disposed || this.hidden || document.hidden || this.map.isMoving()) return
    const covered = this.opening()
    const end = performance.now() + (covered ? 7 : 3)
    do {
      const { block, detail } = this.queue.shift()!
      const old = this.objects.get(block)?.mesh
      const mesh = blockGeometry(block, detail, this.paint, this.shade, this.tiled)
      if (old) releaseBlock(old)
      this.city.add(mesh)
      this.objects.set(block, { mesh, detail })
    } while (this.queue.length && performance.now() < end)
    // Behind the splash screen only the completed scenery needs painting.
    if (!covered || !this.queue.length) this.map.triggerRepaint()
    if (this.queue.length) this.frame = requestAnimationFrame(this.build)
  }
  render(_gl: WebGL2RenderingContext, input: CustomRenderMethodInput) {
    if (!this.renderer || this.hidden || this.map.getPitch() < 2 || this.map.getZoom() < 12.5) return
    this.city.scale.y = clamp((this.map.getZoom() - 13) / 0.85, 0.01, 1)
    this.city.visible = this.map.getZoom() > 13
    this.camera.projectionMatrix.fromArray(input.defaultProjectionData.mainMatrix).multiply(this.view)
    this.renderer.resetState()
    this.renderer.render(this.scene, this.camera)
  }
  onRemove() {
    this.disposed = true
    // National transit reuses this map but not the Charleroi meshes. Drop
    // their exclusion mask before the next view draws the vector buildings.
    if (this.tiled && this.map.getLayer('buildings')) this.map.setFilter('buildings', null)
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.map.off('moveend', this.select)
    document.removeEventListener('visibilitychange', this.select)
    const materials = new Set([this.paint, this.shade])
    this.scene.traverse((o) => {
      if ('isMesh' in o) {
        const mesh = o as Mesh
        mesh.geometry.dispose()
        materials.add(mesh.material as MeshBasicMaterial)
      }
    })
    for (const m of materials) {
      m.map?.dispose()
      m.dispose()
    }
    this.objects.clear()
    this.renderer?.dispose()
  }
}
