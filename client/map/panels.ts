type Patch = {
  left: number
  right: number
  bottom: number
  top: number
  color: string
  low: number
  high: number
}
type DrawPatch = (
  left: number,
  right: number,
  bottom: number,
  top: number,
  color: string,
  low: number,
  high: number,
) => void

// Cut the window, door or stripe out of the paint below it before building
// the mesh. Only one opaque surface reaches the depth buffer at each point.
export function panels() {
  const pieces: Patch[] = []
  function paint(
    left: number,
    right: number,
    bottom: number,
    top: number,
    color: string,
    low = 1,
    high = low,
  ) {
    if (right <= left || top <= bottom) return
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i]
      const l = Math.max(left, p.left),
        r = Math.min(right, p.right)
      const b = Math.max(bottom, p.bottom),
        t = Math.min(top, p.top)
      if (l >= r || b >= t) continue
      pieces[i] = pieces[pieces.length - 1]
      pieces.pop()
      const light = (z: number) => p.low + (p.high - p.low) * ((z - p.bottom) / (p.top - p.bottom))
      if (l - p.left > 1e-6) pieces.push({ ...p, right: l })
      if (p.right - r > 1e-6) pieces.push({ ...p, left: r })
      if (b - p.bottom > 1e-6) pieces.push({ ...p, left: l, right: r, top: b, high: light(b) })
      if (p.top - t > 1e-6) pieces.push({ ...p, left: l, right: r, bottom: t, low: light(t) })
    }
    pieces.push({ left, right, bottom, top, color, low, high })
  }
  function draw(emit: DrawPatch) {
    for (const p of pieces) emit(p.left, p.right, p.bottom, p.top, p.color, p.low, p.high)
  }
  return { paint, draw }
}
