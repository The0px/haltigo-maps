import { BufferAttribute } from 'three'
import { bellows } from './tramModel'

// The map exaggerates the width of long trains independently of their length.
// Bend in model metres: a scaled copy of a tram joint would miss the end faces.
export function gangwayGeometry(low: boolean) {
  const { mesh } = bellows(low ? 7 : 15)
  const p = mesh.getAttribute('position')
  mesh.computeBoundingBox()
  const { min, max } = mesh.boundingBox!
  const term = () => new BufferAttribute(new Float32Array(p.count * 3), 3)
  const center = term(),
    fold = term(),
    rotation = term()
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / max.x,
      t = p.getY(i) / max.y
    p.setXYZ(i, x, t, (p.getZ(i) - min.z) / (max.z - min.z))
    // At t = +/-1 the end rings have exactly the heading of each car.
    // The quadratic centre line is tangent to both, with no twist at t = 0.
    center.setX(i, (1 + t * t) / 2)
    fold.setY(i, -x * t)
    rotation.setXYZ(i, x * t * t, t, 0)
  }
  mesh.morphTargetsRelative = true
  mesh.morphAttributes.position = [center, fold, rotation]
  mesh.computeVertexNormals()
  mesh.computeBoundingBox()
  return mesh
}
export function curveGangway(weights: number[], bend: number, halfWidth: number, halfLength: number) {
  const half = (bend * Math.PI) / 360
  const sin = Math.sin(half)
  weights[0] = (halfLength / halfWidth) * sin
  weights[1] = (halfWidth / halfLength) * sin
  weights[2] = Math.cos(half) - 1
}
