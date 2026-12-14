import { tr } from '../../shared/i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { Armchair, ScanEye } from 'lucide-react'
import type { Timetable } from '../../shared/metro'
import type { Ride } from '../../shared/journey'
import { meters } from '../../shared/time'
import type { Progress } from '../../shared/tracking'
import type { Rail, RideDisplay } from '../map/railNetwork'
import { advance, interpolate, type Travel } from './path'
import { viewport } from '../city/viewport'
import { cabWorld } from './world'
import type { cabLook } from './look'
import { Badge } from '../components/Common'
import { CityCredits } from '../city/Credits'
import './sky.css'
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
}

function readout({ ride: { run }, source, reading: { station, distance, estimatedStop } }: Props) {
  const label =
    source === 'hybrid'
      ? tr('Capteurs · estimé')
      : estimatedStop
        ? tr('Estimation')
        : source === 'preview'
          ? tr('Aperçu')
          : source === 'tec'
            ? tr('Tram TEC')
            : source === 'gps'
              ? 'GPS'
              : source === 'timetable'
                ? tr('Estimation')
                : source === 'waiting'
                  ? tr('En attente')
                  : tr('Signal incertain')
  return {
    line: run.line,
    station: station.name,
    label,
    range: distance == null ? '—' : distance === 0 ? tr('En station') : meters(distance),
  }
}

export default function Cabin(props: Props) {
  const { rail, ride, offset, active, interval, preview } = props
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
    let visible = false
    let travel: Travel | undefined
    const view = viewport(
      canvas,
      props.reduced,
      turn,
      fail,
      (request) =>
        cabWorld(
          canvas,
          rail,
          () => platformTime.current,
          preview,
          request,
          () => hideCity(true),
        ),
      (world, now, quality, gaze) => {
        if (!travel) return false
        const loading = world.draw(
          interpolate(travel, now),
          quality,
          display.current,
          gaze.yaw,
          gaze.tilt,
        )
        return loading || now < travel.start + travel.duration
      },
    )
    if (!view) return
    redraw.current = view.request
    look.current = view.look
    update.current = (target, duration, show, stopping) => {
      travel = advance(travel, target, performance.now(), visible ? duration : 0, preview || stopping)
      visible = show
      view.show(show)
    }
    return () => {
      update.current = undefined
      redraw.current = undefined
      look.current = undefined
      view.dispose()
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
      aria-label={tr('Vue depuis la cabine du tram')}
    >
      <canvas
        ref={ref}
        tabIndex={0}
        aria-label={tr(
          'Vue 3D. Fais glisser ou utilise les flèches pour regarder autour de toi. Entrée pour regarder devant, Fin pour voir les sièges.',
        )}
        title={tr('Fais glisser pour regarder autour de toi')}
      />
      {unavailable ? (
        <div className="cab-error" role="status">
          <strong>
            {unavailable === 'restoring'
              ? tr('Rétablissement de la cabine…')
              : tr('Vue 3D indisponible sur cet appareil')}
          </strong>
          <span>{tr('Utilise « Carte » pour revenir au plan.')}</span>
        </div>
      ) : (
        <>
          <div className="windshield" aria-hidden="true" />
          <div className={turned ? 'cab-info' : 'cab-info reading-only'}>
            <Badge line={info.line} />
            <div>
              <strong aria-live="polite">{info.station}</strong>
              <small>
                {info.range} · {info.label}
              </small>
            </div>
          </div>
          <button
            type="button"
            className={'look-button' + (turned ? ' forward' : '')}
            aria-label={turned ? tr('Regarder devant') : tr('Voir l’intérieur du tram')}
            title={turned ? tr('Regarder devant') : tr('Voir l’intérieur du tram')}
            onClick={() => (turned ? look.current?.center() : look.current?.rear())}
          >
            {turned ? <ScanEye size={18} /> : <Armchair size={18} />}{' '}
            <span>{turned ? tr('Regarder devant') : tr('Intérieur')}</span>
          </button>
          <div className="cab-credit">
            {sceneryFailed ? tr('Décor partiel') : tr('Reconstitution 3D')} · <CityCredits cab />
          </div>
        </>
      )}
    </section>
  )
}
