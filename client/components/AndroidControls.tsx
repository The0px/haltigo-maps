import { tr } from '../../shared/i18n'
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
  ShieldCheck,
  Smartphone,
  UsersRound,
  TramFront,
  Undo2,
  X,
} from 'lucide-react'
import {
  android,
  activeRide,
  changeDeparture,
  useAndroid,
  type NativeTrip,
  type NativeUpdate,
} from '../android'
import type { Timetable } from '../../shared/metro'
import type { Ride } from '../../shared/journey'
import { clock, nowSeconds } from '../../shared/time'
import { Modal, useModal } from './Modal'
import { ChoiceField } from './ChoiceField'

function transferLabel(update: NativeUpdate) {
  return update.percent == null
    ? tr('Téléchargement…')
    : tr('Téléchargement ·') + ' ' + update.percent + ' %'
}

function updateStatus(update: NativeUpdate) {
  if (update.message) return update.message
  switch (update.phase) {
    case 'CHECKING':
      return tr('Vérification des mises à jour…')
    case 'DOWNLOADING':
      return transferLabel(update)
    case 'VERIFYING':
      return tr('Vérification du fichier et de sa signature…')
    case 'READY':
      return tr('La version') + ' ' + update.version + (' ' + tr('est prête.'))
    case 'IDLE':
      return update.version
        ? tr('La version') + ' ' + update.version + (' ' + tr('est disponible.'))
        : tr('Vérifie si une mise à jour est disponible.')
  }
}

function updateHint(update: NativeUpdate, tracking = false) {
  if (update.phase === 'DOWNLOADING') return tr('Tu peux fermer ce panneau pendant le téléchargement.')
  if (update.phase === 'IDLE' && update.version)
    return tr('Haltigo Maps vérifie le fichier et sa signature avant de proposer l’installation.')
  if (update.phase !== 'READY') return
  if (tracking) return tr('Termine ton suivi avant l’installation pour garder tes alertes de trajet.')
  return update.permitted
    ? tr('Confirme la mise à jour dans Android. Tes réglages seront conservés.')
    : tr(
        'Dans les réglages Android, active « Autoriser depuis cette source » pour Haltigo Maps, puis reviens ici.',
      )
}

export function AndroidUpdatePanel({
  installed,
  update,
  tracking,
}: {
  installed?: string
  update?: NativeUpdate
  tracking?: boolean
}) {
  if (!update) return <p role="status">{tr('Lecture de la version installée…')}</p>
  const phase = update.phase
  const downloading = phase === 'DOWNLOADING'
  const verifying = phase === 'VERIFYING'
  const checking = phase === 'CHECKING'
  const ready = phase === 'READY'
  const available = update.version
  const status = updateStatus(update)
  const hint = updateHint(update, tracking)

  return (
    <div className="install-guide android-update">
      <h3>
        {tr('Version installée ·')} {installed ?? '…'}
      </h3>
      <p role="status">{status}</p>
      {(downloading || verifying || checking) && (
        <progress aria-label={status} max={100} value={downloading ? update.percent : undefined} />
      )}
      {hint && <p className="hint">{hint}</p>}
      <div className="update-actions">
        {downloading && (
          <button type="button" className="soft-btn" onClick={() => android({ type: 'cancelUpdate' })}>
            <X size={17} /> {tr('Annuler le téléchargement')}
          </button>
        )}
        {ready && (
          <button
            type="button"
            className="primary"
            disabled={tracking}
            onClick={() => android({ type: update.permitted ? 'installUpdate' : 'allowUpdates' })}
          >
            {update.permitted ? <CircleCheck size={18} /> : <ShieldCheck size={18} />}
            {update.permitted ? tr('Installer la mise à jour') : tr('Autoriser Haltigo Maps')}
          </button>
        )}
        {phase === 'IDLE' && available && (
          <button type="button" className="primary" onClick={() => android({ type: 'downloadUpdate' })}>
            <ArrowDownToLine size={17} /> {tr('Télécharger la mise à jour')}
          </button>
        )}
        {(phase === 'IDLE' || ready) && (
          <button
            type="button"
            className={available ? 'soft-btn' : 'primary'}
            onClick={() => android({ type: 'check' })}
          >
            <RefreshCw size={17} /> {tr('Vérifier les mises à jour')}
          </button>
        )}
      </div>
    </div>
  )
}

export function AndroidVersion() {
  const app = useAndroid()
  const [open, show] = useState(false)
  const modal = useModal(() => show(false))
  const update = app?.update
  return (
    <>
      <button className="install-button" type="button" aria-haspopup="dialog" onClick={() => show(true)}>
        <img src="/icon-192.png" width="32" height="32" alt="" />
        {update?.phase === 'DOWNLOADING'
          ? transferLabel(update)
          : update?.version
            ? 'Haltigo Maps ' +
              update.version +
              (update.phase === 'READY' ? ' ' + tr('· Installer') : ' ' + tr('disponible'))
            : tr('Mises à jour de l’application')}
        <ChevronRight size={18} />
      </button>
      {open && (
        <Modal title="Haltigo Maps Android" control={modal} icon={Smartphone}>
          <AndroidUpdatePanel installed={app?.version} update={update} tracking={app?.tracking} />
        </Modal>
      )}
    </>
  )
}

