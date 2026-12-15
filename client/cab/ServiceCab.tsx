import './sky.css'
import type { Map as GlMap } from 'maplibre-gl'
import { lazy, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Armchair, Pause, Play, RotateCcw, ScanEye, SkipBack, SkipForward } from 'lucide-react'
import { clamp } from '../../shared/geo'
import { tr } from '../../shared/i18n'
import { clock, meters, nowSeconds } from '../../shared/time'
import { passageAt } from '../../shared/passage'
import { served, type TripResult } from '../../shared/transit'
import { useClock } from '../data'
import { standardOf } from '../map/standard'
import type { SegmentChoice } from '../transit/segment'
import { LineBadge, lineColor } from '../transit/common'
import { CityCredits, FreeMapCredits, MapCredits, OsmCredits } from '../city/Credits'
import { viewport, type ViewFailure } from '../city/viewport'
import { advance, interpolate, type Travel } from './path'
import type { MetroService } from '../transit/metroService'
import type { cabWorld } from './world'
import { underground } from '../map/railNetwork'
import { serviceWorld } from './serviceWorld'
import {
  serviceCourse,
  adjacentStop,
  cabFix,
  cabPosition,
  replay,
  type ServiceCourse,
} from './serviceCourse'

type Props = {
  trip: TripResult
  local?: MetroService
  selection?: SegmentChoice
  at?: number
  cursor: { current: number | undefined }
  map?: GlMap
  reduced: boolean
  tunnels: boolean
}
const rates = [1, 5, 20, 60]
type Playback = { live: boolean; play: boolean; speed: number; start: number }
function initial(course: ServiceCourse, trip: TripResult, at?: number): Playback {
  const now = nowSeconds()
  const late = now >= course.end && course.last === trip.calls.length - 1 && !!cabFix(course, trip, now)
  const live = at == null && now >= course.start && (now < course.end || late)
  const start = live ? now : clamp(at ?? course.start, course.start, course.end)
  return { start, live, play: live || start < course.end, speed: live ? 1 : 5 }
}

type PlaybackProps = Props & { course: ServiceCourse; localWorld?: typeof cabWorld }
const SurveyPlayback = lazy(async () => {
  try {
    const { cabWorld } = await import('./world')
    return { default: (props: PlaybackProps) => <PlaybackView {...props} localWorld={cabWorld} /> }
  } catch {
    return { default: PlaybackView }
  }
})

export default function ServiceCab(props: Props) {
  const course = useMemo(() => serviceCourse(props.trip, props.selection), [props.trip, props.selection])
  if (!course || course.end <= course.start)
    return (
      <p className="service-message" role="status">
        {tr('Trajet indisponible')}
      </p>
    )
  const Player = props.local ? SurveyPlayback : PlaybackView
  return <Player {...props} course={course} />
}

