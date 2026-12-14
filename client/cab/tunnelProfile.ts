import { hasAlignment } from '../../shared/routeShape'
import type { Mode, TripResult } from '../../shared/transit'
import type { Span } from '../../shared/railSurvey'
import type { Track } from '../../shared/geo'
import { serviceCourse, type ServiceCourse } from './serviceCourse'
import { lookupTunnels } from './tunnels'

export const tunnelStep = 3
const block = 96
export type TunnelPath = { path: Track; tunnels?: Span[] }
type Profile = { inside: (s: number) => boolean; section: (s: number) => TunnelPath | undefined }
const openAir: Profile = { inside: () => false, section: () => undefined }
const profiles = new WeakMap<Track, { mode: Mode; profile: Profile }>()

export function tunnelProfile(trip: TripResult, course = serviceCourse(trip)): Profile {
  if (!course || !hasAlignment(trip)) return openAir
  const { mode } = trip.line
  const known = profiles.get(course.path)
  if (known?.mode === mode) return known.profile
  const profile = scanCourse(course, lookupTunnels(mode), course.aligned)
  profiles.set(course.path, { mode, profile })
  return profile
}

// Sample only the vicinity of the traveller. A long train route can cross
// Belgium without ever needing a scan of all its streets and tunnels.
export function scanCourse(
  { path, centerline, heading }: Pick<ServiceCourse, 'path' | 'centerline' | 'heading'>,
  covered: ReturnType<typeof lookupTunnels>,
  aligned: (s: number) => boolean = () => true,
): Profile {
  const count = Math.ceil(path.total / tunnelStep)
  if (!count) return openAir
  const samples = new Uint8Array(count)
  const filtered = new Uint8Array(count)
  const nearest = (i: number) => Math.min(count - 1, Math.max(0, i))
  function raw(index: number) {
    const i = nearest(index)
    if (!samples[i]) {
      const s = Math.min(path.total, (i + 0.5) * tunnelStep)
      samples[i] = aligned(s) && covered(centerline(s), heading(s)) ? 2 : 1
    }
    return samples[i] === 2
  }
  // Reject isolated crossings. Fill only a small break between two confirmed
  // strips (such as the gap between a station polygon and its running tunnel).
  function strip(i: number) {
    if (!raw(i)) return false
    let size = 1
    for (const sign of [-1, 1]) {
      for (let k = 1; k < 5 && raw(i + sign * k); k++) if (++size === 5) return true
    }
    return false
  }
  function below(index: number) {
    const i = nearest(index)
    if (!filtered[i]) {
      if (!aligned(Math.min(path.total, (i + 0.5) * tunnelStep))) {
        filtered[i] = 1
        return false
      }
      let inside = strip(i)
      if (!inside) {
        let n = 1
        while (n <= 3 && !strip(i - n)) n++
        for (let m = 1; n + m <= 4; m++) {
          if (strip(i + m)) {
            inside = true
            break
          }
        }
      }
      filtered[i] = inside ? 2 : 1
    }
    return filtered[i] === 2
  }
  let window: TunnelPath | undefined
  let center = -Infinity
  function section(s: number) {
    const i = Math.floor(s / tunnelStep)
    if (!below(i)) return
    if (window && Math.abs(center - i) < block) return window
    center = i
    const tunnels: Span[] = []
    const end = Math.min(count, i + 3 * block)
    let start: number | undefined
    for (let j = Math.max(0, i - 3 * block); j <= end; j++) {
      if (j < end && below(j)) start ??= j
      else if (start !== undefined) {
        tunnels.push([start * tunnelStep, Math.min(path.total, j * tunnelStep)])
        start = undefined
      }
    }
    window = { path, tunnels }
    return window
  }
  return { inside: (s) => below(Math.floor(s / tunnelStep)), section }
}
