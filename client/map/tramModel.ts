import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
} from 'three'
import { motrice } from './motrice'
import { bogieArm, halfGap, maxBend, type Articulation } from './motion'

export function shadowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 208
  const ctx = canvas.getContext('2d')!
  ctx.filter = 'blur(9px)'
  ctx.fillStyle = 'rgba(15,20,35,.65)'
  ctx.beginPath()
  ctx.roundRect(35, 36, 58, 136, 17)
  ctx.fill()
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}
function shadow(texture: Texture) {
  const material = new MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
  })
  material.forceSinglePass = true
  return new Mesh(new PlaneGeometry(10.7, 17.34), material)
}

const radians = Math.PI / 180
const rings = 15
// Cross section in the local transverse/vertical plane, rounded at the roof.
const profile = [
  [-1.55, 0.679],
  [1.55, 0.679],
  [1.694, 0.895],
  [1.694, 3.954],
  [1.527, 4.19],
  [-1.527, 4.19],
  [-1.694, 3.954],
  [-1.694, 0.895],
]

export function bellows() {
  const mesh = new BufferGeometry()
  const count = profile.length
  const positions = new BufferAttribute(new Float32Array(count * rings * 3), 3)
  const colors = new Float32Array(count * rings * 3)
  const index: number[] = []
  for (let i = 0; i < rings; i++) {
    const color = new Color(i % 2 ? '#868f99' : '#252c39')
    for (let j = 0; j < count; j++) {
      const a = i * count + j,
        b = i * count + ((j + 1) % count)
      color.toArray(colors, 3 * a)
      if (i + 1 < rings) index.push(a, a + count, b, b, a + count, b + count)
    }
  }
  mesh.setIndex(index)
  mesh.setAttribute('color', new BufferAttribute(colors, 3))
  mesh.setAttribute('position', positions)
  let last = Infinity
  function flex(bend: number) {
    if (Math.abs(bend - last) < 0.005) return
    last = bend
    const half = (bend * radians) / 2
    const span = halfGap + 0.26
    // A circular arc is tangent to both rigid ends. Each pleat stays perpendicular
    // to the centreline, compressing inside the curve and expanding outside it.
    const radius = half ? span / Math.tan(half) : 0
    for (let i = 0; i < rings; i++) {
      const t = (2 * i) / (rings - 1) - 1,
        theta = half * t
      const cos = Math.cos(theta),
        sin = Math.sin(theta)
      const x = span * Math.sin(half) + radius * (Math.cos(half) - cos)
      const y = half ? radius * sin : span * t
      const fold = i % 2 ? 0.1 : 0
      for (let j = 0; j < count; j++) {
        const [width, height] = profile[j]
        const side = width + Math.sign(width) * fold
        positions.setXYZ(i * count + j, x + side * cos, y - side * sin, height + (height > 3 ? fold : 0))
      }
    }
    positions.needsUpdate = true
    mesh.computeVertexNormals()
  }
  flex(0)
  return { mesh, flex }
}

// Bake the folds once. The GPU blends two adjacent shapes independently for
// each tram, including in turns where the cars bend in opposite directions.
const steps = 8
export function jointGeometry() {
  const { mesh, flex } = bellows()
  mesh.morphAttributes.position = []
  mesh.morphAttributes.normal = []
  for (let i = 0; i <= steps; i++) {
    flex(maxBend * ((2 * i) / steps - 1))
    mesh.morphAttributes.position.push(mesh.getAttribute('position').clone())
    mesh.morphAttributes.normal.push(mesh.getAttribute('normal').clone())
  }
  flex(0)
  return mesh
}
export function setBend(weights: number[], bend: number) {
  const t = Math.min(steps, Math.max(0, ((1 + bend / maxBend) * steps) / 2))
  const i = Math.min(steps - 1, Math.floor(t))
  weights.fill(0)
  weights[i + 1] = t - i
  weights[i] = 1 - weights[i + 1]
}

type Parts = Record<'front' | 'rear' | 'axles' | 'joints' | 'shadows', Mesh>

