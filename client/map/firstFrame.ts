import type { Map as GlMap } from 'maplibre-gl'
import { standardOf } from './standard'

// A cold WebView may still be compiling the style when the original ten
// seconds expire. Extend the deadline once per real milestone, never on a
// repeated progress event. A disconnected provider cannot keep it alive.
export function watchBasemap(
  kind: 'standard' | 'slow' | 'open' | 'saved',
  fallback: () => void,
  host: Pick<Window, 'setTimeout' | 'clearTimeout'> = window,
) {
  let phase = 0
  let paused = false
  let remaining: number | undefined
  let timeout: number | undefined
  function stop() {
    remaining = undefined
    host.clearTimeout(timeout)
    timeout = undefined
  }
  function arm(delay: number) {
    stop()
    remaining = delay
    if (paused) return
    timeout = host.setTimeout(
      () => {
        timeout = undefined
        remaining = undefined
        fallback()
      },
      kind === 'slow' ? delay * 3 : delay,
    )
  }
  if (kind !== 'saved') arm(kind === 'open' ? 5500 : 10000)
  return {
    stop,
    // Loading is throttled or suspended by browsers in the background. Give
    // the current stage its normal deadline when the map is visible again.
    pause(value: boolean) {
      if (paused === value) return
      paused = value
      if (remaining !== undefined) arm(remaining)
    },
    progress(step: 'style' | 'tile') {
      const next = step === 'style' ? 1 : 2
      if (kind === 'open' || remaining === undefined || next <= phase) return
      phase = next
      arm(step === 'style' ? 12000 : 16000)
    },
  }
}

// A style can be loaded while all its vector tiles are still blank. Listen
// after drawRails has submitted its data. Custom city meshes have a separate
// work queue, and their last repaint will produce another idle event.
export function firstFrame(
  map: GlMap,
  overlaysReady: () => boolean,
  show: () => void,
  host: Pick<Window, 'document' | 'requestAnimationFrame' | 'cancelAnimationFrame'> = window,
) {
  const { document } = host
  let frame: number | undefined
  let stopped = false
  function ready() {
    return (
      !stopped &&
      !document.hidden &&
      !map.isMoving() &&
      (!!standardOf(map) || (!!map.getSource('base') && map.isSourceLoaded('base'))) &&
      !!map.getSource('rails') &&
      map.isSourceLoaded('rails') &&
      map.areTilesLoaded() &&
      overlaysReady()
    )
  }
  function stop() {
    stopped = true
    map.off('idle', idle)
    map.off('render', rendered)
    document.removeEventListener('visibilitychange', repaint)
    if (frame !== undefined) host.cancelAnimationFrame(frame)
  }
  function idle() {
    if (frame !== undefined || !ready()) return
    // Allow the separate tram canvas and the DOM markers to be composited.
    frame = host.requestAnimationFrame(() => {
      frame = undefined
      if (!ready()) return
      stop()
      show()
    })
  }
  // A busy WebView can draw the entire offline map without becoming idle.
  // Check only while opening and require the same fully composited frame.
  function rendered() {
    if (frame === undefined && !stopped && !document.hidden && overlaysReady() && map.loaded()) idle()
  }
  function repaint() {
    if (!stopped && !document.hidden) map.triggerRepaint()
  }
  map.on('idle', idle)
  map.on('render', rendered)
  document.addEventListener('visibilitychange', repaint)
  repaint()
  return stop
}
