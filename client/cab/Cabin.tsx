import { useLayoutEffect, useRef, useState } from 'react'
import { Map as MapIcon } from 'lucide-react'
import type { Ride } from '../../shared/journey'
import { color } from '../../shared/metro'
import { meters } from '../../shared/time'
import type { Progress } from '../../shared/tracking'
import type { Rail, RideDisplay } from '../map/railNetwork'
import { advance, interpolate, type Travel } from './path'
import { renderLoop } from '../render'
import { cabWorld } from './world'
import './cab.css'

type Props = {
  rail: Rail
  ride: Ride
  offset: number
  source: Progress['source']
  reading: RideDisplay
  underground: boolean
  preview: boolean
  active: boolean
  interval: number
  stopping: boolean
  onExit: () => void
}

function Dashboard({ ride: { run }, source, reading: { station, distance, estimatedStop } }: Props) {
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
  return (
    <div className="console">
      <div className="dash-top" />
      <div className="instrument">
        <b
          className="dash-line"
          style={{ background: color(run.line), color: run.line === 'M3' ? '#111' : 'white' }}
        >
          {run.line}
        </b>
        <span className="dash-station" aria-live="polite">
          <small>{label} · 3D</small>
          <strong>{station.name}</strong>
        </span>
        <span className="dash-range">
          {distance == null ? '—' : distance === 0 ? 'En station' : meters(distance)}
        </span>
      </div>
      <div className="dash-lights">
        <i />
        <i />
        <i />
      </div>
      <div className="dash-vents" />
    </div>
  )
}

export default function Cabin(props: Props) {
  const { rail, ride, offset, active, interval, preview, onExit } = props
  const ref = useRef<HTMLCanvasElement>(null)
  const update = useRef<
    ((target: number, duration: number, active: boolean, stopping: boolean) => void) | undefined
  >(undefined)
  const [unavailable, fail] = useState(false)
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
      fail(true)
    }
    function paint(now: number, quality: number) {
      if (!visible || !travel || stopped) return
      try {
        const loading = world.draw(interpolate(travel, now), quality)
        return loading || now < travel.start + travel.duration
      } catch {
        halt()
      }
    }
    try {
      world = cabWorld(
        canvas,
        rail,
        ride.run.visits.map((v) => v.station.name),
        request,
        () => hideCity(true),
      )
    } catch {
      halt()
      return
    }
    const resize = () => {
      world.resize(canvas.clientWidth, canvas.clientHeight)
      request()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    canvas.addEventListener('webglcontextlost', halt)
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
      loop.cancel()
      observer.disconnect()
      document.removeEventListener('visibilitychange', request)
      canvas.removeEventListener('webglcontextlost', halt)
      world.dispose()
    }
  }, [rail, ride.run.key, preview])
  useLayoutEffect(() => {
    update.current?.(offset, interval, active, props.stopping)
  }, [rail, ride.run.key, preview, offset, interval, active, props.stopping])
  return (
    <section
      className="cab"
      data-tunnel={props.underground ? '' : undefined}
      aria-label="Vue depuis la cabine du tram"
    >
      <canvas ref={ref} aria-label="Reconstitution en 3D du trajet sur les voies de Charleroi" />
      {unavailable ? (
        <div className="cab-error" role="status">
          <strong>Vue 3D indisponible sur cet appareil</strong>
          <button className="primary" onClick={onExit}>
            <MapIcon size={18} />
            Revenir à la carte
          </button>
        </div>
      ) : (
        <>
          <div className="windshield" aria-hidden="true">
            <svg viewBox="0 0 1000 600" preserveAspectRatio="none">
              <defs>
                <linearGradient id="trim" x1="0" x2="1" y1=".35" y2=".38">
                  <stop stopColor="#0d131e" />
                  <stop offset=".38" stopColor="#354357" />
                  <stop offset=".85" stopColor="#161f2b" />
                  <stop offset="1" stopColor="#080e18" />
                </linearGradient>
                <path id="pillar" d="M0 0H120Q59 5 54 74L28 428Q25 496 96 540L75 600H0Z" />
              </defs>
              <g fill="url(#trim)" stroke="#0f1822" strokeWidth="7">
                <use href="#pillar" />
                <use href="#pillar" transform="translate(1000 0) scale(-1 1)" />
              </g>
              <path fill="#111927" d="M0 0H1000V76Q994 21 909 17Q500 0 91 17Q6 21 0 76Z" />
              <path fill="none" stroke="#202832" strokeWidth="5" d="M796 536L740 473L522 467" />
              <path
                fill="none"
                stroke="#101720"
                strokeWidth="6"
                strokeLinecap="round"
                d="M345 464Q492 461 746 475"
              />
              <path fill="none" stroke="#647589" strokeWidth="1.5" d="M346 462Q490 459 744 473" />
              <path fill="none" stroke="#161c27" strokeWidth="12" d="M796 536L756 490" />
            </svg>
          </div>
          <Dashboard {...props} />
          <div className="cab-credit">
            {sceneryFailed ? 'Décor partiel' : 'Reconstitution 3D'} ·{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
              © OpenStreetMap
            </a>
          </div>
        </>
      )}
    </section>
  )
}