function layers(capacity: number, sources: Parts) {
  const group = new Group()
  const items: InstancedMesh[] = []
  function layer({ geometry, material }: Mesh, copies = 1) {
    const mesh = new InstancedMesh(geometry, material, capacity * copies)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    // Visibility is already checked per vehicle in map space.
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    group.add(mesh)
    items.push(mesh)
    return mesh
  }
  const front = layer(sources.front),
    rear = layer(sources.rear)
  const axles = layer(sources.axles, 3),
    joints = layer(sources.joints),
    shadows = layer(sources.shadows, 2)
  // Allocate the morph texture before varying the visible instance count.
  joints.setMorphAt(0, sources.joints)
  const bends = new Float32Array(capacity).fill(Infinity)
  return { group, items, capacity, front, rear, axles, joints, shadows, bends }
}

export class TramModels {
  private material = new MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.65 })
  private parts
  private batch
  private overview?: { front: BufferGeometry; rear: BufferGeometry; axles: BufferGeometry }
  private matrix = new Matrix4()
  private bendsChanged = false
  readonly group = new Group()

  constructor(texture: Texture = shadowTexture()) {
    this.parts = {
      front: new Mesh(motrice(1), this.material),
      rear: new Mesh(motrice(-1), this.material),
      axles: new Mesh(motrice(0), this.material),
      joints: new Mesh(jointGeometry(), this.material),
      shadows: shadow(texture),
    }
    this.batch = layers(16, this.parts)
    this.group.add(this.batch.group)
  }

  begin(count: number, distant: boolean) {
    if (count > this.batch.capacity) {
      this.batch.group.removeFromParent()
      for (const mesh of this.batch.items) mesh.dispose()
      this.batch = layers(Math.max(count, this.batch.capacity * 2), this.parts)
      this.group.add(this.batch.group)
    }
    // At network scale a whole tram can be less than 15 pixels long.
    // Share its lighting, articulation and shadows, omitting subpixel trim.
    if (distant)
      this.overview ??= { front: motrice(1, true), rear: motrice(-1, true), axles: motrice(0, true) }
    for (const part of ['front', 'rear', 'axles'] as const) {
      this.batch[part].geometry = distant ? this.overview![part] : this.parts[part].geometry
    }
    this.bendsChanged = false
    for (const mesh of this.batch.items) mesh.count = 0
  }

  private place(mesh: InstancedMesh, heading: number, scale: number, x: number, y: number, z = 0) {
    const s = Math.sin(heading * radians) * scale,
      c = Math.cos(heading * radians) * scale
    this.matrix.set(c, s, 0, x, -s, c, 0, y, 0, 0, scale, z, 0, 0, 0, 1)
    mesh.setMatrixAt(mesh.count++, this.matrix)
  }

  add(x: number, y: number, scale: number, p: Articulation) {
    const { front, rear, axles, joints, shadows, bends } = this.batch
    for (let i = 0; i < 2; i++) {
      const sign = i ? -1 : 1
      const angle = i ? p.rear : p.front
      this.place(i ? rear : front, angle, scale, x, y)
      const c = this.matrix.elements[0],
        s = this.matrix.elements[4]
      this.place(
        axles,
        i ? p.rearAxle : p.frontAxle,
        scale,
        x + sign * bogieArm * s,
        y + sign * bogieArm * c,
      )
      this.place(
        shadows,
        angle,
        scale,
        x + 0.56 * c + sign * 5.81 * s,
        y - 0.56 * s + sign * 5.81 * c,
        0.1 * scale,
      )
    }
    this.place(axles, p.centerAxle, scale, x, y)
    // A turn below 0.05° moves the edge of a fold by less than a hundredth
    // of a pixel at normal scale. Skip the texture upload on straight track.
    if (Math.abs(bends[joints.count] - p.bend) >= 0.05) {
      bends[joints.count] = p.bend
      const joint = this.parts.joints
      setBend(joint.morphTargetInfluences!, p.bend)
      joints.setMorphAt(joints.count, joint)
      this.bendsChanged = true
    }
    this.place(joints, p.heading, scale, x, y)
  }

  finish() {
    for (const mesh of this.batch.items) {
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate = true
    }
    if (this.bendsChanged) this.batch.joints.morphTexture!.needsUpdate = true
  }

  dispose() {
    this.group.removeFromParent()
    for (const mesh of this.batch.items) mesh.dispose()
    for (const part of Object.values(this.parts)) part.geometry.dispose()
    if (this.overview) for (const geometry of Object.values(this.overview)) geometry.dispose()
    this.material.dispose()
    this.parts.shadows.material.map?.dispose()
    this.parts.shadows.material.dispose()
  }
}
