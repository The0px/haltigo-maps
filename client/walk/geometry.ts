import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  type MeshBasicMaterial,
} from 'three'
import { clamp, type Track } from '../../shared/geo'
import { Batch } from '../city/batch'
import { location, place } from '../city/space'
import { streets } from './course'
import type { Walk } from '../../shared/types'

// One-metre cells leave room for the camera on narrow paths without
// removing a whole row of adjoining houses as a tram clearance would.
export function footClearance(path: Track) {
  const cells = new Set<number>()
  const key = (x: number, z: number) => Math.round(x) * 100000 + Math.round(z)
  for (let i = 0; i <= Math.ceil(path.total * 2); i++) {
    const [x, z] = location(path.at(i / 2))
    const cell = key(x, z)
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) cells.add(cell + dx * 100000 + dz)
  }
  return (x: number, z: number) => cells.has(key(x, z))
}

export function approachStreets(walk: Walk, material?: MeshBasicMaterial) {
  const network = streets(walk)
  const g = new Batch()
  // The detailed street plan, if present, is above these simplified streets.
  for (const [x, z, u, v] of network.roads) {
    const angle = (Math.atan2(u - x, z - v) * 180) / Math.PI
    const a = place(x, z, angle),
      b = place(u, v, angle)
    g.strip(a, b, -4.05, -0.314, 4.05, -0.314, '#d7d4ca')
    g.strip(a, b, -2.8, -0.304, 2.8, -0.304, '#8a8e97')
  }
  for (const [x, z, u, v] of network.paths) {
    const angle = (Math.atan2(u - x, z - v) * 180) / Math.PI
    g.strip(
      place(x, z, angle),
      place(u, v, angle),
      -0.98,
      -0.298,
      0.98,
      -0.298,
      '#dcd6c7',
      1,
      1,
      'pavers',
    )
  }
  return g.finish(material)
}

// The two edges meet on the angle bisector, with a bounded join at very
// sharp turns. The second UV coordinate is distance along the real route.
export function ribbonGeometry(path: Track) {
  const halfWidth = 0.51
  const points: { x: number; z: number; at: number }[] = []
  for (const [i, coord] of path.coords.entries()) {
    const [x, z] = location(coord)
    const previous = points.at(-1)
    if (!previous || Math.hypot(previous.x - x, previous.z - z) > 0.01)
      points.push({ x, z, at: path.lengths[i] })
  }
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  function normal(i: number) {
    const a = points[i],
      b = points[i + 1]
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    return [(a.z - b.z) / len, (b.x - a.x) / len]
  }
  function section(x: number, z: number, at: number, nx: number, nz: number) {
    const p = pos.length / 3
    for (const side of [-1, 1]) {
      pos.push(x + nx * side, -0.098, z + nz * side)
      uv.push(side, at)
    }
    if (p) indices.push(p - 2, p - 1, p, p, p - 1, p + 1)
  }
  if (points.length > 1)
    for (let i = 0; i < points.length; i++) {
      const { x, z, at } = points[i]
      const [ax, az] = normal(Math.max(i - 1, 0))
      const [bx, bz] = normal(Math.min(i, points.length - 2))
      const d = Math.hypot(ax + bx, az + bz)
      const mx = d < 0.02 ? bx : (ax + bx) / d
      const mz = d < 0.02 ? bz : (az + bz) / d
      const half = halfWidth / clamp(mx * bx + mz * bz, 0.42, 1)
      // Keep the oblique join local. Interpolating from one corner all
      // the way to the next would shear every chevron along the street.
      const before = at - (points[i - 1]?.at ?? at)
      const after = (points[i + 1]?.at ?? at) - at
      const inset = Math.min(1.6, Math.abs(half * (mx * az - mz * ax)) + 0.1)
      if (before > 2 * inset)
        section(x - az * inset, z + ax * inset, at - inset, ax * halfWidth, az * halfWidth)
      section(x, z, at, mx * half, mz * half)
      if (after > 2 * inset)
        section(x + bz * inset, z - bx * inset, at + inset, bx * halfWidth, bz * halfWidth)
    }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  return geometry
}

export function routeRibbon(path: Track) {
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { positionOnRoute: { value: 0 } },
    vertexShader: `
      varying vec2 route;
      varying float range;
      void main() {
        route=uv;
        vec4 view=modelViewMatrix*vec4(position,1.);
        range=-view.z;
        gl_Position=projectionMatrix*view;
      }
    `,
    fragmentShader: `
      uniform float positionOnRoute;
      varying vec2 route;
      varying float range;
      void main() {
        float x=abs(route.x);
        float edge=min(.16,fwidth(route.x));
        float distanceLeft=route.y-positionOnRoute;
        float arrowDistance=abs(mod(route.y+0.46*x,4.5)-2.25);
        float blur=min(0.15,fwidth(route.y));
        float arrow=(1.-smoothstep(.15-blur,.15+blur,arrowDistance))*(1.-smoothstep(.48-edge,.48+edge,x));
        vec3 blue=mix(vec3(.019,.244,1.),vec3(.008,.102,.81),smoothstep(.48,.8,x));
        vec3 colour=mix(blue,vec3(1.),arrow*(1.-smoothstep(10.,28.,range)));
        colour=mix(colour,vec3(.12,.17,.24),1.-smoothstep(-.4,.15,distanceLeft));
        colour=mix(colour,vec3(.976,.99,1.),smoothstep(.79-edge,.79+edge,x));
        colour=mix(colour,vec3(.025,.083,.32),smoothstep(.947-edge,.947+edge,x));
        gl_FragColor=vec4(mix(colour,vec3(.56,.71,.76),smoothstep(44.,162.,range)),1.);
        #include <colorspace_fragment>
      }
    `,
  })
  return new Mesh(ribbonGeometry(path), material)
}
