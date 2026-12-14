import { renderLoop, watchContext } from '../render'
import { canFrame } from '../map/viewport'
import { cabLook, type Gaze } from '../cab/look'

type World = {
  resize: (width: number, height: number) => void
  restore: () => void
  dispose: () => void
}
export type ViewFailure = 'restoring' | 'failed'

// Both first-person views have a single on-demand frame loop, including
// pointer gestures, camera interpolation and deferred street geometry.
export function viewport<T extends World>(
  canvas: HTMLCanvasElement,
  reduced: boolean,
  turn: (turned: boolean) => void,
  fail: (state?: ViewFailure) => void,
  create: (refresh: () => void) => T,
  paint: (world: T, now: number, quality: number, view: Gaze) => boolean,
) {
  let world: T
  let stopped = false,
    visible = false,
    drawable = false
  const loop = renderLoop((now, quality) => {
    if (!visible || !drawable || stopped) return
    try {
      const view = look.sample(now)
      return paint(world, now, quality, view) || view.returning
    } catch {
      halt()
    }
  })
  function request() {
    if (!stopped && visible && drawable && !document.hidden) loop.request()
    else loop.cancel()
  }
  function halt() {
    stopped = true
    loop.cancel()
    fail('failed')
  }
  try {
    world = create(request)
  } catch {
    halt()
    return
  }
  turn(false)
  const look = cabLook(canvas, request, turn, reduced)
  const resize = () => {
    drawable = canFrame(canvas)
    if (drawable) world.resize(canvas.clientWidth, canvas.clientHeight)
    request()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  fail()
  const stopWatching = watchContext(canvas, (lost) => {
    stopped = lost
    fail(lost ? 'restoring' : undefined)
    if (lost) return loop.cancel()
    try {
      world.restore()
      resize()
    } catch {
      halt()
    }
  })
  document.addEventListener('visibilitychange', request)
  resize()
  return {
    look,
    request,
    show(active: boolean) {
      visible = active
      request()
    },
    dispose() {
      stopped = true
      look.dispose()
      loop.cancel()
      observer.disconnect()
      document.removeEventListener('visibilitychange', request)
      stopWatching()
      world.dispose()
    },
  }
}
