import { tr } from '../../shared/i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { LocateFixed } from 'lucide-react'
import type { Coord } from '../../shared/types'
import { cabLook } from '../cab/look'
import type { StandardView } from '../map/standard'
import { renderLoop } from '../render'
import { sampleMotion } from './course'
import { startGuide, type WalkMode } from './googleWalk'
import { DirectionIcon, type StreetProps } from './Street'

type Props = Omit<StreetProps, 'active' | 'failure' | 'partial'> & {
  view: StandardView
  mode: WalkMode
  origin?: Coord
  goal?: Coord
  fallback: (value: boolean) => void
}

export function GoogleStreet(props: Props) {
  const {
    view,
    course,
    mode,
    compass,
    motion,
    origin,
    goal,
    turn,
    reduced,
    step,
    ready,
    turned,
    fallback,
  } = props
  const host = useRef<HTMLDivElement>(null)
  const gesture = useRef<HTMLDivElement>(null)
  const sign = useRef<HTMLDivElement>(null)
  const puck = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(true)
  const latest = useRef(props)
  const controls = useRef<{ request: () => void; center: () => void }>(undefined)
  useLayoutEffect(() => {
    if (!!compass !== !!latest.current.compass || mode !== latest.current.mode)
      controls.current?.center()
    latest.current = props
    controls.current?.request()
  }, [mode, compass, motion, origin, goal, step, ready])
  useLayoutEffect(() => {
    if (mode !== 'overview') return compass?.wake(() => controls.current?.request())
  }, [compass, mode])
  useLayoutEffect(() => {
    let closed = false
    const fail = () => {
      if (!closed) fallback(true)
    }
    let guide: ReturnType<typeof startGuide>
    setLoading(true)
    try {
      guide = startGuide(
        view,
        host.current!,
        course,
        sign.current!,
        puck.current!,
        () => {
          if (!closed) setLoading(false)
        },
        fail,
      )
    } catch {
      fail()
      return
    }
    const loop = renderLoop((now) => {
      if (closed) return
      try {
        const { mode, compass, motion, origin, goal } = latest.current
        const gaze = look.sample(now)
        const turning = mode !== 'overview' && compass?.advance(now)
        guide.draw(mode, sampleMotion(motion, now), gaze, compass?.angle, origin, goal)
        return !!turning || gaze.returning || now < motion.start + motion.ms
      } catch {
        fail()
      }
    })
    const refresh = () => {
      if (document.hidden || closed) loop.cancel()
      else loop.request()
    }
    const look = cabLook(gesture.current!, refresh, turn, reduced)
    controls.current = { request: refresh, center: look.center }
    turn(false)
    const base = host.current!
    const dock = base.closest('.walking-view')?.querySelector('.walking-bottom')
    const resize = new ResizeObserver(() => {
      if (dock)
        base.parentElement?.style.setProperty(
          '--sheet',
          Math.max(
            0,
            base.parentElement.getBoundingClientRect().bottom - dock.getBoundingClientRect().top,
          ) + 'px',
        )
      guide.resize()
      refresh()
    })
    resize.observe(base)
    if (dock) resize.observe(dock)
    document.addEventListener('visibilitychange', refresh)
    refresh()
    return () => {
      closed = true
      controls.current = undefined
      resize.disconnect()
      loop.cancel()
      look.dispose()
      document.removeEventListener('visibilitychange', refresh)
      guide.dispose()
    }
  }, [view, course, reduced, turn, fallback])
  return (
    <div className="walking-street standard-street" aria-busy={loading || undefined}>
      <div ref={host} className="walking-base" aria-hidden />
      <div
        ref={gesture}
        className="walking-look"
        tabIndex={mode === 'street' ? 0 : -1}
        role="img"
        aria-label={
          mode === 'street'
            ? tr(
                'Marche en 3D avec Google Maps. Fais glisser ou utilise les flèches pour regarder autour de toi. Entrée pour recentrer.',
              )
            : tr('Plan du parcours à pied avec Google Maps')
        }
      />
      <div
        ref={sign}
        className="walking-sign"
        hidden
        aria-hidden
        data-end={mode === 'overview' || step?.type === 'arrive' || undefined}
        data-silent={!ready || undefined}
      >
        <span>{tr('Entrée')}</span>
        <DirectionIcon step={mode === 'overview' ? undefined : step} size={29} />
      </div>
      <div ref={puck} hidden className="walking-puck" aria-hidden />
      {turned && mode === 'street' && (
        <button className="walking-center" onClick={() => controls.current?.center()}>
          <LocateFixed size={17} /> {tr('Recentrer')}
        </button>
      )}
      {loading && (
        <span className="walking-loading" role="status">
          {tr('Chargement de la carte…')}
        </span>
      )}
    </div>
  )
}
