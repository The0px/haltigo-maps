import { clamp } from '../../shared/geo'

export type Gaze = { yaw: number; tilt: number }
export const forward: Gaze = { yaw: 0, tilt: 0 }
const wrap = (yaw: number) => Math.atan2(Math.sin(yaw), Math.cos(yaw))
export function look(from: Gaze, x: number, y: number, width: number, height: number): Gaze {
  const horizontal = wrap((x / Math.max(260, width)) * 2.34 + from.yaw)
  const vertical = clamp((y / Math.max(280, height)) * 1.12 + from.tilt, -0.96, 0.68)
  return { yaw: horizontal, tilt: vertical }
}
export function easeGaze(from: Gaze, to: Gaze, t: number) {
  const u = clamp(t, 0, 1)
  const k = u * u * (3 - 2 * u)
  return {
    yaw: wrap(from.yaw + wrap(to.yaw - from.yaw) * k),
    tilt: from.tilt + (to.tilt - from.tilt) * k,
  }
}

// One render clock handles both head movement and the route. An idle,
// paused cab stops painting once the user has let go.
export function cabLook(
  canvas: HTMLCanvasElement,
  request: () => void,
  changed: (v: boolean) => void,
  reduced: boolean,
) {
  let gaze = forward
  let glide: { from: Gaze; to: Gaze; start: number; duration: number } | undefined
  let drag: { id: number; x: number; y: number; start: Gaze; w: number; h: number } | undefined
  function move(g: Gaze) {
    const wasCentered = gaze === forward
    gaze = Math.abs(g.yaw) + Math.abs(g.tilt) < 0.008 ? forward : g
    if (wasCentered !== (gaze === forward)) changed(gaze !== forward)
  }
  function panTo(to: Gaze) {
    drag = undefined
    glide = undefined
    if (reduced) move(to)
    else if (gaze !== to) {
      const duration = 285 + Math.abs(wrap(to.yaw - gaze.yaw)) * 121
      glide = { from: gaze, to, start: performance.now(), duration }
    }
    request()
  }
  const center = () => panTo(forward)
  const rear = () => panTo({ yaw: Math.PI, tilt: -0.066 })
  function start(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    glide = undefined
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      start: gaze,
      w: canvas.clientWidth,
      h: canvas.clientHeight,
    }
  }
  function pan(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return
    move(look(drag.start, e.clientX - drag.x, e.clientY - drag.y, drag.w, drag.h))
    request()
  }
  function release(e: PointerEvent) {
    if (e.pointerId === drag?.id) drag = undefined
  }
  function key(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const horizontal = e.key === 'ArrowRight' ? -1 : e.key === 'ArrowLeft' ? 1 : 0
    const vertical = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
    if (horizontal || vertical) {
      glide = undefined
      move(look(gaze, horizontal * 30, vertical * 24, 320, 320))
      request()
    } else if (e.key === 'Home' || e.key === 'Enter') center()
    else if (e.key === 'End') rear()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  canvas.addEventListener('pointerdown', start)
  canvas.addEventListener('pointermove', pan)
  canvas.addEventListener('lostpointercapture', release)
  canvas.addEventListener('dblclick', center)
  canvas.addEventListener('keydown', key)
  return {
    center,
    rear,
    sample(now: number) {
      if (glide) {
        const t = (now - glide.start) / glide.duration
        if (t >= 1) {
          move(glide.to)
          glide = undefined
        } else move(easeGaze(glide.from, glide.to, t))
      }
      return { ...gaze, returning: !!glide }
    },
    dispose() {
      canvas.removeEventListener('pointerdown', start)
      canvas.removeEventListener('pointermove', pan)
      canvas.removeEventListener('lostpointercapture', release)
      canvas.removeEventListener('dblclick', center)
      canvas.removeEventListener('keydown', key)
    },
  }
}
