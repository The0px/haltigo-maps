import { clamp } from '../../shared/geo'
import type { PhoneView } from '../mobile'

export type Layout = { screen: PhoneView; onboard: boolean }
type MapSize = Pick<HTMLElement, 'clientWidth' | 'clientHeight'>

// A tab switch, rotation or keyboard resize can temporarily leave a 1px
// canvas. Keep the last complete frame until the controls and a route both fit.
export function canFrame({ clientWidth, clientHeight }: MapSize, screen?: PhoneView) {
  if (screen === 'panel') return false
  if (screen === 'desktop') return clientWidth >= 640 && clientHeight >= 216
  return clientWidth >= 140 && clientHeight >= 96
}

// The phone map occupies its own grid row. Only floating controls and the
// rounded edge of the sheet overlap it, even with text zoom or a safe area.
export function safeArea(container: MapSize, { screen, onboard }: Layout) {
  const { clientHeight, clientWidth } = container
  if (screen === 'desktop')
    return { left: clientWidth <= 1000 ? 362 : 422, right: 34, top: 14, bottom: 14 }
  const edge = Math.max(0, Math.floor((clientHeight - 140) / 2))
  const top = onboard ? 12 : screen === 'pick' ? 84 : 62
  const bottom = screen === 'home' ? 90 : screen === 'pick' ? 24 : 48
  return { left: 0, right: 0, top: Math.min(edge, top), bottom: Math.min(edge, bottom) }
}
// Follow within the central part of the unobstructed map. Recentring on
// every metre would keep MapLibre animating even while the rider reads.
export function needsRecentering(
  point: { x: number; y: number },
  center: { x: number; y: number },
  width: number,
  height: number,
  padding: ReturnType<typeof safeArea>,
) {
  return (
    Math.abs(point.x - center.x) > (width - padding.left - padding.right) * 0.12 ||
    Math.abs(point.y - center.y) > (height - padding.top - padding.bottom) * 0.12
  )
}

export function startZoom(container: MapSize, layout: Layout) {
  const pad = safeArea(container, layout)
  const available = Math.min(
    container.clientHeight - pad.bottom - pad.top,
    (container.clientWidth - pad.left - pad.right) * (layout.screen === 'desktop' ? 0.94 : 1.02),
  )
  return clamp(14.69 + Math.log2(Math.max(220, available) / 790), 12.65, 15.28)
}
