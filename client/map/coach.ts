import { Batch } from '../city/batch'
import type { Vec } from '../city/space'
const sides = [-1, 1]
// All vehicle geometry uses metres with the nose along +Y and up along +Z.
export function coach(sign = 1) {
  const b = new Batch()
  const p = (x: number, d: number, z: number): Vec => [sign * x, sign * d, z]
  function panel(a: Vec, c: Vec, d: Vec, e: Vec, colour: string, reverse = false, low = 1, high = low) {
    if (reverse) b.quad(c, a, e, d, colour, low, high)
    else b.quad(a, c, d, e, colour, low, high)
  }
  function flank(
    s: number,
    x: number,
    from: number,
    to: number,
    bottom: number,
    top: number,
    colour: string,
    low = 1,
    high = low,
  ) {
    panel(
      p(s * x, from, bottom),
      p(s * x, to, bottom),
      p(s * x, to, top),
      p(s * x, from, top),
      colour,
      s < 0,
      low,
      high,
    )
  }
  function box(x: number, d: number, z: number, w: number, l: number, h: number, colour: string) {
    const lft = x - w / 2,
      r = x + w / 2,
      a = d - l / 2,
      c = d + l / 2,
      t = z + h
    for (const s of sides) {
      const u = x + (s * w) / 2,
        v = d + (s * l) / 2
      panel(p(u, a, z), p(u, c, z), p(u, c, t), p(u, a, t), colour, s < 0)
      panel(p(lft, v, z), p(r, v, z), p(r, v, t), p(lft, v, t), colour, s > 0)
    }
    panel(p(lft, a, t), p(r, a, t), p(r, c, t), p(lft, c, t), colour)
    panel(p(lft, a, z), p(r, a, z), p(r, c, z), p(lft, c, z), colour, true)
  }
  return { b, p, panel, flank, box }
}
