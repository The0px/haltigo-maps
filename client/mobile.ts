import { createContext, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react'

const phoneQuery = '(max-width: 760px), (max-width: 1024px) and (max-height: 520px)'
export const phoneLayout = () => window.matchMedia(phoneQuery).matches
function subscribe(change: () => void) {
  const match = window.matchMedia(phoneQuery)
  match.addEventListener('change', change)
  return () => match.removeEventListener('change', change)
}

// A pinch can start on a map label and finish over the sheet. Leave single
// taps and pinch-to-read on timetables, forms and settings up to the browser.
export function guardMapPinch(event: TouchEvent) {
  if (!event.cancelable || event.defaultPrevented || event.touches.length < 2) return
  for (const touch of event.touches) {
    const target = touch.target as Partial<Element>
    if (target.closest?.('[data-map-surface]')) {
      event.preventDefault()
      break
    }
  }
}

// The on-screen keyboard can leave the layout viewport at its original height.
// Keep both the planner and dialogs within the visible area, without undoing pinch zoom.
export function usePhoneLayout() {
  const phone = useSyncExternalStore(subscribe, phoneLayout)
  useLayoutEffect(() => {
    if (!phone) return
    const root = document.documentElement
    const view = window.visualViewport
    let frame = 0
    function measure() {
      if (!view || Math.abs(view.scale - 1) > 0.01) return
      root.style.setProperty('--view-height', Math.round(view.height) + 'px')
      root.style.setProperty('--view-top', Math.round(view.offsetTop) + 'px')
      const keyboard = innerHeight - view.height > 100
      root.toggleAttribute('data-keyboard', keyboard)
      cancelAnimationFrame(frame)
      if (keyboard && document.activeElement?.closest('.modal-content')) {
        frame = requestAnimationFrame(() => {
          const field = document.activeElement
          if (field?.matches('.modal-content input')) field.scrollIntoView({ block: 'nearest' })
        })
      }
    }
    const app = document.getElementById('root')
    app?.addEventListener('touchstart', guardMapPinch, { passive: false })
    app?.addEventListener('touchmove', guardMapPinch, { passive: false })
    root.setAttribute('data-phone', '')
    measure()
    view?.addEventListener('resize', measure)
    view?.addEventListener('scroll', measure)
    return () => {
      cancelAnimationFrame(frame)
      view?.removeEventListener('resize', measure)
      view?.removeEventListener('scroll', measure)
      app?.removeEventListener('touchstart', guardMapPinch)
      app?.removeEventListener('touchmove', guardMapPinch)
      root.removeAttribute('data-phone')
      root.removeAttribute('data-keyboard')
      root.style.removeProperty('--view-height')
      root.style.removeProperty('--view-top')
    }
  }, [phone])
  return phone
}

export const MapAction = createContext<(() => void) | undefined>(undefined)

export type PhoneView = 'desktop' | 'pick' | 'home' | 'panel' | 'map'
type ScreenState = {
  phone: boolean
  picking: boolean
  home: boolean
  minimized: boolean
  searching: boolean
}
export function phoneView({ phone, picking, home, minimized, searching }: ScreenState): PhoneView {
  if (!phone) return 'desktop'
  if (picking) return 'pick'
  if (searching) return 'panel'
  if (minimized) return 'map'
  return home ? 'home' : 'panel'
}

// Remember each page independently. A collapsed sheet still owns its scroll
// position, even though its compact view shows only the next instruction.
export function usePanelScroll(
  sheet: RefObject<HTMLElement | null>,
  screen: PhoneView,
  level: number,
  page: string,
  searching: boolean,
) {
  const stack = useRef<{ page: string; top: number }[]>([])
  useLayoutEffect(() => {
    const history = stack.current
    if (screen === 'desktop') {
      history.length = 0
      return
    }
    history.length = level
    const saved = history[level - 1]
    const entry = saved?.page === page ? saved : { page, top: 0 }
    history[level - 1] = entry
    const card = sheet.current?.querySelector<HTMLElement>('.card')
    if (!card || screen !== 'panel' || searching) return
    card.scrollTop = entry.top
    card
      .querySelector<HTMLElement>(':scope > .page-head h2,.schedule-view:not([hidden]) .page-head h2')
      ?.focus({ preventScroll: true })
    const save = () => {
      entry.top = card.scrollTop
    }
    card.addEventListener('scroll', save)
    return () => card.removeEventListener('scroll', save)
  }, [sheet, screen, level, page, searching])
}

export function sheetGesture(dx: number, dy: number) {
  if (Math.abs(dx) > Math.abs(dy) || Math.abs(dy) < 32) return
  return dy > 0 ? 'lower' : 'raise'
}
