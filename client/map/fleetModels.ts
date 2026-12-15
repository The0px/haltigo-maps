import {
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three'
import { shadowTexture, TramModels } from './tramModel'
import { carriage, type Section } from './carriage'
import { proportions, seam } from './dimensions'
import { gangwayGeometry, curveGangway } from './gangway'
import { bnPose, type UnitPose } from './convoy'
import { modelCapacity as capacity, stock, type Fleet, type Stock } from '../../shared/fleet'
import type { Coord } from '../../shared/types'

const radians = Math.PI / 180
// One mesh for each repeated section, plus one draw for all shadows and
// another for gangways. Instantiate only the families visible on this map.
export class FleetModels {
  readonly group = new Group()
  private paint = new MeshStandardMaterial({ vertexColors: true, metalness: 0.09, roughness: 0.72 })
  private shadow: MeshBasicMaterial
  constructor(texture: Texture = shadowTexture()) {
    this.shadow = new MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
    })
    this.shadow.forceSinglePass = true
  }
  private sections = new Map<string, InstancedMesh>()
  private transform = new Matrix4()
  private joints = new Map<InstancedMesh, Mesh>()
  private bn?: TramModels
  private low = false
  private matrix(x: number, y: number, heading: number, sx: number, sy: number, sz: number, z = 0) {
    const u = Math.cos(heading * radians),
      v = Math.sin(heading * radians)
    return this.transform.set(u * sx, v * sy, 0, x, -v * sx, u * sy, 0, y, 0, 0, sz, z, 0, 0, 0, 1)
  }
  private layer(id: string, make: () => BufferGeometry, n: number, material: Material = this.paint) {
    let mesh = this.sections.get(id)
    if (!mesh) {
      mesh = new InstancedMesh(make(), material, n)
      mesh.count = 0
      mesh.matrixAutoUpdate = false
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      this.group.add(mesh)
      this.sections.set(id, mesh)
    }
    return mesh
  }
  begin(low: boolean) {
    this.low = low
    for (const mesh of this.sections.values()) mesh.count = 0
    this.bn?.begin(capacity, low)
  }
  add(name: Fleet, coord: Coord, x: number, y: number, scale: number, parts: UnitPose) {
    if (name === 'bn') {
      if (!this.bn) {
        this.bn = new TramModels(this.shadow.map!)
        this.group.add(this.bn.group)
        this.bn.begin(capacity, this.low)
      }
      this.bn.add(x, y, scale, bnPose(coord, parts))
      return
    }
    const v: Stock = stock[name]
    const size = proportions(v, scale)
    const width = scale * size.width
    const height = scale * size.height
    const shadows = this.layer('shadow', () => new PlaneGeometry(1, 1), capacity * 7, this.shadow)
    for (let i = 0; i < parts.cars.length; i++) {
      const c = parts.cars[i]
      const part: Section =
        i === parts.cars.length - 1
          ? 'front'
          : i === 0
            ? 'rear'
            : v.kind !== 'metro' && i === Math.floor(v.count / 2)
              ? 'collector'
              : 'coach'
      const mesh = this.layer(
        name + '-' + part + Number(this.low),
        () => carriage(name, part, this.low),
        part === 'coach' ? capacity * 5 : capacity,
      )
      const px = x + c.x * scale,
        py = y + c.y * scale
      mesh.setMatrixAt(
        mesh.count++,
        this.matrix(px, py, c.heading + (part === 'rear' ? 180 : 0), width, scale, height),
      )
      shadows.setMatrixAt(
        shadows.count++,
        this.matrix(
          px + 0.35 * width,
          py - 0.34 * width,
          c.heading,
          width * v.width * 2.57,
          v.unit * scale * 1.48,
          1,
          0.04 * scale,
        ),
      )
    }
    if (parts.joints.length) {
      const joins = this.layer(
        'bellows' + Number(this.low),
        () => gangwayGeometry(this.low),
        capacity * 6,
      )
      let joint = this.joints.get(joins)
      if (!joint) {
        joint = new Mesh(joins.geometry, this.paint)
        this.joints.set(joins, joint)
        joins.count = capacity * 6
        joins.setMorphAt(0, joint)
        joins.count = 0
      }
      const halfWidth = v.width * width * 0.465
      const length = (seam(v) + 0.068) * scale
      const bottom = (v.kind === 'train' ? 0.96 : 0.57) * height
      for (const j of parts.joints) {
        curveGangway(joint.morphTargetInfluences!, j.bend, halfWidth, length)
        joins.setMorphAt(joins.count, joint)
        joins.setMatrixAt(
          joins.count++,
          this.matrix(
            x + j.x * scale,
            y + j.y * scale,
            j.heading,
            halfWidth,
            length,
            (v.height - 0.16) * height - bottom,
            bottom,
          ),
        )
      }
    }
  }
  finish() {
    for (const mesh of this.sections.values()) {
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true
    }
    this.bn?.finish()
  }
  dispose() {
    this.group.removeFromParent()
    this.bn?.dispose()
    for (const mesh of this.sections.values()) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
    this.joints.clear()
    this.sections.clear()
    this.paint.dispose()
    if (!this.bn) this.shadow.map?.dispose()
    this.shadow.dispose()
    this.group.clear()
  }
}
