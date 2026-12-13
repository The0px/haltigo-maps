import { useLayoutEffect, useRef, useState } from 'react'
import { Armchair, Map as MapIcon, ScanEye } from 'lucide-react'
import type { Timetable } from '../../shared/metro'
import type { Ride } from '../../shared/journey'
import { meters } from '../../shared/time'
import type { Progress } from '../../shared/tracking'
import type { Rail, RideDisplay } from '../map/railNetwork'
import { advance, interpolate, type Travel } from './path'
import { renderLoop, watchContext } from '../render'
import { cabWorld } from './world'
import { cabLook } from './look'
import { CityCredits } from '../city/Credits'
import './cab.css'

type Props = {
  tt: Timetable
  at: number
  rail: Rail
  ride: Ride
  offset: number
  source: Progress['source']
  reading: RideDisplay
  underground: boolean
  preview: boolean
  active: boolean
  reduced: boolean
  interval: number
  stopping: boolean
  onExit: () => void
}

function readout({ ride: { run }, source, reading: { station, distance, estimatedStop } }: Props) {
  const label =
    source === 'hybrid'
      ? 'Capteurs · estimé'
      : estimatedStop
        ? 'Estimation'
        : source === 'preview'
          ? 'Aperçu'
          : source === 'tec'
            ? 'Tram TEC'
            : source === 'gps'
              ? 'GPS'
              : source === 'timetable'
                ? 'Estimation'
                : source === 'waiting'
                  ? 'En attente'
                  : 'Signal incertain'
  return {
    line: run.line,
    station: station.name,
    label,
    range: distance == null ? '—' : distance === 0 ? 'En station' : meters(distance),
  }
}

export default function Cabin(props: Props) {
  const { rail, ride, offset, active, interval, preview, onExit } = props
  const info = readout(props)
  const display = useRef(info)
  const platformTime = useRef({ tt: props.tt, run: ride.run, at: props.at })
  useLayoutEffect(() => {
    platformTime.current = { tt: props.tt, run: ride.run, at: props.at }
  }, [props.tt, ride.run, props.at])
  const redraw = useRef<(() => void) | undefined>(undefined)
  const ref = useRef<HTMLCanvasElement>(null)
  const look = useRef<ReturnType<typeof cabLook> | undefined>(undefined)
  const [turned, turn] = useState(false)
  const update = useRef<
    ((target: number, duration: number, active: boolean, stopping: boolean) => void) | undefined
  >(undefined)
  const [unavailable, fail] = useState<'restoring' | 'failed'>()
  const [sceneryFailed, hideCity] = useState(false)
  useLayoutEffect(() => {
    const canvas = ref.current!
    let world: ReturnType<typeof cabWorld>
    let visible = false,
      stopped = false
    let travel: Travel | undefined
    const loop = renderLoop(paint)
    const request = () => {
      if (!stopped && visible && !document.hidden) loop.request()
      else loop.cancel()
    }
    function halt() {
      stopped = true
      loop.cancel()
      fail('failed')
    }
    function paint(now: number, quality: number) {
      if (!visible || !travel || stopped) return
      try {
        const view = look.current!.sample(now)
        const loading = world.draw(
          interpolate(travel, now),
          quality,
          display.current,
          view.yaw,
          view.tilt,
        )
        return loading || view.returning || now < travel.start + travel.duration
      } catch {
        halt()
      }
    }
    try {
      world = cabWorld(
        canvas,
        rail,
        () => platformTime.current,
        preview,
        request,
        () => hideCity(true),
      )
    } catch {
      halt()
      return
    }
    turn(false)
    redraw.current = request
    look.current = cabLook(canvas, request, turn, props.reduced)
    const resize = () => {
      world.resize(canvas.clientWidth, canvas.clientHeight)
      request()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    fail(undefined)
    const stopWatching = watchContext(canvas, (lost) => {
      stopped = lost
      fail(lost ? 'restoring' : undefined)
      if (lost) return loop.cancel()
      try {
        world.restore()
        resize()
      } catch {
        halt()
      }
    })
    document.addEventListener('visibilitychange', request)
    resize()
    update.current = (target, duration, show, stopping) => {
      travel = advance(travel, target, performance.now(), visible ? duration : 0, preview || stopping)
      visible = show
      request()
    }
    return () => {
      stopped = true
      update.current = undefined
      redraw.current = undefined
      look.current?.dispose()
      look.current = undefined
      loop.cancel()
      observer.disconnect()
      document.removeEventListener('visibilitychange', request)
      stopWatching()
      world.dispose()
    }
  }, [rail, ride.run.key, preview, props.reduced])
  useLayoutEffect(() => {
    display.current = info
    redraw.current?.()
  }, [info.line, info.station, info.label, info.range, props.tt, Math.floor(props.at / 5)])
  useLayoutEffect(() => {
    update.current?.(offset, interval, active, props.stopping)
  }, [rail, ride.run.key, preview, offset, interval, active, props.stopping, props.reduced])
  return (
    <section
      className="cab"
      data-tunnel={props.underground ? '' : undefined}
      aria-label="Vue depuis la cabine du tram"
    >
      <canvas
        ref={ref}
        tabIndex={0}
        aria-label="Vue 3D. Fais glisser ou utilise les flèches pour regarder autour de toi. Entrée pour regarder devant, Fin pour voir les sièges."
        title="Fais glisser pour regarder autour de toi"
      />
      {unavailable ? (
        <div className="cab-error" role="status">
          <strong>
            {unavailable === 'restoring'
              ? 'Rétablissement de la cabine…'
              : 'Vue 3D indisponible sur cet appareil'}
          </strong>
          <button className="primary" onClick={onExit}>
            <MapIcon size={18} />
            Revenir à la carte
          </button>
        </div>
      ) : (
        <>
          <div className="windshield" aria-hidden="true" />
          <div className={turned ? 'cab-info' : 'cab-info reading-only'}>
            <span aria-live="polite">
              {info.line} · {info.station}
            </span>{' '}
            <small>
              {info.label} · {info.range}
            </small>
          </div>
          <button
            type="button"
            className={'look-button' + (turned ? ' forward' : '')}
            aria-label={turned ? 'Regarder devant' : 'Voir l’intérieur du tram'}
            title={turned ? 'Regarder devant' : 'Voir l’intérieur du tram'}
            onClick={() => (turned ? look.current?.center() : look.current?.rear())}
          >
            {turned ? <ScanEye size={18} /> : <Armchair size={18} />}{' '}
            <span>{turned ? 'Regarder devant' : 'Intérieur'}</span>
          </button>
          <div className="cab-credit">
            {sceneryFailed ? 'Décor partiel' : 'Reconstitution 3D'} · <CityCredits cab />
          </div>
        </>
      )}
    </section>
  )
}
