import { clamp, turnAngle } from '../../shared/geo'
import { sampleMotion, stopped, type Motion } from './course'

type Orientation = Pick<DeviceOrientationEvent, 'alpha' | 'beta' | 'gamma' | 'absolute'> & {
  webkitCompassHeading?: number
  webkitCompassAccuracy?: number
}

const rad = Math.PI / 180
const degrees = (angle: number) => ((angle % 360) + 360) % 360

// The device axes use the screen's natural orientation. Project the top edge
// when flat and the rear camera axis when upright. Blending between the two
// keeps the heading continuous as the pedestrian raises their phone.
// https://www.w3.org/TR/orientation-event/#worked-example
export function phoneHeading(event: Orientation, screenAngle: number): number | undefined {
  const { alpha, beta, gamma, webkitCompassHeading: native, webkitCompassAccuracy: accuracy } = event
  if (!Number.isFinite(screenAngle)) return
  if (native != null) {
    if (!Number.isFinite(native) || native < 0 || native > 360) return
    if (accuracy != null && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 35)) return
    return degrees(native + screenAngle)
  }
  // An ordinary relative yaw starts at an arbitrary direction, even on a
  // phone that also sends absolute events. It cannot orient a route.
  if (!event.absolute || alpha == null || !Number.isFinite(alpha) || alpha < 0 || alpha > 360) return
  if (
    beta == null ||
    gamma == null ||
    !Number.isFinite(beta + gamma) ||
    Math.abs(beta) > 180 ||
    Math.abs(gamma) > 90
  )
    return
  const b = beta * rad,
    g = gamma * rad,
    s = screenAngle * rad
  const cb = Math.cos(b),
    sb = Math.sin(b),
    cg = Math.cos(g),
    sg = Math.sin(g)
  const topX = Math.sin(s) * cg
  const topY = Math.cos(s) * cb + Math.sin(s) * sb * sg
  const topZ = Math.cos(s) * sb - Math.sin(s) * cb * sg
  const backX = -sg,
    backY = sb * cg
  const vertical = cb * cg
  if (vertical < -0.65 || topZ < -0.85) return
  const t = topZ < -0.2 ? 0 : clamp((0.88 - vertical) / 0.53, 0, 1)
  const weight = t * t * (3 - 2 * t)
  const x = topX + weight * (backX - topX)
  const y = topY + weight * (backY - topY)
  if (Math.hypot(x, y) < 0.25) return
  return degrees(Math.atan2(x, y) / rad - alpha)
}

export function compassMotion(
  previous: Motion | undefined,
  heading: number,
  now: number,
  reduced: boolean,
) {
  if (!previous) return stopped(heading)
  const change = turnAngle(previous.to, heading)
  // Keep the phone still at rest, but do not staircase a slow, steady pan.
  const moving = now < previous.start + previous.ms && Math.abs(previous.to - previous.from) > 2.5
  if (Math.abs(change) < (moving ? 0.6 : 1.5)) return previous
  const from = sampleMotion(previous, now)
  const delta = turnAngle(from, heading)
  const to = from + delta
  return reduced ? stopped(to) : { from, to, start: now, ms: clamp(88 - Math.abs(delta) * 2, 45, 85) }
}

// Sensor events only replace the target and wake the active view. The camera,
// the map and both arrows all consume the same interpolated angle per frame.
export class WalkBearing {
  private readonly paints = new Set<(degrees: number) => void>()
  private readonly requests = new Set<() => void>()
  angle: number
  constructor(private motion: Motion) {
    this.angle = motion.from
  }
  move(next: Motion) {
    this.motion = next
    for (const request of this.requests) request()
  }
  wake(request: () => void) {
    this.requests.add(request)
    request()
    return () => {
      this.requests.delete(request)
    }
  }
  listen(paint: (degrees: number) => void) {
    this.paints.add(paint)
    paint(this.angle)
    return () => {
      this.paints.delete(paint)
    }
  }
  advance(now: number) {
    const angle = sampleMotion(this.motion, now)
    if (angle !== this.angle) {
      this.angle = angle
      for (const paint of this.paints) paint(angle)
    }
    return now < this.motion.start + this.motion.ms
  }
}

