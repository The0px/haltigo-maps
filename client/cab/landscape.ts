import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial } from 'three'
import grid from '../../data/relief.json'
import { clamp } from '../../shared/geo'

// Copernicus WorldDEM-30, resampled around the lines. See the notice in
// README.md. Only the distant scenery uses this approximate surface model.
const heights = Uint8Array.from(atob(grid.cells), (c) => c.charCodeAt(0))
const at = (i: number, j: number) =>
  heights[clamp(i, 0, grid.columns - 1) + grid.columns * clamp(j, 0, grid.rows - 1)] + grid.datum
export function altitude(x: number, z: number) {
  const u = (x - grid.x) / grid.step,
    v = (z - grid.z) / grid.step
  const i = Math.floor(u),
    j = Math.floor(v)
  const a = at(i, j) + (at(i + 1, j) - at(i, j)) * (u - i)
  const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * (u - i)
  return a + (b - a) * (v - j)
}
const span = 55
export function terrainGeometry(u: number, v: number) {
  const pos: number[] = [],
    indices: number[] = [],
    light: number[] = []
  for (let j = v - span; j <= v + span; j++) {
    for (let i = u - span; i <= u + span; i++) {
      const n = light.length
      pos.push(grid.x + i * grid.step, at(i, j), grid.z + j * grid.step)
      light.push(
        clamp(
          0.77 + ((at(i + 1, j) - at(i - 1, j)) * 0.8 + at(i, j + 1) - at(i, j - 1)) / 131,
          0.47,
          1.08,
        ),
      )
      if (i === u + span || j === v + span) continue
      const next = n + 2 * span + 1
      indices.push(n, n + 1, next, next, next + 1, n + 1)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('shade', new Float32BufferAttribute(light, 1))
  geo.setIndex(indices)
  return geo
}

// Warp only depth beyond the town draw distance, preserving every sight
// line. This keeps the original near/far precision for rails and fittings.
export function landscape() {
  const material = new ShaderMaterial({
    uniforms: { ground: { value: 0 } },
    side: DoubleSide,
    vertexShader: `
      attribute float shade;
      uniform float ground;
      varying vec3 tint;
      void main(){
        float d = length(position.xz-cameraPosition.xz);
        float height = mix(-2., position.y-ground+7.,smoothstep(105.,285.,d));
        vec3 p = vec3(position.x, height, position.z);
        // Keep a narrow, ordered band for the landscape behind the rail.
        // A constant radius would let a distant slope cover a nearer one.
        float radius = 310.+70.*smoothstep(100.,3100.,d);
        p = mix(cameraPosition,p,radius/max(1.,d));
        vec3 wood = mix(vec3(.128,.253,.124),vec3(.225,.399,.279),smoothstep(0.,38.,height));
        tint = mix(wood*shade,vec3(.622,.761,.833), .17+.83*smoothstep(100.,3000.,d));
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: `
      varying vec3 tint;
      void main(){
        gl_FragColor = vec4(tint,1.);
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new Mesh(new BufferGeometry(), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  let previousU = Infinity,
    previousV = Infinity
  function move(x: number, z: number) {
    const u = Math.round((x - grid.x) / grid.step),
      v = Math.round((z - grid.z) / grid.step)
    if (Math.abs(previousU - u) > 6 || Math.abs(previousV - v) > 6) {
      mesh.geometry.dispose()
      mesh.geometry = terrainGeometry(u, v)
      previousU = u
      previousV = v
    }
    const r = 94
    material.uniforms.ground.value =
      altitude(x, z) * 0.4 +
      0.15 * (altitude(x - r, z) + altitude(x + r, z) + altitude(x, z - r) + altitude(x, z + r))
  }
  return { mesh, move }
}