function PlaybackView({
  trip,
  course,
  map,
  reduced,
  tunnels,
  at,
  cursor,
  local,
  localWorld,
}: PlaybackProps) {
  const [mode, change] = useState(() => initial(course, trip, at))
  const [sample, show] = useState({ time: mode.start, dark: false })
  const [turned, turn] = useState(false)
  const [simple, simplified] = useState(!localWorld && (!map || trip.schematic))
  const [failure, fail] = useState<ViewFailure>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const viewer = useRef<ReturnType<typeof viewport>>(undefined)
  const now = useClock(mode.live ? 1000 : 0)
  const fix = useMemo(
    () => (mode.live ? cabFix(course, trip, nowSeconds()) : undefined),
    [course, trip, mode.live],
  )
  const position = useRef(mode.start)
  const timed = useMemo(() => replay(course, trip, mode.start, mode.speed, performance.now()), [mode])
  const latest = useRef({ trip, course, mode, fix, timed, local })
  useLayoutEffect(() => {
    latest.current = { trip, course, mode, fix, timed, local }
    viewer.current?.request()
  }, [trip, course, mode, fix, timed, now])

  useLayoutEffect(() => {
    let last = -Infinity
    let previous: Playback | undefined
    let movement: Travel | undefined
    let wasDark = false
    const livery = lineColor(trip.line)
    const view = viewport(
      canvas.current!,
      reduced,
      turn,
      fail,
      (refresh): ReturnType<typeof serviceWorld> => {
        if (!local || !localWorld)
          return serviceWorld(
            canvas.current!,
            host.current!,
            map,
            trip,
            course,
            tunnels,
            refresh,
            simplified,
          )
        const world = localWorld(
          canvas.current!,
          local.rail,
          () => {
            const { run, tt } = latest.current.local ?? local
            return { run, tt, at: position.current }
          },
          !mode.live,
          refresh,
          () => simplified(true),
        )
        return {
          ...world,
          draw(s, info, quality, gaze) {
            if (world.draw(s, quality, info, gaze.yaw, gaze.tilt)) refresh()
            return underground(local.rail, s)
          },
        }
      },
      (world, stamp, quality, gaze) => {
        const { trip, course, mode, fix, timed } = latest.current
        const time = mode.live ? Date.now() / 1000 : mode.play ? timed(stamp) : mode.start
        position.current = time
        cursor.current = mode.live ? undefined : Math.floor(Math.min(time, course.end))
        const progress = cabPosition(course, trip, time, fix)
        if (!progress) return false
        const changed = previous !== mode
        previous = mode
        const { atStop, index, source, remaining, offset } = progress
        const end = time >= course.end && (!source || course.last !== trip.calls.length - 1)
        // Smooth a fresh network report only towards the reported point.
        // Never keep extrapolating a GPS fix past the stop.
        if (!source || changed || atStop || reduced || progress.moving || progress.projected)
          movement = undefined
        else if (movement?.to !== offset) movement = advance(movement, offset, stamp, 1400, false)
        const s = movement ? interpolate(movement, stamp) : offset
        const dark = world.draw(
          s,
          {
            line: trip.line.name,
            livery,
            label: atStop ? tr('Arrêt actuel') : tr('Prochain arrêt'),
            station: trip.calls[index].stop.name,
            range: atStop ? tr('En station') : meters(remaining),
          },
          quality,
          gaze,
        )
        if (changed || end || dark !== wasDark || stamp - last > 190) {
          last = stamp
          show({ time: end ? course.end : time, dark })
          wasDark = dark
        }
        if (!mode.play || end) return false
        if (!mode.live) return true
        if (movement) return stamp < movement.start + movement.duration
        return !atStop && (!source || progress.moving) && !reduced
      },
    )
    viewer.current = view
    view?.show(true)
    return () => {
      viewer.current = undefined
      view?.dispose()
    }
  }, [map, trip.path, reduced, tunnels, localWorld, local?.rail])

  const { start, end } = course
  const time = mode.live ? sample.time : clamp(sample.time, start, end)
  const progress = cabPosition(course, trip, time, fix)
  if (!progress) return null
  const { index, atStop, remaining, source } = progress
  const stop = trip.calls[index].stop
  const finished = time >= end && (!source || course.last !== trip.calls.length - 1)
  const playing = mode.play && !finished
  const sourceLabel = finished
    ? tr('Fin du trajet')
    : !mode.live
      ? tr('Aperçu')
      : progress.projected
        ? tr('Position estimée')
        : source === 'gps'
          ? tr('Position transmise')
          : source === 'network'
            ? tr('Position du réseau')
            : tr('Position estimée')
  const anchor = atStop ? passageAt(trip.calls, index, served) : time
  const before = adjacentStop(trip, anchor, -1)
  const next = adjacentStop(trip, anchor, 1)
  const canJoin = at == null && !mode.live && nowSeconds() >= start && nowSeconds() < end
  function seek(value: number, play = false, speed = mode.speed) {
    const time = clamp(value, start, end)
    position.current = time
    cursor.current = Math.floor(time)
    change({ live: false, start: time, play, speed })
    show({ ...sample, time })
  }
  const action = finished
    ? tr('Rejouer le trajet')
    : playing
      ? tr('Mettre en pause')
      : tr('Lire l’aperçu')
  const PlayIcon = finished ? RotateCcw : playing ? Pause : Play
  return (
    <>
      <div className="service-stage" data-survey={localWorld ? '' : undefined}>
        <div className="map-host service-base" aria-hidden="true" ref={host} />
        <canvas ref={canvas} tabIndex={0} aria-label={tr('Glisse pour regarder autour de toi')} />
        {failure ? (
          <p role="status" className="service-message">
            {failure === 'restoring'
              ? tr('Reprise de la vue 3D…')
              : tr('Cabine indisponible. Vérifie ta connexion puis rouvre Haltigo Maps.')}
          </p>
        ) : (
          <>
            <button
              type="button"
              className="service-look"
              aria-label={turned ? tr('Regarder devant') : tr('Voir l’intérieur')}
              onClick={() => (turned ? viewer.current?.look.center() : viewer.current?.look.rear())}
            >
              {turned ? <ScanEye size={19} /> : <Armchair size={19} />}
              <span>{turned ? tr('Regarder devant') : tr('Intérieur')}</span>
            </button>
            <div className="service-credits">
              <span>
                {simple ? tr('Décor simplifié') : tr('Reconstitution 3D')}
                {(trip.schematic || trip.line.mode === 'train') && ' · ' + tr('Tracé indicatif')}
              </span>
              {localWorld ? (
                <CityCredits cab />
              ) : simple || !map ? (
                <OsmCredits />
              ) : standardOf(map) ? (
                <MapCredits />
              ) : (
                <FreeMapCredits>
                  <OsmCredits />
                </FreeMapCredits>
              )}
            </div>
          </>
        )}
      </div>
      <div className="service-console">
        <div className="service-controls">
          <div className="service-current">
            <LineBadge line={trip.line} />
            <div className="service-stop">
              <small>
                {canJoin && tr('Aperçu') + ' · ' + clock(time) + ' · '}
                {atStop ? tr('Arrêt actuel') : tr('Prochain arrêt')}
                {!atStop && ' · ' + meters(remaining)}
                {sample.dark && ' · ' + tr('Dans le tunnel')}
              </small>
              <strong aria-live="polite" title={stop.name}>
                {stop.name}
              </strong>
            </div>
            {canJoin ? (
              <button
                type="button"
                className="service-join"
                aria-label={tr('Revenir au direct')}
                onClick={() => change(initial(course, trip))}
              >
                {tr('Direct')}
              </button>
            ) : (
              <div className="service-status" data-live={(mode.live && !!source) || undefined}>
                <small>{sourceLabel}</small>
                <time>{clock(time)}</time>
              </div>
            )}
          </div>
          <div className="service-player">
            <button
              type="button"
              aria-label={tr('Arrêt précédent')}
              disabled={before == null || time <= start || (atStop && index === course.first)}
              onClick={() => before != null && seek(before)}
            >
              <SkipBack size={18} />
            </button>
            <button
              type="button"
              className="service-play"
              aria-label={action}
              onClick={() => seek(finished ? start : position.current, !playing)}
            >
              <PlayIcon size={20} fill={finished ? 'none' : 'currentColor'} />
            </button>
            <button
              type="button"
              aria-label={tr('Arrêt suivant')}
              disabled={next == null || time >= end}
              onClick={() => next != null && seek(next)}
            >
              <SkipForward size={18} />
            </button>
            <input
              type="range"
              min={start}
              max={end}
              step={1}
              value={Math.floor(time)}
              aria-label={tr('Aperçu du trajet')}
              aria-valuetext={clock(time) + ' · ' + stop.name}
              onChange={(event) => seek(event.currentTarget.valueAsNumber)}
            />
            <button
              type="button"
              className="service-speed"
              aria-label={tr('Vitesse de lecture') + ' · ' + mode.speed + '×'}
              onClick={() =>
                seek(position.current, playing, rates[(rates.indexOf(mode.speed) + 1) % rates.length])
              }
            >
              {mode.speed}×
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