export type Alignment = 'ahead' | 'left' | 'right' | 'behind'

export function pathAlignment(angle: number, last?: Alignment): Alignment {
  const gap = Math.abs(angle)
  if (gap <= (last === 'ahead' ? 22 : 16)) return 'ahead'
  if (gap >= (last === 'behind' ? 145 : 153)) return 'behind'
  return angle > 0 ? 'right' : 'left'
}

export type CompassReading =
  | { status: 'active'; motion: Motion }
  | { status: 'waiting' | 'hidden' | 'weak' | 'unavailable'; motion?: undefined }

type Host = Pick<
  Window,
  | 'document'
  | 'screen'
  | 'orientation'
  | 'addEventListener'
  | 'removeEventListener'
  | 'setInterval'
  | 'clearInterval'
  | 'setTimeout'
  | 'clearTimeout'
>

// Keep only the most recent absolute reading. The 3D view interpolates on
// its existing frame clock. A quiet compass does not queue scene renders.
export function watchCompass(
  update: (reading: CompassReading) => void,
  reduced: boolean,
  host: Host = window,
  clock = () => performance.now(),
) {
  let latest: Orientation | undefined
  let motion: Motion | undefined
  let status: CompassReading['status'] | undefined
  let watchdog: number | undefined, pending: number | undefined, lost: number | undefined
  let lastReading = 0,
    published = -Infinity
  const screen = host.screen.orientation
  function clearReading() {
    host.clearTimeout(pending)
    host.clearTimeout(lost)
    pending = lost = undefined
    latest = motion = undefined
    published = -Infinity
  }
  function reset(next: Exclude<CompassReading['status'], 'active'>) {
    clearReading()
    if (next !== status) update({ status: next })
    status = next
  }
  function publish() {
    pending = undefined
    if (!latest || host.document.hidden) return
    const heading = phoneHeading(latest, screen?.angle ?? host.orientation ?? 0)
    if (heading == null) {
      // Some phones send a null fix between two valid ones while tilting.
      // Do not jump to the route and back for one dropped sample.
      if (!motion) return reset('weak')
      if (lost == null) lost = host.setTimeout(() => reset('weak'), 200)
      return
    }
    if (lost != null) {
      host.clearTimeout(lost)
      lost = undefined
    }
    const now = clock()
    const next = compassMotion(motion, heading, now, reduced)
    if (next === motion) return
    published = now
    status = 'active'
    motion = next
    update({ status, motion })
  }
  function read(event: Event) {
    if (host.document.hidden) return
    const sample = event as DeviceOrientationEvent & Orientation
    if (!sample.absolute && sample.webkitCompassHeading == null) return
    latest = sample
    lastReading = clock()
    if (pending != null) return
    const delay = 34 - (lastReading - published)
    if (delay > 0) pending = host.setTimeout(publish, delay)
    else publish()
  }
  function rotate() {
    host.clearTimeout(pending)
    publish()
  }
  function stop() {
    host.removeEventListener('deviceorientationabsolute', read)
    host.removeEventListener('deviceorientation', read)
    screen?.removeEventListener('change', rotate)
    host.clearInterval(watchdog)
    watchdog = undefined
    clearReading()
  }
  function start() {
    stop()
    if (host.document.hidden) return reset('hidden')
    reset('waiting')
    lastReading = clock()
    host.addEventListener('deviceorientationabsolute', read)
    host.addEventListener('deviceorientation', read)
    screen?.addEventListener('change', rotate)
    watchdog = host.setInterval(() => {
      if (clock() - lastReading < (motion ? 8000 : 5000)) return
      if (status === 'waiting') stop()
      reset('unavailable')
    }, 1000)
  }
  start()
  host.document.addEventListener('visibilitychange', start)
  return () => {
    stop()
    host.document.removeEventListener('visibilitychange', start)
  }
}
