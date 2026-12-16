import type { Map as GlMap } from 'maplibre-gl'
import { clamp, distance, mix } from '../../shared/geo'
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
export function settleFocus(from: Coord, to: Coord, elapsed: number, duration = 420) {
  const x = clamp(elapsed / duration, 0, 1)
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
    duration = 420,
    lastTarget: Coord | undefined,
    from: Coord | undefined
  function rejoin() {
    if (!closed && !reduced) {
      from = map.getCenter().toArray()
      duration = 420
      lastTarget = undefined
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
    if (current && !reduced) {
      // A discontinuity after a missing signal should only start one rejoin.
      // No easing on normal frames, where the fleet already does it.
      if (!from && lastTarget && distance(lastTarget, current) > 9) {
        from = map.getCenter().toArray()
        resumeAt = t
        duration = clamp(320 + distance(from, current) * 4, 380, 1400)
      }
      lastTarget = current
    }
    if (from && t >= resumeAt + duration) from = undefined
    const point = current && from ? settleFocus(from, current, t - resumeAt, duration) : current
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
