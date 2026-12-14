import { useState } from 'react'
import {
  ArrowDownToLine,
  Bell,
  ChevronRight,
  CircleCheck,
  Footprints,
  MapPin,
  Navigation,
  RefreshCw,
  Smartphone,
  TramFront,
  Undo2,
  X,
} from 'lucide-react'
import { android, activeRide, changeDeparture, useAndroid, type NativeTrip } from '../android'
import type { Timetable } from '../../shared/metro'
import type { Ride } from '../../shared/journey'
import { clock, nowSeconds } from '../../shared/time'
import { Modal, useModal } from './Modal'
import { ChoiceField } from './ChoiceField'

export function AndroidVersion() {
  const app = useAndroid()
  const [open, show] = useState(false)
  const modal = useModal(() => show(false))
  return (
    <>
      <button className="install-button" type="button" aria-haspopup="dialog" onClick={() => show(true)}>
        <img src="/icon-192.png" width="32" height="32" alt="" />
        {app?.update
          ? 'MyTEC ' + app.update + ' disponible'
          : 'MyTEC Android' + (app?.version ? ' · ' + app.version : '')}
        <ChevronRight size={18} />
      </button>
      {open && (
        <Modal title="MyTEC Android" control={modal} icon={Smartphone}>
          <div className="install-guide">
            <h3>Version installée · {app?.version}</h3>
            <p role="status">
              {app?.checking
                ? 'Vérification en cours…'
                : (app?.message ??
                  (app?.update
                    ? 'La version ' + app.update + ' est disponible.'
                    : 'Vérifie si une mise à jour est disponible.'))}
            </p>
            <div className="preference-block">
              <button
                type="button"
                className="primary"
                onClick={() => android({ type: 'check' })}
                disabled={app?.checking}
              >
                <RefreshCw size={17} /> Vérifier les mises à jour
              </button>
              <button type="button" className="soft-btn" onClick={() => android({ type: 'release' })}>
                <ArrowDownToLine size={17} />{' '}
                {app?.update ? 'Télécharger la mise à jour' : 'Ouvrir GitHub'}
              </button>
            </div>
            <p className="hint">
              Seul le téléchargement de l’APK demande un accès au dépôt GitHub privé. Ouvre le fichier
              sans désinstaller MyTEC pour conserver tes réglages.
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}

export function AndroidPermissions() {
  const app = useAndroid()
  return (
    <div className="preference-block">
      <h3>Suivi écran verrouillé</h3>
      <p className="hint">{app?.promotion ?? 'Lecture des autorisations Android…'}</p>
      <button
        type="button"
        className="soft-btn"
        onClick={() => android({ type: app?.notify ? 'notifications' : 'request' })}
      >
        <Bell size={17} /> {app?.notify ? 'Réglages des notifications' : 'Autoriser les notifications'}
      </button>
      {app && (!app.motion || !app.locate) && (
        <button className="soft-btn" type="button" onClick={() => android({ type: 'settings' })}>
          <MapPin size={17} /> Position et activité
        </button>
      )}
      <p className="hint">
        Sur un Galaxy, vérifie aussi la Now Bar dans les réglages de l’écran de verrouillage.
      </p>
    </div>
  )
}

export function AndroidResume() {
  const app = useAndroid()
  if (!app?.tracking) return null
  return (
    <div className="resume-watch">
      <button
        type="button"
        className="resume-link"
        onClick={() => window.dispatchEvent(new Event('mytec-trip'))}
      >
        <Navigation size={17} />
        {app.trip?.title ?? 'Démarrage du suivi…'}
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Arrêter le suivi Android"
        onClick={() => android({ type: 'stop' })}
      >
        <X size={18} />
      </button>
    </div>
  )
}

export function AndroidTripModal({
  trip,
  tt,
  close,
  resume,
}: {
  trip: NativeTrip
  tt: Timetable
  close: () => void
  resume: (ride: Ride) => void
}) {
  const modal = useModal(close)
  const ride = activeRide(tt, trip)
  const aboard = trip.stage === 'RIDE' || trip.stage === 'ALIGHT'
  const departures =
    ride && !aboard
      ? tt.nextAt(ride.from.station.id, nowSeconds(), ride.run.line, 12).flatMap(({ run, visit }) => {
          const to = run.visits.find(
            (v) =>
              v.index > visit.index && v.station.id === ride.to.station.id && v.alight && !v.skipped,
          )
          return to &&
            !run.cancelled &&
            run.key !== ride.run.key &&
            !visit.skipped &&
            visit.board &&
            visit.departure <= nowSeconds() + 3600
            ? [{ run, from: visit, to }]
            : []
        })
      : []
  return (
    <Modal title="Mon suivi" icon={trip.stage === 'WALK' ? Footprints : TramFront} control={modal}>
      <div className="preference-block">
        <h3>{trip.title}</h3>
        <p>{trip.detail}</p>
        {trip.arrival && (
          <p>
            Arrivée {clock(trip.arrival)}
            {trip.deadline ? ' · Souhaitée pour ' + clock(trip.deadline) : ''}
          </p>
        )}
        <p className="hint">
          {trip.label} · {trip.diagnostics}
        </p>
        {trip.warning && (
          <p role="status" className="note warning">
            {trip.warning}
          </p>
        )}
        {trip.action && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              android({ type: 'confirm', stage: trip.stage })
              modal.cancel()
            }}
          >
            <CircleCheck size={18} />
            {trip.action}
          </button>
        )}
        {ride && aboard && (
          <>
            <button type="button" className="soft-btn" onClick={() => modal.finish(() => resume(ride))}>
              <TramFront size={17} /> Reprendre le suivi à bord
            </button>
            <ChoiceField<number>
              label="Indiquer ma station"
              icon={MapPin}
              value={-1}
              options={ride.run.visits
                .slice(ride.from.index, ride.to.index + 1)
                .filter((v) => !v.skipped)
                .map((v) => ({ value: v.index, label: v.station.name }))}
              onChange={(index) => android({ type: 'correct', key: ride.run.key, index })}
            />
            <button type="button" className="soft-btn" onClick={() => android({ type: 'undo' })}>
              <Undo2 size={17} /> Je suis encore à quai
            </button>
          </>
        )}
        {departures.length > 0 && (
          <ChoiceField<number>
            label="Changer de départ"
            value={-1}
            icon={TramFront}
            options={departures.map((r, i) => ({
              value: i,
              label: clock(r.from.departure) + ' → ' + clock(r.to.arrival),
            }))}
            onChange={(i) => changeDeparture(departures[i])}
          />
        )}
        <button
          type="button"
          className="soft-btn"
          onClick={() => {
            android({ type: 'stop' })
            close()
          }}
        >
          <X size={17} /> Terminer le suivi
        </button>
      </div>
    </Modal>
  )
}
