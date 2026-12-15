import type { Map as GlMap } from 'maplibre-gl'
import { clamp, mix } from '../../shared/geo'
import type { Coord } from '../../shared/types'
import { standardOf, guiding } from './standard'
import { canFrame } from './viewport'

export function followDelta(map: Pick<GlMap, 'project' | 'getCenter'>, target: Coord) {
  const p = map.project(target),
    center = map.project(map.getCenter())
  return Math.hypot(p.x - center.x, p.y - center.y)
}

// A pinch around a finger can leave the vehicle away from the screen centre.
// Resume from the actual position after the gesture. The target keeps moving.
export function settleFocus(from: Coord, to: Coord, elapsed: number) {
  const x = clamp(elapsed / 420, 0, 1)
  return mix(from, to, x * x * (3 - 2 * x))
}

// Follow the *drawn* vehicle. Provider timestamps, acceleration, turns and
// station stops belong to the fleet, never to a separate camera timer.
export function followVehicle(map: GlMap, sample: (now: number) => Coord | undefined, reduced: boolean) {
  const google = standardOf(map)?.surface
  let raf: number | undefined,
    timer: number | undefined,
    closed = false,
    last = -Infinity,
    lastMotion = -Infinity
  let resumeAt = 0,
    from: Coord | undefined
  function rejoin() {
    if (!closed && !reduced) {
      from = map.getCenter().toArray()
      resumeAt = performance.now() + 165
    }
    wake()
  }
  function cancel() {
    if (raf != null) cancelAnimationFrame(raf)
    if (timer != null) window.clearTimeout(timer)
    raf = timer = undefined
  }
  function wake() {
    cancel()
    if (!closed && !document.hidden) raf = requestAnimationFrame(frame)
  }
  function frame(t: number) {
    raf = undefined
    if (closed || document.hidden) return
    if (t - last < 15) {
      raf = requestAnimationFrame(frame)
      return
    }
    last = t
    const usable = !map.isZooming() && canFrame(map.getContainer()) && !guiding(map)
    const current = usable ? sample(Date.now() / 1000) : undefined
    if (from && t >= resumeAt + 420) from = undefined
    const point = current && from ? settleFocus(from, current, t - resumeAt) : current
    const move = point && followDelta(map, point) > (reduced ? 2 : 0.18)
    if (point && move) {
      lastMotion = t
      if (google) google.follow(point)
      else if (!map.isMoving()) map.jumpTo({ center: point })
    }
    if (reduced || (!from && t - lastMotion > 320)) timer = window.setTimeout(wake, reduced ? 950 : 72)
    else raf = requestAnimationFrame(frame)
  }
  const done = () => {
    if (closed) return
    closed = true
    cancel()
    document.removeEventListener('visibilitychange', wake)
    map.off('remove', done)
    map.off('dragstart', done)
    map.off('zoomend', rejoin)
  }
  document.addEventListener('visibilitychange', wake)
  map.on('remove', done)
  map.on('dragstart', done)
  map.on('zoomend', rejoin)
  wake()
  return done
}
