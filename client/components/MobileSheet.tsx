import { tr } from '../../shared/i18n'
import { useRef, type PointerEvent } from 'react'
import { CalendarClock, ChevronUp, CornerUpRight, Route } from 'lucide-react'
import type { Line, Station } from '../../shared/types'
import { sheetGesture } from '../mobile'
import { Badge, Lines } from './Common'

type SheetActions = { raise?: () => void; lower?: () => void }
export function Grip({ raise, lower }: SheetActions) {
  const start = useRef<{ id: number; x: number; y: number } | undefined>(undefined)
  function finish(e: PointerEvent<HTMLDivElement>, cancelled = false) {
    const initial = start.current
    if (!initial || e.pointerId !== initial.id) return
    const direction = sheetGesture(e.clientX - initial.x, e.clientY - initial.y)
    start.current = undefined
    const panel = e.currentTarget.parentElement!
    panel.style.removeProperty('--pull')
    panel.removeAttribute('data-pulling')
    if (!cancelled && direction) {
      if (direction === 'lower') lower?.()
      else raise?.()
    }
  }
  return (
    <div
      className="mobile-handle"
      aria-hidden="true"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        start.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const initial = start.current
        if (!initial || e.pointerId !== initial.id) return
        const dy = e.clientY - initial.y
        const panel = e.currentTarget.parentElement!
        panel.setAttribute('data-pulling', '')
        panel.style.setProperty(
          '--pull',
          Math.max(raise ? -40 : 0, Math.min(lower ? 95 : 0, dy * 0.55)) + 'px',
        )
      }}
      onPointerUp={finish}
      onPointerCancel={(e) => finish(e, true)}
      onLostPointerCapture={(e) => finish(e, true)}
    >
      <span />
    </div>
  )
}

export function MapDock({
  line,
  lines,
  onLine,
  plan,
  schedule,
  station,
}: {
  line?: Line
  lines: Line[]
  onLine: (value?: Line) => void
  plan: () => void
  schedule: () => void
  station: Station
}) {
  return (
    <nav className="map-dock" aria-label={tr('Accès rapides')}>
      <div className="dock-actions">
        <button type="button" className="primary" onClick={plan}>
          <CornerUpRight size={21} strokeWidth={2.5} />
          {tr('Itinéraire')}
        </button>
        <button
          type="button"
          className="soft-btn"
          onClick={schedule}
          aria-description={tr('Départs de') + ' ' + station.name}
        >
          <CalendarClock size={20} />
          {tr('Horaires')}
        </button>
      </div>
      <Lines lines={lines} value={line} onChange={onLine} />
    </nav>
  )
}

export function MapReturn({
  title,
  subtitle,
  line,
  open,
}: {
  title: string
  subtitle?: string
  line?: Line
  open: () => void
}) {
  return (
    <button className="map-return" onClick={open} type="button">
      {line ? (
        <Badge line={line} />
      ) : subtitle ? (
        <span className="return-icon">
          <Route size={22} />
        </span>
      ) : (
        <img src="/haltigo.svg" alt="" width="40" />
      )}
      <span>
        {subtitle && <small>{subtitle}</small>}
        <strong>{title}</strong>
      </span>
      <ChevronUp size={21} />
    </button>
  )
}
