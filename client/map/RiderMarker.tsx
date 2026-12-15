import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { Map as GlMap } from 'maplibre-gl'
import type { Fix } from '../../shared/tracking'
import { clamp, move } from '../../shared/geo'
import { tr } from '../../shared/i18n'
import { guiding } from './standard'

// Keep the rider independent of stop collisions, polling and 3D availability.
// Updating one location must not rebuild the fleet or recreate the map.
export function RiderMarker({ map, fix, reduced }: { map: GlMap; fix: Fix; reduced: boolean }) {
  const element = useRef<HTMLSpanElement>(null)
  const previous = useRef<Fix>(undefined)
  useLayoutEffect(() => {
    const el = element.current!
    const container = map.getContainer()
    function draw(smooth: boolean) {
      const p = map.project(fix.coord)
      const hidden =
        guiding(map) ||
        !Number.isFinite(p.x + p.y) ||
        p.x < -90 ||
        p.x > container.clientWidth + 90 ||
        p.y < -90 ||
        p.y > container.clientHeight + 90
      el.hidden = hidden
      if (hidden) return
      const edge = map.project(move(fix.coord, map.getBearing() + 90, fix.accuracy))
      const radius = clamp(Math.hypot(edge.x - p.x, edge.y - p.y), 15, 88)
      el.style.setProperty('--accuracy', radius.toFixed(1) + 'px')
      el.style.transitionDuration = smooth ? '380ms' : '0ms'
      el.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0)'
    }
    const reposition = () => draw(false)
    draw(!reduced && !map.isMoving() && !!previous.current && fix.time - previous.current.time <= 5)
    previous.current = fix
    map.on('move', reposition)
    map.on('resize', reposition)
    return () => {
      map.off('move', reposition)
      map.off('resize', reposition)
    }
  }, [map, fix, reduced])
  return createPortal(
    <span
      ref={element}
      role="img"
      className="rider-position"
      data-approximate={fix.accuracy > 50 || undefined}
      aria-label={tr(fix.accuracy > 50 ? 'Position approximative' : 'Ma position')}
    />,
    map.getCanvasContainer(),
  )
}
