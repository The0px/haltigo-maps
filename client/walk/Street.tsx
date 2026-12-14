import { tr } from '../../shared/i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  CornerLeftDown,
  CornerRightDown,
  Flag,
  LocateFixed,
  RotateCw,
  Undo2,
} from 'lucide-react'
import type { Step } from '../../shared/types'
import { viewport, type ViewFailure } from '../city/viewport'
import type { WalkBearing } from './compass'
import { sampleMotion, stepHeading, type Motion, type StreetCourse } from './course'
import type { walkWorld } from './world'

const icons = {
  left: CornerUpLeft,
  right: CornerUpRight,
  'slight left': ArrowUpLeft,
  'slight right': ArrowUpRight,
  'sharp left': CornerLeftDown,
  'sharp right': CornerRightDown,
  straight: ArrowUp,
  uturn: Undo2,
  roundabout: RotateCw,
  end: Flag,
}
export function DirectionIcon({ step, size }: { step?: Step; size: number }) {
  const key = stepHeading(step)
  const Icon = Object.hasOwn(icons, key) ? icons[key as keyof typeof icons] : ArrowUp
  return <Icon size={size} strokeWidth={2.8} aria-hidden />
}

export type StreetProps = {
  course: StreetCourse
  motion: Motion
  compass?: WalkBearing
  turned: boolean
  turn: (turned: boolean) => void
  step?: Step
  active: boolean
  ready: boolean
  reduced: boolean
  failure: (error?: ViewFailure) => void
  partial: (value: boolean) => void
}

export function Street({
  course,
  motion,
  compass,
  turned,
  turn,
  step,
  active,
  ready,
  reduced,
  failure,
  partial,
}: StreetProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const sign = useRef<HTMLDivElement>(null)
  const state = useRef({ active, motion, compass })
  const [loading, setLoading] = useState(true)
  const view = useRef<ReturnType<typeof viewport<ReturnType<typeof walkWorld>>>>(undefined)
  useLayoutEffect(() => {
    if (active) return compass?.wake(() => view.current?.request())
  }, [active, compass])
  useLayoutEffect(() => {
    if (!!compass !== !!state.current.compass) view.current?.look.center()
    state.current = { active, motion, compass }
    view.current?.show(active)
  }, [active, motion, compass])
  useLayoutEffect(() => {
    const element = canvas.current!,
      marker = sign.current!
    let closed = false
    let painted = false
    setLoading(true)
    partial(false)
    void import('./world')
      .then(({ walkWorld }) => {
        if (closed) return
        view.current = viewport(
          element,
          reduced,
          turn,
          failure,
          (request) => walkWorld(element, course, marker, request, () => partial(true)),
          (world, now, quality, look) => {
            const { motion: movement, compass } = state.current
            const rotating = compass?.advance(now)
            const loading = world.draw(
              sampleMotion(movement, now),
              quality,
              look.yaw,
              look.tilt,
              compass?.angle,
            )
            if (!closed && !painted && world.ready) {
              painted = true
              setLoading(false)
            }
            return loading || now < movement.start + movement.ms || !!rotating
          },
        )
        view.current?.show(state.current.active)
      })
      .catch(() => {
        if (!closed) failure('failed')
      })
    return () => {
      closed = true
      view.current?.dispose()
      view.current = undefined
    }
  }, [course, reduced, failure, partial, turn])
  return (
    <div
      className="walking-street"
      aria-busy={loading || undefined}
      aria-hidden={!active || undefined}
      inert={!active}
    >
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label={tr(
          'Vue à hauteur des yeux. Fais glisser ou utilise les flèches pour regarder autour de toi. Entrée pour recentrer.',
        )}
      />
      {loading && (
        <span className="walking-loading" role="status">
          {tr('Ouverture du parcours…')}
        </span>
      )}
      <div
        className="walking-sign"
        hidden
        ref={sign}
        aria-hidden="true"
        data-end={step?.type === 'arrive' || undefined}
        data-silent={!ready || undefined}
      >
        <span>{tr('Entrée')}</span>
        <DirectionIcon step={step} size={29} />
      </div>
      {turned && (
        <button className="walking-center" onClick={() => view.current?.look.center()}>
          <LocateFixed size={18} />
          {tr('Recentrer')}
        </button>
      )}
    </div>
  )
}
