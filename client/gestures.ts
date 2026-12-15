// MapLibre and Google Maps handle their own touch events. Cancel only the browser's
// default page pinch, after the map has received both pointers, including
// mixed touches (e.g. a station label and a sheet) and dialogs in portals.
export function guardMapPinch(event: TouchEvent, installed = false) {
  if (!event.cancelable || event.defaultPrevented || event.touches.length < 2) return
  if (
    installed ||
    Array.from(event.touches).some((t) => (t.target as Partial<Element>).closest?.('[data-map-surface]'))
  )
    event.preventDefault()
}

export function standalone(display: MediaQueryList) {
  return display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

// Run before mounting the interface, even in landscape or on a tablet.
// Normal browser tabs keep pinch-to-read on text and forms.
export function bindGestures(native = false) {
  const display = window.matchMedia('(display-mode: standalone)')
  const viewport = document.querySelector<HTMLMetaElement>('meta[name=viewport]')
  const initial = viewport?.content
  let installed = false
  function update() {
    installed = native || standalone(display)
    document.documentElement.style.touchAction = installed ? 'pan-x pan-y' : ''
    if (viewport && initial)
      viewport.content = installed
        ? initial + ', minimum-scale=1, maximum-scale=1, user-scalable=no'
        : initial
  }
  update()
  display.addEventListener('change', update)
  const guard = (event: TouchEvent) => guardMapPinch(event, installed)
  document.addEventListener('touchstart', guard, { passive: false })
  document.addEventListener('touchmove', guard, { passive: false })
  return () => {
    display.removeEventListener('change', update)
    document.removeEventListener('touchstart', guard)
    document.removeEventListener('touchmove', guard)
    document.documentElement.style.removeProperty('touch-action')
    if (viewport && initial) viewport.content = initial
  }
}
