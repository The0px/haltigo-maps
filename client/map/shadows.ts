import { DoubleSide, LessDepth, MeshBasicMaterial, type BufferGeometry } from 'three'
import { sun } from '../city/sun'
import { Batch } from '../city/batch'
import type { Vec } from '../city/space'

type XY = [number, number]
const turn = ([x, z]: XY, [a, b]: XY, [c, d]: XY) => (a - x) * (d - z) - (b - z) * (c - x)
function chain(points: XY[]) {
  const part: XY[] = []
  for (const p of points) {
    while (part.length > 1 && turn(part.at(-2)!, part.at(-1)!, p) <= 0) part.pop()
    part.push(p)
  }
  part.pop()
  return part
}

// Bake the outline once in world space. A single faint, opaque-edged
// silhouette per building stays stable during rotation without shadow maps.
export function landmarkShadows(buildings: BufferGeometry[]) {
  const batch = new Batch()
  for (const geo of buildings) {
    const pts: XY[] = []
    const pos = geo.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const height = pos.getY(i)
      if (height < 7) continue
      const x = pos.getX(i),
        z = pos.getZ(i)
      pts.push([x, z], [x + sun.dx * height, z + sun.dz * height])
    }
    pts.sort(([a, b], [c, d]) => a - c || b - d)
    const ring = [...chain(pts), ...chain(pts.reverse())]
    const p = (i: number): Vec => [ring[i][0], sun.ground, ring[i][1]]
    for (let i = 2; i < ring.length; i++) batch.triangle(p(0), p(i - 1), p(i), sun.colour)
  }
  return batch.finish(shadowMaterial())
}

// Equal-depth fragments are discarded, so neighbouring casts do not
// darken the same road twice. Nothing runs on the tram animation clock.
export function shadowMaterial() {
  return new MeshBasicMaterial({
    transparent: true,
    opacity: 0.185,
    depthWrite: true,
    depthFunc: LessDepth,
    forceSinglePass: true,
    vertexColors: true,
    side: DoubleSide,
  })
}
