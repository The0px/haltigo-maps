import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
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
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { bogieArm, halfGap, maxBend, type Articulation } from './motion'

function geometry(sign: -1 | 0 | 1, distant = false) {
  const parts: BufferGeometry[] = []
  const yellow = '#ffbc00',
    sun = '#ffd22c',
    black = '#172032',
    window = '#243346',
    trim = '#111722'
  function add(g: BufferGeometry, color: string, x: number, y: number, z: number) {
    g.deleteAttribute('uv')
    const mesh = g.index ? g : mergeVertices(g)
    if (mesh !== g) g.dispose()
    mesh.translate(x, y, z)
    const len = mesh.getAttribute('position').count
    const values = new Float32Array(len * 3)
    const paint = new Color(color)
    for (let i = 0; i < len; i++) paint.toArray(values, i * 3)
    mesh.setAttribute('color', new BufferAttribute(values, 3))
    parts.push(mesh)
  }
  function box(w: number, l: number, h: number, c: string, x: number, y: number, z: number, r = 0) {
    // These models are around 100 CSS pixels long. Keep rounded silhouettes
    // on the bodywork without tessellating subpixel trim and headlights.
    if (distant && Math.min(w, l, h) < 0.18) return
    add(
      !distant && (r >= 0.15 || (r && h > 1))
        ? new RoundedBoxGeometry(w, l, h, 1, r)
        : new BoxGeometry(w, l, h),
      c,
      x,
      y,
      z,
    )
  }
  function bar(a: Vector3, b: Vector3, r: number, c: string) {
    const dir = b.clone().sub(a)
    const g = new CylinderGeometry(r, r, dir.length(), 5)
    const rot = new Matrix4().lookAt(new Vector3(), dir, new Vector3(0, 0, 1))
    g.rotateX(Math.PI / 2).applyMatrix4(rot)
    const center = b.clone().add(a).multiplyScalar(0.5)
    add(g, c, center.x, center.y, center.z)
  }

  if (!sign) {
    box(3.08, 2.52, 0.62, trim, 0, 0, 0.7, 0.14)
    for (const side of [-1, 1])
      for (const y of [-0.84, 0.84]) {
        const wheel = new CylinderGeometry(0.56, 0.56, 0.45, distant ? 6 : 14).rotateZ(Math.PI / 2)
        add(wheel, trim, side * 1.45, y, 0.57)
      }
  } else {
    const y = (sign * (11.44 + halfGap)) / 2
    box(3.2, 9.72, 0.85, trim, 0, sign * 5.93, 0.68, 0.2)
    box(4.12, 10.12, 3.85, yellow, 0, y, 2.52, 0.62)
    box(4.19, 10.16, 2.05, black, 0, y, 3.02, 0.37)
    box(4.08, 9.96, 0.46, sun, 0, y, 4.2, 0.22)
    box(3.63, 9.46, 0.25, '#f8f6ec', 0, y, 4.42, 0.12)
    box(3.6, 0.38, 0.32, trim, 0, sign * 11.37, 1.08, 0.12)
    box(3.42, 0.19, 1.46, window, 0, sign * 11.47, 2.89, 0.09)
    box(2.07, 0.15, 0.23, '#ffd44a', 0, sign * 11.54, 3.58)
    box(3, 0.09, 0.11, '#627e93', 0, sign * 11.58, 3.26)
    box(3.7, 0.1, 0.18, '#e95227', 0, sign * 11.43, 1.86)
    for (const side of [-1, 1]) {
      box(0.71, 0.2, 0.3, sign === 1 ? '#fffbd3' : '#ec2f1e', side * 1.31, sign * 11.46, 1.52, 0.08)
      box(0.19, 9.73, 0.16, '#e74f25', side * 1.97, y, 1.43)
      box(0.12, 1.76, 2.78, trim, side * 2.08, sign * 8.46, 2.25)
      for (const delta of [-0.4, 0.4]) {
        box(0.08, 0.72, 2.6, sun, side * 2.15, sign * 8.46 + delta, 2.24)
        box(0.085, 0.56, 1.35, window, side * 2.2, sign * 8.46 + delta, 2.8)
      }
      for (const py of [2.48, 4.44, 6.37, 10.3]) {
        box(0.035, 1.62, 1.44, window, side * 2.1, sign * py, 3)
        box(0.045, 1.56, 0.13, '#5e7285', side * 2.12, sign * py, 3.57)
      }
      for (const py of [3.45, 5.42, 7.36, 9.43])
        box(0.065, 0.13, 1.98, yellow, side * 2.1, sign * py, 3.02)
    }
    box(2.74, 3.28, 0.45, '#bec6ce', 0, sign * 6.92, 4.68, 0.18)
    box(2.45, 2.67, 0.11, '#89939f', 0, sign * 6.92, 4.91, 0.05)
    for (let i = -3; i <= 3; i++) box(2.4, 0.13, 0.06, '#dbe0e6', 0, sign * 6.92 + i * 0.34, 5)
    box(2.26, 1.81, 0.36, '#98a5af', 0, sign * 2.64, 4.67, 0.16)

    if (sign < 0) {
      for (const x of [-0.76, 0.76]) {
        bar(new Vector3(x, -4.4, 4.65), new Vector3(x, -2.2, 5.72), 0.087, trim)
        bar(new Vector3(x, -2.2, 5.72), new Vector3(x, -4.7, 6.28), 0.08, trim)
      }
      box(3, 0.18, 0.16, black, 0, -4.7, 6.28)
    }
  }
  const geometry = mergeGeometries(parts, false)!
  for (const g of parts) g.dispose()
  return geometry
}
function shadowTexture() {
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
  [-1.72, 0.8],
  [1.72, 0.8],
  [1.8, 1.02],
  [1.8, 3.98],
  [1.62, 4.23],
  [-1.62, 4.23],
  [-1.8, 3.98],
  [-1.8, 1.02],
]

export function bellows() {
  const mesh = new BufferGeometry()
  const count = profile.length
  const positions = new BufferAttribute(new Float32Array(count * rings * 3), 3)
  const colors = new Float32Array(count * rings * 3)
  const index: number[] = []
  for (let i = 0; i < rings; i++) {
    const color = new Color(i % 2 ? '#9ca8b3' : '#303a4a')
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
      front: new Mesh(geometry(1), this.material),
      rear: new Mesh(geometry(-1), this.material),
      axles: new Mesh(geometry(0), this.material),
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
      this.overview ??= { front: geometry(1, true), rear: geometry(-1, true), axles: geometry(0, true) }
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
