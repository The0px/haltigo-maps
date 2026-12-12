import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'

const media = () => window.matchMedia('(prefers-reduced-motion: reduce)')
const systemPreference = () => media().matches
export const motionReduced = () => document.documentElement.hasAttribute('data-reduced-motion')
function subscribe(change: () => void) {
  const query = media()
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}

export function useReducedMotion(enabled: boolean) {
  const system = useSyncExternalStore(subscribe, systemPreference)
  const reduced = enabled || system
  useLayoutEffect(() => {
    const root = document.documentElement
    root.toggleAttribute('data-reduced-motion', reduced)
    return () => root.removeAttribute('data-reduced-motion')
  }, [reduced])
  return reduced
}

// Animate navigation in both directions without remounting inputs or the timetable.
export function useSlide<T extends HTMLElement>(position: number | string) {
  const ref = useRef<T>(null)
  const previous = useRef(position)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = position
    const node = ref.current
    if (!node?.animate || from === position || motionReduced()) return
    const x = position > from ? 16 : -16
    const slide = node.animate(
      [
        { opacity: 0.6, translate: x + 'px 0' },
        { opacity: 1, translate: '0px 0' },
      ],
      { duration: 230, easing: 'cubic-bezier(.2,.8,.25,1)' },
    )
    return () => slide.cancel()
  }, [position])
  return ref
}
