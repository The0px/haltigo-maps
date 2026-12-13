import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
} from 'three'
import { point, type Frame, type Vec } from './path'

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
// Batch the repeating track hardware into a single indexed mesh per section.
// Per-face and per-vertex shading avoid a light and draw call per tunnel lamp.
export class Batch {
  private positions: number[] = []
  private shades: number[] = []
  private indices: number[] = []
  quad(a: Vec, b: Vec, c: Vec, d: Vec | null, hex: string, light = 1, far = light) {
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
    }
  }
  triangle(a: Vec, b: Vec, c: Vec, hex: string, light = 1, far = light) {
    this.quad(a, b, c, null, hex, light, far)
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
  ) {
    this.quad(point(a, x1, y1), point(a, x2, y2), point(b, x2, y2), point(b, x1, y1), hex, light, far)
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
    this.quad(a, b, c, d, hex, light * 0.78)
    this.quad(A, B, C, D, hex, light * 0.62)
    this.quad(a, d, D, A, hex, light * 0.6)
    this.quad(b, c, C, B, hex, light * 0.87)
    this.quad(d, c, C, D, hex, light)
    this.quad(a, b, B, A, hex, light * 0.39)
  }
  finish() {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new Float32BufferAttribute(this.shades, 3))
    geo.setIndex(this.indices)
    geo.computeBoundingSphere()
    return new Mesh(geo, paint)
  }
}
