import { WalkingNotice } from '../components/WalkingNotice'
import { tr } from '../../shared/i18n'
import { useMemo, useRef, useState } from 'react'
import {
  CircleCheck,
  Footprints,
  Flag,
  LocateFixed,
  MapPin,
  Maximize2,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  ScanEye,
  SignalZero,
  SkipBack,
  SkipForward,
  TriangleAlert,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import type { Fix } from '../../shared/tracking'
import { arrivalMinute, clock, duration, meters } from '../../shared/time'
import type { WalkingPace } from '../../shared/types'
import { CityCredits } from '../city/Credits'
import { useStandard } from '../map/standard'
import { GoogleStreet } from './GoogleStreet'
import type { ViewFailure } from '../city/viewport'
import { Badge } from '../components/Common'
import { AndroidJourney } from '../components/AndroidJourney'
import { arrivalMargin } from '../components/JourneyTime'
import { Modal, useModal } from '../components/Modal'
import { useWakeLock } from '../location'
import type { RouteState } from '../routing'
import { nextStep, streetCourse, walkCue, walkView, type WalkPlan } from './course'
import { CompassButton, CompassGuide, useWalkCompass } from './CompassControls'
import { useWalkMotion, useWalkPath, useWalkVoice, useWalkBack, useWalkPosition } from './guidance'
import { DirectionIcon, Street } from './Street'
import { WalkMap } from './WalkMap'
import './walk.css'

type Props = {
  plan: WalkPlan
  now: number
  fix?: Fix
  gpsError: string
  retry: () => void
  access: RouteState
  pace: WalkingPace
  keepAwake: boolean
  autoCompass: boolean
  nativeVoice?: { enabled: boolean; toggle: () => void }
  reduced: boolean
  start: () => void
  close: (keepTracking: boolean) => void
}

export function WalkNavigation({
  plan,
  now,
  fix,
  gpsError,
  retry,
  access,
  pace,
  keepAwake,
  autoCompass,
  nativeVoice,
  reduced,
  start,
  close,
}: Props) {
  const { live, leg, to } = plan
  const keepFollowing = useRef(false)
  const control = useModal(() => close(keepFollowing.current))
  useWalkBack(control.cancel)
  const { walk, progress, error, recalculate } = useWalkPath(plan, access, now, pace, fix)
  const course = useMemo(() => streetCourse(walk, plan), [walk, plan])
  const total = course.path.total
  const gps = progress?.source === 'gps' && !gpsError ? progress : undefined
  const ready = !live || !!gps
  const measured = useWalkPosition(course, gps?.atStation ? total : gps?.offset, gps?.accuracy ?? 0)
  const player = useWalkMotion(course, live, measured, reduced)
  const position = Math.min(total, measured ?? player.position)
  const cue = walkCue(course, position, to)
  const done = ready && cue.done
  // The Android foreground service already reads live turn prompts, even with the screen locked.
  const previewVoice = useWalkVoice(course, cue, ready && !nativeVoice)
  const voice = nativeVoice ? { ...nativeVoice, available: true, error: undefined } : previewVoice
  const compass = useWalkCompass(live, autoCompass, ready, reduced)
  const [turned, turn] = useState(false)
  const [display, setDisplay] = useState<'street' | 'overview' | 'follow'>('street')
  const [failure, setFailure] = useState<ViewFailure>()
  const [partial, setPartial] = useState(false)
  const gapAtStart = progress?.source === 'approach'
  const map = display !== 'street' || !!failure || gapAtStart
  const following = map && display !== 'overview' && !gapAtStart
  const sharedMap = useStandard()
  const [unavailable, fallback] = useState(false)
  const standard = unavailable || walk.source !== 'google' ? undefined : sharedMap
  const streetProps = {
    course,
    motion: player.motion,
    compass: compass.bearing,
    turned,
    turn,
    step: cue.next,
    ready,
    reduced,
  }
  const endpoints = {
    origin: progress?.source === 'approach' && !gpsError ? fix?.coord : undefined,
    goal: (walk.endGap ?? 0) > 30 ? plan.target : undefined,
  }
  useWakeLock(keepAwake && live && !done)
  const trip = access.selected
  const connection = live
    ? leg === 'toStation' && trip
      ? { line: trip.rides[0].run.line, departure: trip.board }
      : undefined
    : plan.connection
  const eta = live ? now + cue.duration : plan.start + walk.duration
  const offRoute = progress?.source === 'off-route'
  const warning = live && (gpsError || (offRoute && error) || (!ready && progress?.message))
  const retryAction = offRoute ? recalculate : retry
  const retryNeeded = !!gpsError || progress?.source === 'stale' || (offRoute && !!error)
  const gap =
    (walk.endGap ?? 0) > 30 && cue.end
      ? tr('Le chemin finit à') +
        ' ' +
        meters(walk.endGap!) +
        (' ' + tr('du point choisi. Vérifie l’accès sur place.'))
      : (walk.startGap ?? 0) > 30 && position < 8 && !done
        ? tr('Le chemin commence à') + ' ' + meters(walk.startGap!) + (' ' + tr('du point de départ.'))
        : ''
  const timingWarning =
    live && ready && plan.arriveBy != null && eta > plan.arriveBy
      ? tr('Arrivée estimée') + ' · ' + arrivalMargin(plan.arriveBy - eta)
      : !live && leg === 'direct' && plan.arriveBy != null && plan.start < now
        ? tr('L’heure de départ pour arriver à temps est dépassée.')
        : live && ready && plan.connection && !connection && !access.loading && !error
          ? tr('Aucun départ accessible pour ce trajet. Consulte les horaires à la station.')
          : ''
  const later = walk.steps[cue.index + 2]
  const message =
    voice.error ||
    (ready && gap) ||
    timingWarning ||
    (failure === 'failed'
      ? tr('Vue 3D indisponible. Guidage sur le plan.')
      : failure
        ? tr('Rétablissement de la vue 3D…')
        : '')
  const preview = !live
  const exitLabel = preview ? tr('Fermer l’aperçu à pied') : tr('Arrêter la navigation à pied')
  return (
    <Modal
      title={tr('Navigation à pied vers') + ' ' + to}
      icon={Footprints}
      className="walking-view"
      control={control}
      fullscreen
    >
      {standard ? (
        <GoogleStreet
          {...streetProps}
          {...endpoints}
          mode={!map ? 'street' : following ? 'follow' : 'overview'}
          view={standard}
          fallback={fallback}
        />
      ) : (
        <Street {...streetProps} active={!map} failure={setFailure} partial={setPartial} />
      )}
      <div className="walking-ui" data-map={map || undefined} data-standard={standard ? '' : undefined}>
        <header className="walking-head">
          <div className="walking-direction" data-waiting={!ready || undefined}>
            <div className="walking-arrow">
              {!ready ? (
                <SignalZero size={36} />
              ) : done ? (
                <CircleCheck size={42} />
              ) : (
                <DirectionIcon step={cue.next} size={46} />
              )}
            </div>
            <div className="walking-instruction" role="status">
              {warning ? (
                <>
                  <h2>{offRoute ? tr('Nouveau chemin') : tr('Localisation')}</h2>
                  <span>{warning}</span>
                  {retryNeeded && (
                    <button className="walking-retry" onClick={retryAction}>
                      <RotateCcw size={15} />
                      {tr('Réessayer')}
                    </button>
                  )}
                </>
              ) : done ? (
                <>
                  <h2>
                    {(walk.endGap ?? 0) > 30
                      ? tr('Fin du chemin')
                      : preview
                        ? tr('Fin de l’aperçu')
                        : tr('À proximité')}
                  </h2>
                  <span>
                    {to}
                    {live && leg === 'toStation' && !gap ? ' ' + tr('· Vérifie le quai') : ''}
                  </span>
                </>
              ) : (
                <>
                  <div>
                    <h2 aria-live="off">{cue.untilTurn < 4 ? tr('Ici') : meters(cue.untilTurn)}</h2>
                    <strong>{cue.manoeuvre}</strong>
                  </div>
                  {cue.street && <span>{cue.street}</span>}
                </>
              )}
            </div>
            <button
              type="button"
              className="walking-close"
              data-autofocus
              aria-label={exitLabel}
              title={exitLabel}
              onClick={control.cancel}
            >
              <X size={21} />
            </button>
          </div>
          {ready && (!done || course.door) && compass.status !== 'off' ? (
            <CompassGuide
              compass={compass}
              route={walkView(course, position).angle}
              entrance={done}
              free={turned && !map}
            />
          ) : (
            ready &&
            !done &&
            later &&
            cue.next &&
            cue.next.distance < 160 && (
              <div className="walking-after">
                {tr('Puis')} <DirectionIcon size={17} step={later} /> {tr('dans')}{' '}
                {meters(cue.next.distance)}
              </div>
            )
          )}
        </header>
        <div className="walking-middle">
          <div className="walking-mode" data-preview={preview || undefined}>
            {preview ? (
              <>
                <Footprints size={15} />
                {tr('Aperçu')}
              </>
            ) : (
              <>
                <LocateFixed size={15} />
                {tr(!gps ? 'GPS en pause' : gps.accuracy > 50 ? 'Position approximative' : 'GPS actif')}
              </>
            )}
          </div>
          <div className="walking-tools">
            <CompassButton compass={compass} />
            {voice.available && (
              <button
                type="button"
                aria-pressed={voice.enabled}
                aria-label={
                  voice.enabled ? tr('Couper le guidage vocal') : tr('Activer le guidage vocal')
                }
                title={voice.enabled ? tr('Couper le guidage vocal') : tr('Activer le guidage vocal')}
                onClick={voice.toggle}
              >
                {voice.enabled ? <Volume2 size={21} /> : <VolumeX size={21} />}
              </button>
            )}
            {map && !failure && !gapAtStart && (
              <button
                aria-label={tr('Revenir à la première personne')}
                title={tr('Vue à la première personne')}
                onClick={() => setDisplay('street')}
              >
                <ScanEye size={22} />
              </button>
            )}
            {map && !gapAtStart && (
              <button
                aria-label={following ? tr('Voir tout le parcours') : tr('Suivre la marche sur le plan')}
                title={following ? tr('Voir tout le parcours') : tr('Suivre la marche sur le plan')}
                onClick={() => setDisplay(following ? 'overview' : 'follow')}
              >
                {following ? <Maximize2 size={20} /> : <Navigation size={21} />}
              </button>
            )}
          </div>
          {standard ? (
            !map && (
              <button
                className="walking-expand"
                aria-label={tr('Agrandir le plan')}
                onClick={() => setDisplay('follow')}
              >
                <Maximize2 size={16} /> {tr('Plan')}
              </button>
            )
          ) : map ? (
            <div
              className="walking-overview"
              data-follow={following || undefined}
              role="img"
              aria-label={tr('Plan du chemin à pied vers') + ' ' + to}
            >
              <WalkMap
                course={course}
                compass={compass.bearing}
                overview={!following}
                following={following}
                located={ready}
                offset={position}
                {...endpoints}
              />
              {!following && <span className="walking-north">N</span>}
            </div>
          ) : (
            <button
              className="walking-inset"
              aria-label={tr('Agrandir le plan')}
              title={tr('Suivre la marche sur le plan')}
              onClick={() => setDisplay('follow')}
            >
              <WalkMap
                course={course}
                overview={false}
                located={ready}
                offset={position}
                compass={compass.bearing}
              />
              <Maximize2 size={13} />
            </button>
          )}
          {ready && !done && cue.current && <div className="walking-current">{cue.current}</div>}
        </div>
        <div className="walking-bottom">
          {message && (
            <div className="walking-message" role="status">
              <TriangleAlert size={16} />
              {message}
            </div>
          )}
          {walk.source === 'google' && <WalkingNotice walk={walk} />}
          <div className="walk-attribution">
            {standard ? null : (
              <>
                {map
                  ? walk.source === 'local'
                    ? 'Haltigo Maps'
                    : walk.source === 'google'
                      ? 'Google Maps'
                      : 'OSRM'
                  : partial
                    ? tr('Décor partiel')
                    : tr('Reconstitution 3D')}{' '}
                · <CityCredits landscape={!map} />
              </>
            )}
          </div>
          <footer className="walking-dock">
            {preview && leg === 'direct' && (
              <AndroidJourney before={walk} deadline={plan.arriveBy} className="walking-start" />
            )}
            <div className="walking-summary">
              <div className="walking-metrics">
                <strong>
                  {!ready ? tr('Trajet prévu') : done ? tr('Arrivée') : duration(cue.duration)}
                </strong>
                <span>{meters(ready ? cue.remaining : total)}</span>
                {ready && (
                  <time
                    title={tr('Arrivée estimée')}
                    aria-label={tr('Arrivée estimée à') + ' ' + clock(arrivalMinute(eta))}
                  >
                    {clock(arrivalMinute(eta))}
                  </time>
                )}
              </div>
              {preview ? (
                <button
                  className="walking-start"
                  onClick={start}
                  aria-label={tr('Démarrer la marche avec le GPS')}
                >
                  <Navigation size={17} />
                  {tr('Guidage GPS')}
                </button>
              ) : leg === 'toStation' ? (
                <button
                  className="walking-start"
                  onClick={() => {
                    keepFollowing.current = true
                    control.cancel()
                  }}
                >
                  {done ? tr('Départs') : tr('Mon trajet')}
                </button>
              ) : null}
              <div className="walking-goal">
                {leg === 'toStation' ? <MapPin size={15} /> : <Flag size={14} />}
                <strong>{to}</strong>
                {connection && (
                  <>
                    <Badge line={connection.line} />
                    <time>{clock(connection.departure)}</time>
                  </>
                )}
                {plan.arriveBy != null && (
                  <span>
                    {preview && leg === 'direct'
                      ? tr('Pars à') + ' ' + clock(plan.start)
                      : tr('Avant') + ' ' + clock(plan.arriveBy)}
                  </span>
                )}
              </div>
            </div>
            {preview && (
              <div className="walking-player">
                <button
                  type="button"
                  className="walking-play"
                  aria-label={
                    player.playing
                      ? tr('Mettre en pause')
                      : done
                        ? tr('Rejouer le parcours')
                        : tr('Lire l’aperçu à pied')
                  }
                  onClick={player.play}
                >
                  {player.playing ? (
                    <Pause size={17} fill="currentColor" />
                  ) : done ? (
                    <RotateCcw size={18} />
                  ) : (
                    <Play size={16} fill="currentColor" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={tr('Étape précédente')}
                  disabled={position < 0.1}
                  onClick={() => player.seek(nextStep(course, position, true))}
                >
                  <SkipBack size={17} />
                </button>
                <input
                  type="range"
                  min={0}
                  max={total}
                  value={position}
                  step="any"
                  aria-label={tr('Position sur le parcours')}
                  aria-valuetext={meters(position) + ' ' + tr('sur') + ' ' + meters(total)}
                  onChange={(e) => player.seek(e.currentTarget.valueAsNumber)}
                />
                <button
                  type="button"
                  aria-label={tr('Étape suivante')}
                  disabled={done}
                  onClick={() => player.seek(nextStep(course, position))}
                >
                  <SkipForward size={17} />
                </button>
                <button
                  type="button"
                  className="walking-speed"
                  aria-label={tr('Vitesse de l’aperçu, fois') + ' ' + player.rate}
                  onClick={player.speed}
                >
                  ×{player.rate}
                </button>
              </div>
            )}
          </footer>
        </div>
      </div>
    </Modal>
  )
}
