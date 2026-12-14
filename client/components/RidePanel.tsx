import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ChevronRight,
  Clock3,
  LocateFixed,
  MapPin,
  Navigation,
  Pause,
  Play,
  Radio,
  Spline,
  TriangleAlert,
  Volume2,
  VolumeX,
  SkipForward,
  RotateCcw,
  X,
} from 'lucide-react'
import { destinationArrival, type ArrivalTarget, type Ride } from '../../shared/journey'
import type { RideDisplay } from '../map/railNetwork'
import { journeyNotice, previewAnnouncement, previewTime, type Progress } from '../../shared/tracking'
import { useVoice } from '../voice'
import { android, isAndroid, useAndroid } from '../android'
import { arrivalMinute, clock, meters, minutes, preciseClock } from '../../shared/time'
import { useWakeLock } from '../location'
import { useRidePush, type SavedWatch } from '../push'
import { Header } from './Common'
import { RideControls, supportedRideSettings } from './Preferences'
import type { SensorControl } from '../rideSensors'
import { ChoiceField } from './ChoiceField'
import type { RideSettings } from '../preferences'
import type { OpenWalk } from '../walk/course'
import { WalkLeg } from './JourneyPanel'
import { ArrivalStatus } from './JourneyTime'
import type { Walk } from '../../shared/types'
import { RunTitle, StopList } from './RunPanel'
import type { Visit } from '../../shared/metro'

