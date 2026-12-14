import type { Map as GlMap } from 'maplibre-gl'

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
      !!map.getSource('base') &&
      !!map.getSource('rails') &&
      map.isSourceLoaded('base') &&
      map.isSourceLoaded('rails') &&
      map.areTilesLoaded() &&
      overlaysReady()
    )
  }
  function stop() {
    stopped = true
    map.off('idle', idle)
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
  function repaint() {
    if (!stopped && !document.hidden) map.triggerRepaint()
  }
  map.on('idle', idle)
  document.addEventListener('visibilitychange', repaint)
  repaint()
  return stop
}