export function AndroidPermissions() {
  const app = useAndroid()
  return (
    <div className="preference-block">
      <h3>{tr('Suivi écran verrouillé')}</h3>
      <p className="hint">{app?.promotion ?? tr('Lecture des autorisations Android…')}</p>
      <button
        type="button"
        className="soft-btn"
        onClick={() => android({ type: app?.notify ? 'notifications' : 'request' })}
      >
        <Bell size={17} />{' '}
        {app?.notify ? tr('Réglages des notifications') : tr('Autoriser les notifications')}
      </button>
      {app && (!app.motion || !app.locate) && (
        <button className="soft-btn" type="button" onClick={() => android({ type: 'settings' })}>
          <MapPin size={17} /> {tr('Position et activité')}
        </button>
      )}
      <p className="hint">
        {tr('Sur un Galaxy, vérifie aussi la Now Bar dans les réglages de l’écran de verrouillage.')}
      </p>
    </div>
  )
}

export function AndroidResume({ onShow }: { onShow?: () => void } = {}) {
  const app = useAndroid()
  if (!app?.tracking) return null
  return (
    <div className="resume-watch">
      <button
        type="button"
        className="resume-link"
        onClick={onShow ?? (() => window.dispatchEvent(new Event('haltigo-trip')))}
      >
        <Navigation size={17} />
        {app.trip?.title ?? tr('Démarrage du suivi…')}
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={tr('Arrêter le suivi Android')}
        onClick={() => android({ type: 'stop' })}
      >
        <X size={18} />
      </button>
    </div>
  )
}

export function AndroidShare({ trip }: { trip: NativeTrip }) {
  const ride = trip.ride
  if (!ride || trip.stage !== 'RIDE' || trip.away) return null
  const state = trip.sharing
  const count = state?.nearby
  return (
    <section className="preference-block ride-sharing">
      <h3>
        <UsersRound size={18} /> {tr('Suivi partagé')}
      </h3>
      {!state ? (
        <p className="hint">
          {tr(
            'Ta progression entre les arrêts aide les voyageurs du même véhicule. Haltigo la partage par Internet et Bluetooth, sans nom ni coordonnées GPS. Le partage s’arrête à la descente.',
          )}
        </p>
      ) : (
        <>
          {count !== undefined && (
            <strong>
              {count === 1 ? tr('1 voyageur à proximité') : tr('{0} voyageurs à proximité', count)}
            </strong>
          )}
          <p className="hint">
            {!state.ready
              ? tr('Connexion nécessaire pour démarrer le relais.')
              : state.radio
                ? tr('Relais Bluetooth actif')
                : state.connected
                  ? tr('Partage par Internet uniquement')
                  : tr('Partage en pause')}
          </p>
        </>
      )}
      <p className="hint">{tr('Seuls les voyageurs qui participent avec Haltigo sont comptés.')}</p>
      <button
        className="soft-btn"
        type="button"
        onClick={() => android({ type: 'share', key: ride.key, enabled: !state })}
      >
        {state ? tr('Arrêter le partage') : tr('Partager pour ce trajet')}
      </button>
    </section>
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
    <Modal title={tr('Mon suivi')} icon={trip.stage === 'WALK' ? Footprints : TramFront} control={modal}>
      <div className="preference-block">
        <h3>{trip.title}</h3>
        <p>{trip.detail}</p>
        {trip.arrival && (
          <p>
            {tr('Arrivée')} {clock(trip.arrival)}
            {trip.deadline ? ' ' + tr('· Souhaitée pour') + ' ' + clock(trip.deadline) : ''}
          </p>
        )}
        <p className="hint">{trip.label}</p>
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
        <AndroidShare trip={trip} />
        {ride && aboard && (
          <>
            <button type="button" className="soft-btn" onClick={() => modal.finish(() => resume(ride))}>
              <TramFront size={17} /> {tr('Reprendre le suivi à bord')}
            </button>
            <ChoiceField<number>
              label={tr('Indiquer ma station')}
              icon={MapPin}
              value={-1}
              options={ride.run.visits
                .slice(ride.from.index, ride.to.index + 1)
                .filter((v) => !v.skipped)
                .map((v) => ({ value: v.index, label: v.station.name }))}
              onChange={(index) => android({ type: 'correct', key: ride.run.key, index })}
            />
          </>
        )}
        {trip.ride && aboard && (
          <button type="button" className="soft-btn" onClick={() => android({ type: 'undo' })}>
            <Undo2 size={17} /> {tr('Je suis encore à quai')}
          </button>
        )}
        {departures.length > 0 && (
          <ChoiceField<number>
            label={tr('Changer de départ')}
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
          <X size={17} /> {tr('Terminer le suivi')}
        </button>
      </div>
    </Modal>
  )
}
