export function validObservation(source: 'gps' | 'network', time: number, now: number) {
  const age = now - time
  return age >= -15 && age < (source === 'gps' ? 36 : 90)
}

// Display only. Never feed projected metres into boarding, arrival, or notifications.
export interface Coast {
  speed: number
  limit: number
}

// Slow down as the last report ages and brake to a halt before the next
// platform. This is shared by the local trams, national fleet and cabs.
export function coastDistance({ speed, limit }: Coast, seconds: number) {
  const remaining = Math.min(300, limit)
  if (!(remaining > 0) || !(speed >= 0.6) || !(seconds > 0)) return 0
  const age = Math.min(46, seconds)
  const elapsed = age <= 12 ? age : 12 + (age - 12) * 0.75 * (1 - (age - 12) / 68)
  const projected = elapsed * Math.min(speed, 20)
  const braking = Math.min(65, remaining / 2, speed * 3)
  const cruise = remaining - braking
  if (projected <= cruise) return projected
  const rest = Math.max(0, 1 - (projected - cruise) / (2 * braking))
  return remaining - braking * rest * rest
}
