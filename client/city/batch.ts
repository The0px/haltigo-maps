import {
  BufferGeometry,
  BufferAttribute,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three'
import { point, type Frame, type Vec } from './space'

const colors = new Map<string, Color>()
function tint(hex: string) {
  let color = colors.get(hex)
  if (!color) {
    color = new Color(hex)
    colors.set(hex, color)
  }
  return color
}
export const paint = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })
// Subsets with a surface pattern share one atlas. Reserve the middle of
// the first cell for plain paint and inset each sample to avoid mip seams.
export const columns = 5
export const tiles = {
  paint: 0,
  ballast: 1,
  pavers: 2,
  porcelain: 3,
  cement: 4,
  brick: 5,
  glass: 6,
  grille: 7,
  tactile: 8,
  dark: 9,
  timber: 10,
  asphalt: 11,
  comic: 12,
  bands: 13,
  verdure: 14,
  wayfinding: 15,
  casement: 16,
  shutter: 17,
  door: 18,
  store: 19,
  metal: 20,
  clerestory: 21,
  slab: 22,
  seating: 23,
  route: 24,
} as const
export type Tile = keyof typeof tiles
// Batch the repeating track hardware into a single indexed mesh per section.
// Per-face and per-vertex shading avoid a light and draw call per tunnel lamp.
export class Batch {
  private positions: number[] = []
  private shades: number[] = []
  private indices: number[] = []
  private patterns: number[] = []
  // Place a group made from several independent local frames on one datum.
  atHeight(base: number, draw: () => void) {
    const first = this.positions.length
    draw()
    if (base) for (let i = first + 1; i < this.positions.length; i += 3) this.positions[i] += base
  }
  quad(
    a: Vec,
    b: Vec,
    c: Vec,
    d: Vec | null,
    hex: string,
    light = 1,
    far = light,
    tile?: Tile | number,
  ) {
    const i = this.positions.length / 3,
      color = tint(hex)
    const { r, g, b: blue } = color
    const rl = r * light,
      gl = g * light,
      bl = blue * light,
      rf = r * far,
      gf = g * far,
      bf = blue * far
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
    this.shades.push(rl, gl, bl, rl, gl, bl, rf, gf, bf)
    this.indices.push(i, i + 1, i + 2)
    if (d) {
      this.positions.push(d[0], d[1], d[2])
      this.shades.push(rf, gf, bf)
      this.indices.push(i, i + 2, i + 3)
      if (tile) this.patterns.push(i, typeof tile === 'number' ? tile : tiles[tile])
    }
  }
  triangle(a: Vec, b: Vec, c: Vec, hex: string, light = 1, far = light) {
    this.quad(a, b, c, null, hex, light, far)
  }
  // Straight round tubing, in any orientation, baked with the other fittings.
  rod(a: Vec, b: Vec, r: number, hex: string, steps = 6) {
    const axis = new Vector3(...b).sub(new Vector3(...a)).normalize()
    const tangent = new Vector3(0, 1, 0)
    if (Math.abs(axis.y) > 0.95) tangent.set(1, 0, 0)
    tangent.cross(axis).normalize()
    const other = new Vector3().crossVectors(axis, tangent)
    const ring = (p: Vec, i: number): Vec => {
      const angle = (i * 2 * Math.PI) / steps
      return new Vector3(...p)
        .addScaledVector(tangent, r * Math.cos(angle))
        .addScaledVector(other, r * Math.sin(angle))
        .toArray()
    }
    for (let i = 0; i < steps; i++) {
      const light = 0.83 + 0.36 * Math.cos(((i + 0.5) * Math.PI * 2) / steps)
      this.quad(ring(a, i), ring(a, i + 1), ring(b, i + 1), ring(b, i), hex, light)
    }
  }
  strip(
    a: Frame,
    b: Frame,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    hex: string,
    light = 1,
    far = light,
    tile?: Tile,
  ) {
    this.quad(
      point(a, x1, y1),
      point(a, x2, y2),
      point(b, x2, y2),
      point(b, x1, y1),
      hex,
      light,
      far,
      tile,
    )
  }
  // A tapered cylinder or dome built from one continuous radial profile.
  lathe(
    f: Frame,
    rings: [height: number, radius: number, brightness?: number][],
    hex: string,
    steps = 12,
    depth = 1,
  ) {
    const vertex = (i: number, [y, r]: (typeof rings)[number]) => {
      const a = (i * 2 * Math.PI) / steps
      return point(f, Math.sin(a) * r, y, Math.cos(a) * r * depth)
    }
    for (let i = 0; i < steps; i++) {
      const light = 0.85 + 0.21 * Math.cos(((i + 0.5) * 2 * Math.PI) / steps + 0.88)
      for (let j = 1; j < rings.length; j++) {
        const low = rings[j - 1],
          high = rings[j]
        this.quad(
          vertex(i, low),
          vertex(i + 1, low),
          vertex(i + 1, high),
          high[1] ? vertex(i, high) : null,
          hex,
          light * (low[2] ?? 1),
          light * (high[2] ?? 1),
        )
      }
    }
  }
  beam(
    a: Frame,
    b: Frame,
    x: number,
    base: number,
    w: number,
    h: number,
    hex: string,
    light = 1,
    far = light,
  ) {
    const l = x - w / 2,
      r = x + w / 2,
      t = base + h
    this.strip(a, b, l, base, l, t, hex, light * 0.55, far * 0.55)
    this.strip(a, b, r, base, r, t, hex, light * 0.75, far * 0.75)
    this.strip(a, b, l, t, r, t, hex, light, far)
    this.strip(a, b, l, base, r, base, hex, light * 0.34, far * 0.34)
  }
  box(
    f: Frame,
    x: number,
    base: number,
    along: number,
    w: number,
    h: number,
    len: number,
    hex: string,
    light = 1,
    compact = false,
  ) {
    const l = x - w / 2,
      r = x + w / 2,
      t = base + h,
      p = along - len / 2,
      q = along + len / 2
    const a = point(f, l, base, p),
      b = point(f, r, base, p),
      c = point(f, r, t, p),
      d = point(f, l, t, p)
    const A = point(f, l, base, q),
      B = point(f, r, base, q),
      C = point(f, r, t, q),
      D = point(f, l, t, q)
    // Narrow mouldings and rods can share their eight corners. Use
    // vertex shading so they still catch the light along the upper edge.
    if (compact) {
      const i = this.positions.length / 3
      this.quad(a, b, c, d, hex, light * 0.52, light)
      this.quad(A, B, C, D, hex, light * 0.44, light * 0.89)
      for (let j = 0; j < 4; j++) {
        const u = i + j,
          v = i + ((j + 1) % 4)
        this.indices.push(u, v, v + 4, u, v + 4, u + 4)
      }
      return
    }
    this.quad(a, b, c, d, hex, light * 0.78)
    this.quad(A, B, C, D, hex, light * 0.62)
    this.quad(a, d, D, A, hex, light * 0.6)
    this.quad(b, c, C, B, hex, light * 0.87)
    this.quad(d, c, C, D, hex, light)
    this.quad(a, b, B, A, hex, light * 0.39)
  }
  finish(material = paint) {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new Float32BufferAttribute(this.shades, 3))
    if (this.patterns.length || material.map) {
      const uv = new Float32Array((this.positions.length / 3) * 2)
      // CanvasTexture flips the canvas vertically. Blank paint lives at the top left.
      const step = 1 / columns,
        inset = 0.003,
        size = step - 2 * inset
      for (let i = 0; i < uv.length; i += 2) {
        uv[i] = step / 2
        uv[i + 1] = 1 - step / 2
      }
      for (let i = 0; i < this.patterns.length; i += 2) {
        const cell = this.patterns[i + 1],
          u = (cell % columns) * step + inset,
          v = 1 - Math.floor(cell / columns) * step - inset
        uv.set([u, v - size, u + size, v - size, u + size, v, u, v], this.patterns[i] * 2)
      }
      geo.setAttribute('uv', new BufferAttribute(uv, 2))
    }
    geo.setIndex(this.indices)
    geo.computeBoundingSphere()
    return new Mesh(geo, material)
  }
}
