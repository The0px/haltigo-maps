import { useEffect, useRef, useState } from 'react'
import {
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
  X,
} from 'lucide-react'
import { destinationArrival, type ArrivalTarget, type Ride } from '../../shared/journey'
import type { Progress } from '../../shared/tracking'
import type { RideDisplay } from '../map/railNetwork'
import { journeyNotice } from '../../shared/tracking'
import { arrivalMinute, clock, meters, minutes } from '../../shared/time'
import { useWakeLock } from '../location'
import { useRidePush, type SavedWatch } from '../push'
import { Header } from './Common'
import { RideControls, supportedRideSettings } from './Preferences'
import type { RideSettings } from '../preferences'
import { WalkLeg } from './JourneyPanel'
import { ArrivalStatus } from './JourneyTime'
import type { Walk } from '../../shared/types'
import { RunTitle, StopList } from './RunPanel'
import { passage, type Visit } from '../../shared/metro'

type Props = {
  defaults: RideSettings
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
  finish: (continueTrip?: boolean) => void
}
export function RidePanel({
  defaults,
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
  finish,
}: Props) {
  const { run, from, to } = ride
  const nextCurve = curves.find((t) => t > at)
  const time = clock(at) + ':' + String(Math.floor(at) % 60).padStart(2, '0')
  const [settings, setSettings] = useState(() =>
    supportedRideSettings(
      resumed
        ? { ...defaults, notifications: true, background: true, alertMode: resumed.info.mode }
        : defaults,
    ),
  )
  const { keepAwake, alertMode: mode } = settings
  const voice = !spectator && settings.voice
  const notifications = !spectator && settings.notifications
  const [error, setError] = useState('')
  const sent = useRef(new Set<string>())
  const arrived = p.completed && p.observed && !run.cancelled && !to.skipped
  const finished = arrived || (preview && p.completed)
  const awake = useWakeLock(!preview && !spectator && !arrived && keepAwake)
  const lost =
    p.source === 'outside' || p.source === 'lost' || p.source === 'conflict' || p.source === 'waiting'
  const approaching = p.remaining === 1 && !lost
  const atStop = !!reading.stop && !lost
  const displayedStation = reading.station
  const reason = preview
    ? 'Aperçu du trajet'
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
    if (voice && !document.hidden && 'speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(
        (p.current ? p.current.station.name + '. ' : '') + notice.body,
      )
      utterance.lang = 'fr-BE'
      speechSynthesis.speak(utterance)
    }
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
          {p.observed ? <Radio size={14} /> : lost ? <TriangleAlert size={14} /> : <Clock3 size={14} />}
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
                ? 'Destination'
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
                : reading.estimatedStop
                  ? 'Passage reconstitué entre deux relevés TEC.'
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
            onClick={togglePlay}
          >
            {playing ? <Pause size={15} /> : <Play size={14} fill="currentColor" />}
          </button>
          <input
            type="range"
            min={from.departure}
            max={to.arrival}
            value={at}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Avancer dans le trajet"
            aria-valuetext={time}
          />
          <b>{time}</b>
          {curves.length > 0 && (
            <button
              type="button"
              className="next-curve"
              title={nextCurve ? 'Voir le prochain virage' : 'Revoir le premier virage'}
              aria-label={nextCurve ? 'Virage suivant' : 'Premier virage'}
              onClick={() => seek(nextCurve ?? curves[0])}
            >
              <Spline size={15} />
              <span>{nextCurve ? 'Virage suivant' : 'Premier virage'}</span>
            </button>
          )}
        </div>
      )}
      <div className="content-scroll tracking-scroll">
        {finished && !transfer && lastWalk && destination && (
          <WalkLeg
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
            Choisis un arrêt ou lance la lecture. Le bouton × permet de changer de vitesse. Le GPS et les
            notifications sont désactivés dans l’aperçu.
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
            {p.source === 'timetable' && push.state !== 'ready' && (
              <p className="hint">
                Aucune position fiable. Les horaires seuls ne déclenchent pas de notifications.
              </p>
            )}
            <RideControls
              settings={settings}
              live
              awake={awake}
              pushState={push.state}
              retry={push.retry}
              change={(patch) => {
                setSettings((old) => ({ ...old, ...patch }))
                setError('')
              }}
            />
            {error && <p className="note warning">{error}</p>}
            <p className="hint">
              {push.state === 'ready'
                ? 'Écran verrouillé, MyTEC suit ta rame avec le TEC et les horaires. La connexion et les réglages Android peuvent retarder les alertes. Le GPS et la voix restent liés à la page.'
                : 'Garde MyTEC visible pour le GPS, la voix et les alertes locales.'}
            </p>
          </>
        )}
        <StopList
          visits={stops}
          line={run.line}
          highlight={lost ? undefined : reading.visit.index}
          autoScroll={!finished || !lastWalk}
          passed={reading.visit.index}
          select={(v) => {
            if (preview) seek(v.index === to.index ? to.arrival : Math.max(passage(v, run), v.departure))
            focus(v)
          }}
        />
      </div>
      <div className="bottom-actions">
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
        <button className="soft-btn" onClick={arrived && !spectator ? () => finish() : back}>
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
