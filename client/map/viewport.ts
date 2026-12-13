import { clamp } from '../../shared/geo'
import type { PhoneView } from '../mobile'

export type Layout = { screen: PhoneView; onboard: boolean }
type MapSize = Pick<HTMLElement, 'clientWidth' | 'clientHeight'>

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
export function startZoom(container: MapSize, layout: Layout) {
  const pad = safeArea(container, layout)
  const available = Math.min(
    container.clientHeight - pad.bottom - pad.top,
    (container.clientWidth - pad.left - pad.right) * (layout.screen === 'desktop' ? 0.94 : 1.02),
  )
  return clamp(14.69 + Math.log2(Math.max(220, available) / 790), 12.65, 15.28)
}