type Props = {
  defaults: RideSettings
  testGuide: boolean
  sensors: SensorControl
  markStation?: (index: number) => void
  resumed?: SavedWatch
  spectator: boolean
  join: () => void
  ride: Ride
  progress: Progress
  reading: RideDisplay
  now: number
  at: number
  preview: boolean
  playing: boolean
  curves: number[]
  togglePlay: () => void
  seek: (time: number) => void
  back: () => void
  gpsError: string
  retry: () => void
  focus: (v?: Visit) => void
  following: boolean
  target?: ArrivalTarget
  transfer?: Ride
  lastWalk?: Walk
  destination?: string
  onWalk: (w: Walk, reveal?: boolean) => void
  openWalk: OpenWalk
  finish: (continueTrip?: boolean) => void
}
export function RidePanel({
  defaults,
  testGuide,
  sensors,
  markStation,
  resumed,
  spectator,
  join,
  ride,
  progress: p,
  reading,
  now,
  at,
  preview,
  playing,
  curves,
  togglePlay,
  seek,
  back,
  gpsError,
  retry,
  focus,
  following,
  target,
  transfer,
  lastWalk,
  destination,
  onWalk,
  openWalk,
  finish,
}: Props) {
  const app = useAndroid()
  const ownTrip = !preview && !spectator && app?.trip?.ride?.key === ride.run.key
  const { run, from, to } = ride
  const nextCurve = curves.find((t) => t > at)
  const time = preciseClock(at)
  const [settings, setSettings] = useState(() =>
    supportedRideSettings(
      resumed
        ? { ...defaults, notifications: true, background: true, alertMode: resumed.info.mode }
        : defaults,
    ),
  )
  const { keepAwake, alertMode: mode } = settings
  const voice = !ownTrip && !preview && !spectator && settings.voice
  const audio = useVoice(voice)
  const [guide, setGuide] = useState(preview && testGuide)
  const announced = useRef<number | undefined>(undefined)
  const notifications = !isAndroid() && !spectator && settings.notifications
  const [error, setError] = useState('')
  const sent = useRef(new Set<string>())
  const arrived = p.completed && p.observed && !run.cancelled && !to.skipped
  const finished = arrived || (preview && p.completed)
  const awake = useWakeLock(!preview && !spectator && !arrived && keepAwake)
  const lost =
    p.source === 'outside' || p.source === 'lost' || p.source === 'conflict' || p.source === 'waiting'
  const hybrid = p.source === 'hybrid'
  const approaching = p.remaining === 1 && !lost
  const atStop = !!reading.stop && !lost
  const displayedStation = reading.station
  const reason = preview
    ? guide
      ? 'Essai vocal'
      : 'Aperçu du trajet'
    : ownTrip && app?.trip?.source === 'USER'
      ? 'Station indiquée'
      : hybrid
        ? 'Capteurs · estimé'
        : p.source === 'gps'
          ? 'GPS · ± ' + Math.round(p.accuracy ?? 0) + ' m'
          : p.source === 'tec'
            ? 'Position TEC · ' + Math.max(0, now - p.measured) + ' s'
            : p.source === 'outside'
              ? 'Hors du tracé'
              : p.source === 'lost'
                ? 'Signal perdu'
                : p.source === 'conflict'
                  ? 'Signal TEC incertain'
                  : p.source === 'waiting'
                    ? 'Rame en approche'
                    : 'Estimation horaire'
  const timeLeft = minutes(p.arrival - at)
  const warning = run.cancelled || to.skipped || from.skipped
  const push = useRidePush(
    ride,
    !preview && !warning && notifications && settings.background,
    mode,
    resumed,
  )
  const forecast = target && destinationArrival(target, arrived ? p.measured : p.arrival, transfer)
  const stops = run.visits.slice(from.index, to.index + 1)
  const cue = p.current ?? p.last
  const followingCue = stops.find((stop) => stop.index > cue.index && !stop.skipped)
  function readStation(v: Visit, introductory = false) {
    const words = previewAnnouncement(ride, v)
    if (!words) return
    announced.current = v.index
    const prefix = introductory
      ? 'Essai du guide vocal. '
      : v.index === to.index
        ? 'Fin de l’aperçu. '
        : ''
    audio.speak(prefix + words)
  }
  function toggleGuide() {
    if (guide) {
      audio.stop()
      setGuide(false)
      return
    }
    setGuide(true)
    readStation(cue, true)
  }
  function selectStop(v: Visit) {
    if (v.skipped || !preview) return
    seek(previewTime(ride, v))
    if (guide) readStation(v)
  }
  useEffect(() => {
    if (warning || (!preview && !voice)) {
      audio.stop()
      return
    }
    if (!preview || !guide || audio.speaking || cue.index === announced.current) return
    if (playing || p.completed) readStation(cue, announced.current === undefined)
  }, [guide, preview, playing, cue.index, p.completed, voice, warning, audio.speaking])
  useEffect(() => {
    if (preview || warning || (!voice && !notifications)) return
    const notice = journeyNotice(ride, p, mode)
    if (!notice || sent.current.has(notice.key)) return
    sent.current.add(notice.key)
    if (notifications) {
      void push.show(notice, p.last.index, p.remaining <= 1).then((sent) => {
        if (!sent) setError('Notification impossible. Garde cette page visible pour les alertes.')
      })
    }
    if (voice && !document.hidden)
      audio.speak((p.current ? p.current.station.name + '. ' : '') + notice.body)
  }, [p, voice, notifications, mode, warning, preview, ride])
  return (
    <>
      <Header
        title={preview ? 'Aperçu à bord' : spectator ? 'Vue du tram' : 'À bord'}
        onBack={back}
        onMap={() => focus()}
        actions={
          <button
            className={'icon-btn ' + (following ? 'on' : '')}
            aria-label="Suivre la position sur la carte"
            onClick={() => focus()}
          >
            <LocateFixed size={21} />
          </button>
        }
      />
      <RunTitle run={run} />
      <section
        className={'current-stop' + (approaching || p.completed ? ' arriving' : '')}
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="progress-source">
          {hybrid ? (
            <Activity size={14} />
          ) : p.observed ? (
            <Radio size={14} />
          ) : lost ? (
            <TriangleAlert size={14} />
          ) : (
            <Clock3 size={14} />
          )}
          {arrived ? 'Arrivée détectée · ' + clock(p.measured) : reason}
        </div>
        {warning ? (
          <>
            <h2>{run.cancelled ? 'Course supprimée' : 'Arrêt non desservi'}</h2>
            <p>Consulte les autres départs. Les annonces sont suspendues.</p>
          </>
        ) : p.source === 'waiting' ? (
          <>
            <h2>{from.station.name}</h2>
            <p>La rame n’a pas encore atteint cette station.</p>
          </>
        ) : lost ? (
          <>
            <h2>{p.source === 'outside' ? 'Vérifie ton trajet' : 'Recherche du signal…'}</h2>
            <p>
              {p.source === 'outside'
                ? 'Ta position est éloignée de cette ligne.'
                : p.source === 'conflict'
                  ? 'La position et l’arrêt fournis par le TEC ne concordent pas.'
                  : 'Dernier arrêt repéré · ' + p.last.station.name}
            </p>
          </>
        ) : (
          <>
            <div className="stop-now">
              {p.completed
                ? hybrid
                  ? 'Arrivée estimée'
                  : 'Destination'
                : atStop
                  ? p.source === 'timetable' || reading.estimatedStop
                    ? 'Arrêt estimé'
                    : p.source === 'tec'
                      ? 'Position de la rame'
                      : 'Arrêt actuel'
                  : 'Prochain arrêt'}
            </div>
            <h2 key={displayedStation.id}>{displayedStation.name}</h2>
            <p>
              {p.completed
                ? p.observed || preview
                  ? spectator
                    ? 'Fin du trajet de la rame.'
                    : 'Descends ici.'
                  : 'Arrivée prévue. Vérifie le nom de la station.'
                : hybrid
                  ? atStop
                    ? 'Arrêt probable. Vérifie le nom de la station.'
                    : 'Depuis ' +
                      p.last.station.name +
                      ' · environ ' +
                      meters(reading.distance ?? p.toNext)
                  : reading.estimatedStop
                    ? 'Position estimée à partir des relevés TEC.'
                    : approaching && !spectator
                      ? 'Prépare-toi à descendre à ' + to.station.name + '.'
                      : atStop && p.next
                        ? 'Prochain arrêt · ' + p.next.station.name
                        : (reading.visit.index === p.last.index
                            ? 'À '
                            : 'Depuis ' + p.last.station.name + ' · ') +
                          meters(reading.distance ?? p.toNext)}
            </p>
          </>
        )}
        {sensors.prompt && (
          <button type="button" className="motion-consent soft-btn" onClick={sensors.toggle}>
            <Activity size={17} /> Autoriser les capteurs
          </button>
        )}
        {audio.error && (
          <p role="status" className="guide-error">
            {audio.error}
          </p>
        )}
        {target && (
          <ArrivalStatus
            arrival={warning || (lost && p.source !== 'waiting') ? undefined : forecast}
            deadline={target.by}
            onboard
            transferAtRisk={!warning && !!transfer && forecast == null}
            arrived={arrived && !transfer && !target.walkSeconds}
          />
        )}
        {!preview && !spectator && !warning && !arrived && settings.background && (
          <span className={'push-status push-' + push.state}>
            {push.state === 'ready'
              ? 'Alertes actives · écran verrouillé inclus'
              : push.state === 'failed'
                ? 'Alertes indisponibles écran verrouillé'
                : push.state === 'ended'
                  ? 'Alertes à distance terminées'
                  : 'Activation des alertes…'}
          </span>
        )}
      </section>
      <div className="ride-info">
        <MapPin size={16} />
        <b>{to.station.name}</b>
        <span>
          {lost || p.completed || warning
            ? ''
            : p.remaining + ' arrêt' + (p.remaining > 1 ? 's' : '') + ' · '}
          {warning
            ? 'Vérifie ton trajet'
            : !lost && !p.completed && timeLeft > 0
              ? '≈ ' + clock(arrivalMinute(p.arrival))
              : 'prévu ' + clock(to.arrival)}
        </span>
      </div>
      {preview && (
        <div className="scrubber">
          <button
            className="play"
            aria-label={playing ? 'Pause' : 'Lire le trajet'}
            onClick={() => {
              if (playing) audio.stop()
              togglePlay()
            }}
          >
            {playing ? <Pause size={15} /> : <Play size={14} fill="currentColor" />}
          </button>
          <input
            type="range"
            min={previewTime(ride, from)}
            max={previewTime(ride, to)}
            value={at}
            onChange={(e) => {
              audio.stop()
              seek(Number(e.target.value))
            }}
            aria-label="Avancer dans le trajet"
            aria-valuetext={time}
          />
          <b>{time}</b>
          {!warning && (
            <button
              className="icon-btn guide-toggle"
              aria-pressed={guide}
              aria-label={guide ? 'Couper le guide vocal' : 'Tester le guide vocal'}
              title={guide ? 'Couper le guide vocal' : 'Tester le guide vocal'}
              onClick={toggleGuide}
              type="button"
            >
              {guide ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
          )}
          {curves.length > 0 && (
            <button
              type="button"
              className="next-curve"
              title={nextCurve ? 'Voir le prochain virage' : 'Revoir le premier virage'}
              aria-label={nextCurve ? 'Virage suivant' : 'Premier virage'}
              onClick={() => {
                audio.stop()
                seek(nextCurve ?? curves[0])
              }}
            >
              <Spline size={15} />
              <span>{nextCurve ? 'Virage suivant' : 'Premier virage'}</span>
            </button>
          )}
        </div>
      )}
      {preview && guide && !warning && (
        <p className="guide-phrase" aria-live="polite">
          <Volume2 size={16} aria-hidden />
          {previewAnnouncement(ride, cue)}
        </p>
      )}
      <div className="content-scroll tracking-scroll">
        {finished && !transfer && lastWalk && destination && (
          <WalkLeg
            leg="fromStation"
            openWalk={openWalk}
            canStart={!preview}
            path={lastWalk}
            from={to.station.name}
            to={destination}
            focus={onWalk}
            active={false}
          />
        )}
        {arrived ? (
          <p className="hint">
            {spectator ? 'La rame est arrivée.' : 'Suivi GPS terminé.'}{' '}
            {transfer ? 'La suite du trajet est disponible ci-dessous.' : 'Tu peux fermer cette page.'}
          </p>
        ) : preview ? (
          <p className="hint">
            {guide
              ? playing
                ? 'Les annonces suivent le trajet. Touche un arrêt pour l’écouter.'
                : 'Touche un arrêt ou relance la lecture.'
              : 'Touche « Essai vocal » pour écouter les annonces.'}{' '}
            L’aperçu n’utilise ni GPS, ni capteurs, ni notifications.
          </p>
        ) : spectator ? (
          <p className="hint">
            Tu suis la rame sans utiliser ta position. Lance le suivi à bord pour activer le GPS et tes
            alertes.
          </p>
        ) : (
          <>
            {gpsError && (
              <button className="note warning" onClick={retry}>
                {gpsError} Réessayer
                <ChevronRight size={17} />
              </button>
            )}
            {p.source === 'timetable' && !ownTrip && push.state !== 'ready' && (
              <p className="hint">
                Aucune position fiable. Les horaires seuls ne déclenchent pas de notifications.
              </p>
            )}
            {markStation &&
              (ownTrip ||
                hybrid ||
                p.source === 'lost' ||
                p.source === 'timetable' ||
                p.source === 'conflict') && (
                <div className="station-fix">
                  <div className="margin-picker">
                    <span>Indiquer ma station</span>
                    <ChoiceField<number>
                      label="Indiquer ma station"
                      compact
                      icon={MapPin}
                      value={-1}
                      onChange={markStation}
                      options={stops
                        .filter((v) => !v.skipped && v.index < to.index)
                        .map((v) => ({ value: v.index, label: v.station.name }))}
                    />
                  </div>
                  <p className="hint">
                    À quai, choisis ta station pour recaler le suivi.{' '}
                    {ownTrip
                      ? 'Une arrivée estimée reste à confirmer.'
                      : 'Une estimation ne déclenche aucune annonce d’arrivée.'}
                  </p>
                </div>
              )}
            <RideControls
              sensors={sensors}
              settings={settings}
              live
              awake={awake}
              pushState={push.state}
              retry={push.retry}
              change={(patch) => {
                if (ownTrip)
                  android({
                    type: 'preferences',
                    voice: patch.voice,
                    stops: patch.alertMode ? patch.alertMode === 'all' : undefined,
                  })
                setSettings((old) => ({ ...old, ...patch }))
                setError('')
              }}
            />
            {error && <p className="note warning">{error}</p>}
            <p className="hint">
              {isAndroid()
                ? ownTrip
                  ? 'Le suivi Android reste actif quand l’écran est verrouillé. Les arrêts estimés sont signalés.'
                  : 'Suivi à l’écran. Vérifie la localisation pour continuer écran verrouillé.'
                : push.state === 'ready'
                  ? 'Écran verrouillé, MyTEC suit ta rame avec le TEC et les horaires. La connexion et les réglages Android peuvent retarder les alertes. Le GPS et la voix restent liés à la page.'
                  : 'Garde MyTEC visible pour le GPS, la voix et les alertes locales.'}
            </p>
          </>
        )}
        {ownTrip && (
          <button
            className="soft-btn"
            type="button"
            onClick={() => window.dispatchEvent(new Event('mytec-trip'))}
          >
            Options du suivi
          </button>
        )}
        <StopList
          visits={stops}
          line={run.line}
          highlight={lost ? undefined : reading.visit.index}
          autoScroll={!finished || !lastWalk}
          passed={reading.visit.index}
          select={(v) => {
            if (preview) {
              selectStop(v)
              if (guide) return
            }
            focus(v)
          }}
        />
      </div>
      <div className="bottom-actions">
        {preview && !warning && (
          <div className="preview-actions">
            <button
              className="soft-btn guide-button"
              type="button"
              onClick={() => (guide ? readStation(cue) : toggleGuide())}
            >
              {guide ? <RotateCcw size={16} /> : <Volume2 size={17} />}
              {guide ? 'Réécouter' : 'Essai vocal'}
            </button>
            <button className="soft-btn" type="button" onClick={() => selectStop(followingCue ?? from)}>
              <SkipForward size={16} />
              {followingCue ? 'Arrêt suivant' : 'Recommencer'}
            </button>
          </div>
        )}
        {spectator && !arrived && !warning && (
          <button type="button" className="primary" onClick={join}>
            <Navigation size={17} />
            Suivre à bord
          </button>
        )}
        {finished && transfer && (
          <button className="primary" onClick={() => finish(true)}>
            {transfer.run.cancelled ||
            !transfer.from.board ||
            !transfer.to.alight ||
            (!preview && now > transfer.from.departure + 30)
              ? 'Recalculer la correspondance'
              : 'Correspondance · ' + transfer.run.line + ' à ' + clock(transfer.from.departure)}
            <ChevronRight size={17} />
          </button>
        )}
        <button
          className="soft-btn"
          onClick={
            arrived && !spectator
              ? () => finish()
              : () => {
                  if (ownTrip) android({ type: 'stop' })
                  back()
                }
          }
        >
          {preview ? (
            <>
              <X size={16} />
              Fermer l’aperçu
            </>
          ) : (
            <>
              <Navigation size={17} />
              {spectator
                ? 'Quitter la vue du tram'
                : arrived
                  ? 'Retour à la carte'
                  : 'Terminer le suivi'}
            </>
          )}
        </button>
      </div>
    </>
  )
}
