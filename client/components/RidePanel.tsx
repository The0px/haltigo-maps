import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  BellRing,
  ChevronRight,
  Clock3,
  LocateFixed,
  MapPin,
  MonitorSmartphone,
  Navigation,
  Pause,
  Play,
  Radio,
  Spline,
  TriangleAlert,
  Volume2,
  X,
} from 'lucide-react'
import { destinationArrival, type ArrivalTarget, type Ride } from '../../shared/journey'
import type { Progress } from '../../shared/tracking'
import { journeyNotice } from '../../shared/tracking'
import { arrivalMinute, clock, meters, minutes } from '../../shared/time'
import { notificationPermission, notify, useWakeLock } from '../location'
import { Header } from './Common'
import { WalkLeg } from './JourneyPanel'
import { ArrivalStatus } from './JourneyTime'
import type { Walk } from '../../shared/types'
import { RunTitle, StopList } from './RunPanel'
import { passage, type Visit } from '../../shared/metro'

type Props = {
  ride: Ride
  progress: Progress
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
  onWalk: (w: Walk) => void
  finish: (continueTrip?: boolean) => void
}
export function RidePanel({
  ride,
  progress: p,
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
  const [notifications, setNotifications] = useState(false)
  const [voice, setVoice] = useState(false)
  const [keepAwake, setKeepAwake] = useState(true)
  const [mode, setMode] = useState<'all' | 'arrival'>('all')
  const [error, setError] = useState('')
  const sent = useRef(new Set<string>())
  const arrived = p.completed && p.observed && !run.cancelled && !to.skipped
  const finished = arrived || (preview && p.completed)
  const awake = useWakeLock(!preview && !arrived && keepAwake)
  const lost =
    p.source === 'outside' || p.source === 'lost' || p.source === 'conflict' || p.source === 'waiting'
  const approaching = p.remaining === 1 && !lost
  const atStop = p.current && !lost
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
  const forecast = target && destinationArrival(target, arrived ? p.measured : p.arrival, transfer)
  const stops = run.visits.slice(from.index, to.index + 1)
  async function toggleNotifications() {
    setError('')
    if (notifications) {
      setNotifications(false)
      return
    }
    const status = await notificationPermission()
    if (status === 'granted') setNotifications(true)
    else
      setError(
        status === 'denied'
          ? 'Notifications refusées dans ce navigateur. Les alertes à l’écran restent disponibles.'
          : 'Les notifications ne sont pas disponibles ici. Le suivi à l’écran reste actif.',
      )
  }
  useEffect(() => {
    if (preview || warning || (!voice && !notifications)) return
    const notice = journeyNotice(ride, p, mode)
    if (!notice || sent.current.has(notice.key)) return
    sent.current.add(notice.key)
    if (notifications) {
      void notify(notice).then((sent) => {
        if (!sent) setError('Notification impossible. Garde cette page visible pour les alertes.')
      })
      navigator.vibrate?.(p.remaining <= 1 ? [280, 150, 280] : 130)
    }
    if (voice && 'speechSynthesis' in window) {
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
        title={preview ? 'Aperçu à bord' : 'À bord'}
        onBack={back}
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
            <p>La rame n’a pas encore atteint ta station de départ.</p>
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
                  ? p.source === 'timetable'
                    ? 'Arrêt estimé'
                    : p.source === 'tec'
                      ? 'Position de la rame'
                      : 'Arrêt actuel'
                  : 'Prochain arrêt'}
            </div>
            <h2>{p.current?.station.name ?? p.next?.station.name ?? to.station.name}</h2>
            <p>
              {p.completed
                ? p.observed || preview
                  ? 'Descends ici.'
                  : 'Arrivée prévue. Vérifie le nom de la station.'
                : approaching
                  ? 'Prépare-toi à descendre à ' + to.station.name + '.'
                  : atStop && p.next
                    ? 'Prochain arrêt · ' + p.next.station.name
                    : 'Depuis ' + p.last.station.name + ' · ' + meters(p.toNext)}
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
            Suivi GPS terminé.{' '}
            {transfer ? 'La suite du trajet est disponible ci-dessous.' : 'Tu peux fermer cette page.'}
          </p>
        ) : preview ? (
          <p className="hint">
            Sélectionne un arrêt ou lance la lecture accélérée. GPS et notifications désactivés pendant
            cet aperçu.
          </p>
        ) : (
          <>
            {gpsError && (
              <button className="note warning" onClick={retry}>
                {gpsError} Réessayer
                <ChevronRight size={17} />
              </button>
            )}
            {p.source === 'timetable' && (
              <p className="hint">
                Aucune position fiable. Les horaires seuls ne déclenchent pas de notifications.
              </p>
            )}
            <div className="rider-tools">
              <button className="toggle" aria-pressed={notifications} onClick={toggleNotifications}>
                {notifications ? <BellRing size={17} /> : <Bell size={17} />}Notifications
                <i />
              </button>
              {'speechSynthesis' in window && (
                <button
                  className="toggle"
                  aria-pressed={voice}
                  onClick={() => {
                    if (voice) window.speechSynthesis.cancel()
                    setVoice(!voice)
                  }}
                >
                  <Volume2 size={17} />
                  Annonces vocales
                  <i />
                </button>
              )}
              {(notifications || voice) && (
                <label className="margin-picker">
                  Alertes
                  <select value={mode} onChange={(e) => setMode(e.target.value as 'arrival' | 'all')}>
                    <option value="all">Chaque arrêt</option>
                    <option value="arrival">Avant et à l’arrivée</option>
                  </select>
                </label>
              )}
              {'wakeLock' in navigator && (
                <button
                  className="toggle"
                  aria-pressed={keepAwake}
                  onClick={() => setKeepAwake(!keepAwake)}
                >
                  <MonitorSmartphone size={17} />
                  {awake ? 'Écran maintenu allumé' : 'Garder l’écran allumé'}
                  <i />
                </button>
              )}
            </div>
            {error && <p className="note warning">{error}</p>}
            <p className="hint">
              Garde la page visible. Le navigateur peut suspendre le GPS et les alertes en arrière-plan,
              notamment si l’écran est verrouillé.
            </p>
          </>
        )}
        <StopList
          visits={stops}
          line={run.line}
          highlight={lost ? undefined : (p.current?.index ?? p.next?.index)}
          autoScroll={!finished || !lastWalk}
          passed={p.current?.index ?? p.next?.index}
          select={(v) => {
            if (preview) seek(v.index === to.index ? to.arrival : Math.max(passage(v, run), v.departure))
            focus(v)
          }}
        />
      </div>
      <div className="bottom-actions">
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
        <button className="soft-btn" onClick={arrived ? () => finish() : back}>
          {preview ? (
            <>
              <X size={16} />
              Fermer l’aperçu
            </>
          ) : (
            <>
              <Navigation size={17} />
              {arrived ? 'Retour à la carte' : 'Terminer le suivi'}
            </>
          )}
        </button>
      </div>
    </>
  )
}
