// Bound the backing buffer on high-density screens, both in the cab and
// on the moving, transparent vehicle layer. Keep the static map sharp.
export function renderScale(width: number, height: number, ratio = window.devicePixelRatio) {
  return Math.min(ratio, 2, Math.sqrt(2300000 / (width * height)))
}

// Numeric animation rates are independent of the screen refresh rate. Sleep
// between frames and defer the final paint to the browser's compositor.
export function renderLoop(
  paint: (now: number) => number | void,
  host: Pick<
    Window,
    | 'document'
    | 'performance'
    | 'requestAnimationFrame'
    | 'cancelAnimationFrame'
    | 'setTimeout'
    | 'clearTimeout'
  > = window,
) {
  let timer: number | undefined
  let frame: number | undefined
  let due = 0

  function cancel() {
    if (frame != null) host.cancelAnimationFrame(frame)
    if (timer != null) host.clearTimeout(timer)
    frame = timer = undefined
  }
  function queue() {
    timer = undefined
    if (frame == null && !host.document.hidden) frame = host.requestAnimationFrame(render)
  }
  function render(now: number) {
    frame = undefined
    if (host.document.hidden) return
    if (now < due - 1) return queue()
    const fps = paint(now)
    if (!fps) return
    due = now + 1000 / fps
    const delay = due - host.performance.now() - 7
    if (delay > 1) timer = host.setTimeout(queue, delay)
    else queue()
  }
  function request() {
    if (timer != null) host.clearTimeout(timer)
    due = 0
    queue()
  }
  // Synchronize immediately when the base map has already moved this frame.
  function flush() {
    cancel()
    due = 0
    render(host.performance.now())
  }
  return { request, cancel, flush }
}

// Aim for subpixel steps at city scale. A close-up needs more frames than
// an overview where a tram can spend several seconds crossing a single pixel.
export function tramFrameRate(pixelsPerSecond: number) {
  if (!(pixelsPerSecond > 0)) return 0
  return Math.min(24, Math.max(3, Math.ceil(pixelsPerSecond * 1.6)))
}
