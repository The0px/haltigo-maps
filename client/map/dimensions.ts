import type { Stock } from '../../shared/fleet'

// Longitudinal distances here are in model metres, before map magnification.
export const seam = (v: Stock) => (v.kind === 'bus' ? 0 : v.kind === 'tram' ? 0.49 : 0.59)

export function proportions(v: Stock, scale: number) {
  const long = v.kind === 'train' || v.kind === 'metro'
  const extra = Math.min(1, Math.max(0, (scale - 1) / (long ? 2 : 4)))
  const width = 1 + extra * (long ? 1.24 : v.kind === 'tram' ? 0.32 : 0.05)
  const height = 1 + extra * (long ? 0.86 : v.kind === 'tram' ? 0.2 : 0)
  return { width, height }
}

export function maximumBend(v: Stock, scale: number) {
  const halfWidth = (v.width * proportions(v, scale).width) / 2
  // Leave space for the compressed inner folds, even at neighbourhood scale.
  const clearance = (2 * Math.atan((seam(v) - 0.055) / halfWidth) * 180) / Math.PI
  return v.count === 1 ? 0 : Math.min(v.kind === 'tram' ? 38 : v.kind === 'metro' ? 14 : 10, clearance)
}

// Beyond this zoom the vehicle is a magnified symbol. An axle must not sample
// an unrelated bend or the return trip on the other side of a turning loop.
export function wheelbaseScale(scale: number, wheelbase: number) {
  return Math.min(scale, Math.max(1.35, 122 / wheelbase))
}
