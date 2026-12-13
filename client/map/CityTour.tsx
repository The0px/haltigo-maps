import { useLayoutEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, Landmark, X } from 'lucide-react'
import type { Map as GlMap } from 'maplibre-gl'
import { landmarks } from '../city/landmarks'
import { coordinates } from '../city/space'
import { safeArea, type Layout } from './viewport'

export type VisitView = {
  index: number
  previous: { pitch: number; bearing: number; zoom: number; center: [number, number] }
  manual: boolean
}
export function visitCamera(map: GlMap, layout: Layout, index: number) {
  const host = map.getContainer()
  const pad = safeArea(host, layout)
  const w = Math.max(150, host.clientWidth - pad.left - pad.right)
  const h = Math.max(150, host.clientHeight - pad.top - pad.bottom)
  const target = landmarks[index]
  const factor = Math.min(1.25, Math.min(w, h) / 685)
  const { tall } = target
  return {
    center: coordinates(target.at),
    bearing: target.bearing,
    zoom: target.zoom + Math.log2(factor),
    offset: [-12, Math.min(h, w, 685) * (tall ? 0.21 : 0.069)] as [number, number],
    pitch: target.pitch ?? (tall ? 58 : 52),
    padding: pad,
  }
}
type Props = {
  visit: VisitView
  step: (visit: VisitView) => void
  close: () => void
  suspended: boolean
}
export function CityTour({ visit, step, close, suspended }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const { index } = visit
  const length = landmarks.length
  const move = (n: number) => step({ ...visit, index: (index + n + length) % length })
  useLayoutEffect(() => {
    box.current?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    if (suspended) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [close, suspended])
  return (
    <div
      className="city-tour"
      role="region"
      aria-label="Repères 3D de Charleroi"
      ref={box}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        move(e.key === 'ArrowRight' ? 1 : -1)
      }}
    >
      <button type="button" aria-label="Repère précédent" onClick={() => move(-1)}>
        <ChevronLeft size={20} />
      </button>
      <div aria-live="polite" aria-atomic="true">
        <small>
          <Landmark size={13} />
          Repères 3D · {index + 1}/{length}
        </small>
        <strong>{landmarks[index].name}</strong>
      </div>
      <button type="button" aria-label="Repère suivant" onClick={() => move(1)}>
        <ChevronRight size={20} />
      </button>
      <button type="button" aria-label="Quitter les repères 3D" onClick={close}>
        <X size={18} />
      </button>
    </div>
  )
}
