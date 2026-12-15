import type { Map as GlMap } from 'maplibre-gl'

// A valid vector overlay can sit on an otherwise empty map. Check a tiny,
// transient sample of the map canvas, never the page, labels or GPS markers.
// A cleared WebGL buffer is inconclusive, as are privacy-blocked canvas reads.
export function flatFrame(data: Uint8ClampedArray): boolean | undefined {
  const total = Math.floor(data.length / 4)
  if (!total) return
  let candidate = 0,
    balance = 0,
    opaque = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 245) continue
    opaque++
    const rgb = (data[i] << 16) + (data[i + 1] << 8) + data[i + 2]
    if (!balance) candidate = rgb
    balance += rgb === candidate ? 1 : -1
  }
  if (opaque < total * 0.9) return
  const r = candidate >> 16,
    g = (candidate >> 8) & 255,
    b = candidate & 255
  let matched = 0
  for (let i = 0; i < data.length; i += 4) {
    if (
      data[i + 3] >= 245 &&
      Math.abs(data[i] - r) <= 2 &&
      Math.abs(data[i + 1] - g) <= 2 &&
      Math.abs(data[i + 2] - b) <= 2
    )
      matched++
  }
  return matched >= opaque * 0.935
}
function sample(map: GlMap) {
  const canvas = map.getCanvas()
  if (canvas.classList?.contains('google-routes')) return
  if (!canvas.width || !canvas.height || map.getZoom() < 9 || map.getZoom() > 19) return
  try {
    const probe = document.createElement('canvas')
    probe.width = 36
    probe.height = 24
    const context = probe.getContext('2d', { willReadFrequently: true })
    if (!context) return
    context.imageSmoothingEnabled = false
    context.drawImage(canvas, 0, 0, probe.width, probe.height)
    return flatFrame(context.getImageData(0, 0, probe.width, probe.height).data)
  } catch {
    return
  }
}

type HealthOptions = {
  standard: boolean
  paused: () => boolean
  loading?: (value: boolean) => void
  confirmed: () => void
  failed: () => void
}
type Host = Pick<Window, 'setTimeout' | 'clearTimeout'>
// Debounce camera changes, not animation frames. Confirm a flat image twice
// on the same stationary viewport before replacing a live basemap.
export function watchViewport(
  map: GlMap,
  { standard, paused, loading, confirmed, failed }: HealthOptions,
  host: Host = window,
  inspect = sample,
) {
  let closed = false
  let pending = false
  let checked = false
  let first = true
  let badTile = false
  let delayed = false
  function delay(value: boolean) {
    if (value === delayed) return
    delayed = value
    loading?.(value)
  }
  let second = false
  let timer: number | undefined
  const cancel = () => {
    host.clearTimeout(timer)
    timer = undefined
    pending = false
  }
  function schedule(delay: number) {
    if (closed) return
    cancel()
    timer = host.setTimeout(() => {
      timer = undefined
      if (closed || paused() || map.isMoving()) return
      pending = true
      map.triggerRepaint()
    }, delay)
  }
  function render() {
    if (closed || !pending || paused() || map.isMoving()) return
    pending = false
    const ready = map.areTilesLoaded()
    if (!ready && !badTile && !delayed) {
      // A stalled tile may prevent idle altogether. Show progress after
      // the initial debounce, then verify the rendered map before acting.
      if (!first) delay(true)
      if (!first) schedule(5400)
      return
    }
    const flat = standard || badTile || delayed ? inspect(map) : undefined
    if (flat === true) {
      if (!second) {
        second = true
        if (!first) delay(true)
        schedule(ready ? 1650 : 3900)
        return
      }
      close()
      failed()
      return
    }
    delay(false)
    checked = true
    first = second = badTile = false
    confirmed()
  }
  function moved() {
    if (closed) return
    cancel()
    second = false
    delay(false)
    checked = false
    if (!paused()) schedule(first ? 40 : 850)
  }
  function idle() {
    if (closed || checked || pending || paused() || second) return
    if (timer === undefined || delayed) schedule(first ? 0 : delayed ? 40 : 450)
  }
  function problem() {
    if (closed) return
    badTile = true
    checked = false
    if (!pending && timer === undefined && !paused()) schedule(1250)
  }
  function close() {
    if (closed) return
    closed = true
    delay(false)
    cancel()
    map.off('render', render)
    map.off('idle', idle)
    map.off('moveend', moved)
    map.off('resize', moved)
  }
  map.on('render', render)
  map.on('idle', idle)
  map.on('moveend', moved)
  map.on('resize', moved)
  return { close, moved, problem }
}
