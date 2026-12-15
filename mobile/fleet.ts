import { InstancedMesh, Texture, Vector3, Matrix3, Matrix4, Color } from 'three'
import { solveConsist } from '../client/map/convoy'
import { FleetModels } from '../client/map/fleetModels'
import { maximumBend } from '../client/map/dimensions'
import { stock, type Fleet } from '../shared/fleet'
import type { Coord } from '../shared/types'
import { join } from 'node:path'

// Bake the very same models used by the web fleet. Native renderers upload
// each vertex buffer once. Metres are local to the individual carriage or
// bellows, allowing independent pivoting through a curve on both platforms.
// Vertex format: little-endian float3 position, uchar3 sRGB, uchar section.
export function bake(name: Fleet) {
  const pos = new Vector3(),
    normal = new Vector3()
  const matrix = new Matrix4(),
    normalMatrix = new Matrix3()
  const sun = new Vector3(-0.44, 0.42, 0.78).normalize()
  const colour = new Color()
  const vertices: number[] = []
  const coord: Coord = [4.445, 50.412]
  const model = new FleetModels(new Texture())
  const vehicle = stock[name]
  const { count, unit } = vehicle
  const pose = solveConsist(name, { coord, heading: 0, offset: 0 }, 1)
  model.begin(false)
  model.add(name, coord, 0, 0, 1, pose)
  model.finish()
  model.group.traverse((mesh) => {
    if (!(mesh instanceof InstancedMesh) || !mesh.count) return
    const { index, attributes, boundingBox } = mesh.geometry
    if (!attributes.color || !attributes.position) return
    if (!boundingBox) mesh.geometry.computeBoundingBox()
    const mid = mesh.geometry.boundingBox!.getCenter(new Vector3())
    if (!attributes.normal) mesh.geometry.computeVertexNormals()
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      normalMatrix.getNormalMatrix(matrix)
      const y = mid.clone().applyMatrix4(matrix).y
      const part = Math.max(0, Math.min(2 * count - 2, Math.round((y * 2) / unit) + count - 1))
      const pivot = ((part - count + 1) * unit) / 2
      for (let j = 0; j < (index?.count ?? attributes.position.count); j++) {
        const k = index?.getX(j) ?? j
        pos.fromBufferAttribute(attributes.position, k).applyMatrix4(matrix)
        normal.fromBufferAttribute(attributes.normal, k).applyNormalMatrix(normalMatrix)
        const light = 0.62 + 0.5 * Math.max(0, normal.dot(sun)) + 0.1 * normal.z
        colour.fromBufferAttribute(attributes.color, k).multiplyScalar(light).convertLinearToSRGB()
        vertices.push(pos.x, pos.y - pivot, pos.z, colour.r, colour.g, colour.b, part)
      }
    }
  })
  model.dispose()
  const binary = Buffer.alloc((vertices.length / 7) * 16)
  for (let i = 0, j = 0; i < vertices.length; i += 7, j += 16) {
    for (let k = 0; k < 3; k++) {
      const n = vertices[i + k]
      if (!Number.isFinite(n) || Math.abs(n) > 32) throw Error('Invalid geometry ' + name)
      binary.writeFloatLE(n, j + 4 * k)
      binary.writeUInt8(Math.max(0, Math.min(255, Math.round(vertices[i + 3 + k] * 255))), j + 12 + k)
    }
    binary.writeUInt8(vertices[i + 6], j + 15)
  }
  if (binary.length < 48 || binary.length % 48 !== 0) throw Error('No triangles for ' + name)
  return {
    binary,
    count,
    unit,
    bend: name === 'bn' ? 26 : maximumBend(vehicle, 1),
    height: vehicle.height,
  }
}

export async function fleetFiles(dir: string) {
  const chunks: Buffer[] = []
  const manifest: Record<string, object> = {}
  let offset = 0
  for (const name of Object.keys(stock) as Fleet[]) {
    const { binary, ...spec } = bake(name)
    chunks.push(binary)
    manifest[name] = { ...spec, first: offset / 16, vertices: binary.length / 16 }
    offset += binary.length
  }
  await Bun.write(join(dir, 'fleet.bin'), Buffer.concat(chunks))
  await Bun.write(join(dir, 'fleet.json'), JSON.stringify(manifest))
}
