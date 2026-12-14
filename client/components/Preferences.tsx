import { useEffect, useState } from 'react'
import {
  Activity,
  Download,
  CheckCircle2,
  Bell,
  BellRing,
  Clock3,
  Compass,
  Eye,
  Footprints,
  MapPin,
  Layers3,
  MonitorSmartphone,
  Moon,
  LockKeyhole,
  Send,
  RotateCcw,
  Settings2,
  Smartphone,
  TramFront,
  Volume2,
  Square,
  type LucideIcon,
} from 'lucide-react'
import type { Timetable } from '../../shared/metro'
import type { WalkingPace } from '../../shared/types'
import { duration } from '../../shared/time'
import {
  margins,
  paceOptions,
  preferencesFor,
  type Preferences,
  type RideSettings,
  type AlertMode,
} from '../preferences'
import { notificationPermission } from '../location'
import type { SensorControl } from '../rideSensors'
import { sendTest, subscription, supportsPush, type PushState } from '../push'
import { testDelay } from '../../shared/notifications'
import { InstallButton } from './Install'
import { isAndroid } from '../android'
import { AndroidPermissions, AndroidVersion } from './AndroidControls'
import { Lines } from './Common'
import { useSlide } from '../motion'
import { useVoice, voiceAvailable } from '../voice'
import { Modal, useModal } from './Modal'
import { ChoiceField } from './ChoiceField'
import { prepareOffline, useOfflineState } from '../offline'
import { remainingToday } from '../map/budget'
import { useStandard } from '../map/standard'
import './preferences.css'

function Switch({
  label,
  detail,
  icon: Icon,
  active,
  toggle,
  disabled,
}: {
  label: string
  detail?: string
  icon: LucideIcon
  active: boolean
  disabled?: boolean
  toggle: () => void
}) {
  return (
    <button
      type="button"
      className="toggle"
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={toggle}
    >
      <Icon size={17} />
      <span>
        {label}
        {detail && <small>{detail}</small>}
      </span>
      <i aria-hidden />
    </button>
  )
}

export function MarginPicker({ margin, setMargin }: { margin: number; setMargin: (v: number) => void }) {
  return (
    <div className="margin-picker">
      <span>Marge avant le métro</span>
      <ChoiceField
        compact
        icon={Clock3}
        label="Marge avant le métro"
        value={margin}
        onChange={setMargin}
        options={margins.map((n) => ({ value: n, label: n ? duration(n) : 'Aucune' }))}
      />
    </div>
  )
}

export function supportedRideSettings(p: RideSettings): RideSettings {
  if (isAndroid()) return { ...p, background: false, notifications: false }
  const allowed = p.notifications && 'Notification' in window && Notification.permission === 'granted'
  return {
    alertMode: p.alertMode,
    notifications: allowed,
    background: allowed && p.background && supportsPush(),
    voice: p.voice && voiceAvailable(),
    keepAwake: p.keepAwake && 'wakeLock' in navigator,
  }
}

export function RideControls({
  settings,
  change,
  sensors,
  live = false,
  awake,
  pushState,
  retry,
}: {
  settings: RideSettings
  change: (v: Partial<RideSettings>) => void
  sensors: SensorControl
  live?: boolean
  awake?: boolean
  pushState?: PushState
  retry?: () => void
}) {
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const [test, setTest] = useState<'idle' | 'pending' | 'scheduled' | 'sent'>('idle')
  const { voice, notifications, background, alertMode, keepAwake } = settings
  const canNotify = 'Notification' in window && window.isSecureContext
  const canPush = supportsPush()
  const sample = useVoice()
  useEffect(() => {
    if (test !== 'scheduled') return
    const handle = setTimeout(() => setTest('sent'), (testDelay + 4) * 1000)
    return () => clearTimeout(handle)
  }, [test])
  async function enableBackground() {
    setAsking(true)
    setProblem('')
    try {
      await subscription()
      change({ notifications: true, background: true })
    } catch (e) {
      change({ notifications: true, background: false })
      setProblem(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Alertes à distance indisponibles. Garde MyTEC ouvert.',
      )
    } finally {
      setAsking(false)
    }
  }
  async function toggleNotifications() {
    setProblem('')
    if (notifications) {
      change({ notifications: false, background: false })
      return
    }
    setAsking(true)
    const result = await notificationPermission()
    setAsking(false)
    if (result === 'granted') {
      if (canPush) await enableBackground()
      else change({ notifications: true })
    } else
      setProblem(
        result === 'denied'
          ? 'Notifications bloquées. Dans les paramètres du site et d’Android, autorise les notifications pour MyTEC ou Chrome.'
          : 'Autorisation non accordée. Le suivi à l’écran reste disponible.',
      )
  }
  async function testLock() {
    setProblem('')
    setTest('pending')
    try {
      await sendTest()
      setTest('scheduled')
    } catch (e) {
      setTest('idle')
      setProblem(
        e instanceof Error && e.name === 'Error' ? e.message : 'Impossible de programmer l’essai.',
      )
    }
  }
  return (
    <div className="rider-tools">
      <Switch label="Localisation hybride" icon={Smartphone} {...sensors} />
      {isAndroid() ? (
        <AndroidPermissions />
      ) : (
        <>
          <Switch
            label="Notifications"
            icon={notifications ? BellRing : Bell}
            active={notifications}
            disabled={asking || !canNotify}
            toggle={toggleNotifications}
            detail={
              !canNotify
                ? 'Indisponibles sur ce navigateur'
                : asking
                  ? 'En attente de ton autorisation…'
                  : !notifications
                    ? canPush
                      ? 'Pendant le trajet, même écran verrouillé.'
                      : 'Pendant que la page reste ouverte.'
                    : undefined
            }
          />
          {notifications && canPush && (
            <>
              <Switch
                label="Écran verrouillé"
                active={background}
                icon={LockKeyhole}
                disabled={asking}
                toggle={() => (background ? change({ background: false }) : void enableBackground())}
                detail={
                  background
                    ? 'Suivi par le serveur. Les passages sans signal TEC sont indiqués comme estimés.'
                    : 'Active les alertes quand MyTEC est en veille.'
                }
              />
              {background && (
                <div className="push-test">
                  {pushState === 'failed' || pushState === 'ended' ? (
                    <button className="soft-btn" onClick={retry} type="button">
                      <RotateCcw size={16} />
                      Relancer les alertes
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={testLock}
                      disabled={test === 'pending' || test === 'scheduled'}
                    >
                      <Send size={16} />
                      {test === 'pending'
                        ? 'Préparation…'
                        : test === 'scheduled'
                          ? 'Essai programmé'
                          : 'Tester écran verrouillé'}
                    </button>
                  )}
                  <p role="status">
                    {test === 'scheduled'
                      ? 'Verrouille ton écran maintenant. Une notification est prévue dans environ ' +
                        testDelay +
                        ' secondes.'
                      : test === 'sent'
                        ? 'Rien reçu ? Vérifie les notifications de MyTEC et de Chrome sur l’écran de verrouillage Android.'
                        : !live
                          ? 'Le test arrive après ' +
                            testDelay +
                            ' secondes. Pense à enregistrer tes réglages.'
                          : 'L’essai ne modifie pas ton trajet.'}
                  </p>
                </div>
              )}
            </>
          )}
        </>
      )}
      {problem && (
        <p className="note warning" role="status">
          {problem}
        </p>
      )}
      <Switch
        label="Annonces vocales"
        icon={Volume2}
        active={voice}
        disabled={!sample.available}
        detail={!sample.available ? 'Synthèse vocale indisponible sur cet appareil.' : undefined}
        toggle={() => change({ voice: !voice })}
      />
      {!live && sample.available && (
        <div className="push-test">
          <button
            type="button"
            className="soft-btn"
            onClick={() =>
              sample.speaking
                ? sample.stop()
                : sample.speak('Essai du guide vocal de MyTEC. Prochain arrêt, Palais.')
            }
          >
            {sample.speaking ? <Square size={15} /> : <Volume2 size={16} />}
            {sample.speaking ? 'Arrêter l’essai' : 'Tester la voix'}
          </button>
          <p role="status">
            {sample.error ||
              (sample.speaking
                ? (sample.voice ? 'Voix de ' + sample.voice + ' · ' : '') +
                  'Lecture de l’annonce de Palais…'
                : sample.finished
                  ? (sample.voice ? 'Essai terminé avec ' + sample.voice : 'Essai terminé') +
                    '. Si tu n’as rien entendu, vérifie le volume multimédia.'
                  : 'Pour écouter ton trajet, choisis une rame puis « Essai vocal ».')}
          </p>
        </div>
      )}
      {(isAndroid() || !live || notifications || voice) && (
        <div className="margin-picker">
          <span>Alertes</span>
          <ChoiceField<AlertMode>
            label="Alertes"
            icon={Bell}
            compact
            value={alertMode}
            onChange={(value) => change({ alertMode: value })}
            options={[
              { value: 'all', label: 'Chaque arrêt' },
              { value: 'arrival', label: 'Avant et à l’arrivée' },
            ]}
          />
        </div>
      )}
      {(isAndroid() || 'wakeLock' in navigator) && (
        <Switch
          label={awake ? 'Écran maintenu allumé' : 'Garder l’écran allumé'}
          icon={MonitorSmartphone}
          active={keepAwake}
          toggle={() => change({ keepAwake: !keepAwake })}
        />
      )}
    </div>
  )
}

function OfflineAccess() {
  const status = useOfflineState()
  if (status === 'unsupported') return null
  return (
    <section className="map-allowance offline-access" aria-live="polite">
      <strong>
        {status === 'ready' ? <CheckCircle2 size={16} /> : <Download size={16} />}Carte hors connexion
      </strong>
      {status === 'ready' ? (
        <span>Plan, horaires et chemins à pied autour des lignes disponibles sur cet appareil.</span>
      ) : status === 'pending' ? (
        <span>Préparation du plan et des chemins à pied…</span>
      ) : (
        <>
          <span>
            Enregistre les horaires, le plan et les rues proches des lignes pour tes prochains trajets.
          </span>
          <button type="button" className="soft-btn" onClick={() => prepareOffline(true)}>
            Préparer hors ligne · 3 Mo
          </button>
        </>
      )}
    </section>
  )
}

function MapAllowance() {
  const standard = useStandard()
  return (
    <div className="map-allowance">
      <strong>{standard ? 'Mapbox actif' : 'Carte locale active'}</strong>
      <span>Solde sur cet appareil · 24 h glissantes</span>
      <span>{remainingToday()}</span>
      <span>
        Le serveur applique aussi une limite commune. MyTEC garde le plan local si une limite est
        atteinte.
      </span>
    </div>
  )
}

const sections = ['Trajets', 'Carte', 'À bord'] as const
export function PreferencesModal({
  tt,
  initial,
  save,
  close,
  storageError,
}: {
  tt: Timetable
  initial: Preferences
  save: (v: Preferences) => void
  close: () => void
  storageError: boolean
}) {
  const [draft, setDraft] = useState(() => ({ ...initial, ...supportedRideSettings(initial) }))
  const [section, setSection] = useState<(typeof sections)[number]>('Trajets')
  const [reset, setReset] = useState(false)
  const modal = useModal(close)
  const content = useSlide<HTMLDivElement>(sections.indexOf(section))
  function change(patch: Partial<Preferences>) {
    setDraft((old) => preferencesFor(tt, { ...old, ...patch }))
    setReset(false)
  }
  const stations = Object.values(tt.data.stations)
    .filter((s) => !draft.homeLine || s.lines.includes(draft.homeLine))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  return (
    <Modal
      title="Paramètres"
      className="preferences-modal"
      icon={Settings2}
      control={modal}
      footer={
        <>
          <button
            type="button"
            className="soft-btn"
            onClick={() => {
              setDraft(preferencesFor(tt))
              setReset(true)
            }}
          >
            <RotateCcw size={15} />
            Réinitialiser
          </button>
          <button type="button" className="primary" onClick={() => modal.finish(() => save(draft))}>
            Enregistrer
          </button>
        </>
      }
    >
      <div className="time-modes preference-sections" role="group" aria-label="Rubriques des paramètres">
        {sections.map((name) => (
          <button
            type="button"
            key={name}
            onClick={() => setSection(name)}
            aria-pressed={section === name}
          >
            {name}
          </button>
        ))}
      </div>

      <div className="preference-content" ref={content}>
        {section === 'Trajets' && (
          <>
            {isAndroid() ? <AndroidVersion /> : <InstallButton />}
            <div className="preference-block">
              <h3>Ligne par défaut</h3>
              <Lines
                lines={tt.lines}
                value={draft.homeLine || undefined}
                onChange={(homeLine) => change({ homeLine: homeLine ?? '' })}
              />
            </div>
            <div className="preference-block">
              <h3>Station d’accueil</h3>
              <ChoiceField
                label="Station d’accueil"
                icon={MapPin}
                search="Rechercher une station"
                value={draft.homeStation}
                onChange={(homeStation) => change({ homeStation })}
                options={stations.map((s) => ({ value: s.id, label: s.name, detail: s.city }))}
              />
            </div>
            <div className="preference-block">
              <h3>Allure de marche</h3>
              <ChoiceField<WalkingPace>
                label="Allure de marche"
                icon={Footprints}
                options={paceOptions}
                value={draft.pace}
                onChange={(pace) => change({ pace })}
              />
              <MarginPicker margin={draft.margin} setMargin={(margin) => change({ margin })} />
              <Switch
                label="Boussole à pied"
                icon={Compass}
                active={draft.walkCompass}
                toggle={() => change({ walkCompass: !draft.walkCompass })}
                detail="En guidage GPS, orienter la vue et le plan selon la direction du téléphone."
              />
            </div>
          </>
        )}
        {section === 'Carte' && (
          <>
            <OfflineAccess />
            <Switch
              label="Mapbox au démarrage"
              icon={Layers3}
              active={draft.mapbox}
              detail="Carte 3D, adresses et marche. Désactive cette option pour économiser les données. Réactivation à la prochaine ouverture."
              toggle={() => change({ mapbox: !draft.mapbox })}
            />
            {draft.mapbox && <MapAllowance />}
            <Switch
              label="Noms des stations"
              icon={Eye}
              active={draft.stationLabels}
              detail="Le départ et l’arrivée restent visibles."
              toggle={() => change({ stationLabels: !draft.stationLabels })}
            />
            <Switch
              label="Mode souterrain"
              icon={Moon}
              active={draft.tunnelMode}
              detail="Assombrir la carte quand la rame entre dans un tunnel."
              toggle={() => change({ tunnelMode: !draft.tunnelMode })}
            />
            <Switch
              label="Réduire les animations"
              icon={Activity}
              active={draft.reduceMotion}
              detail="Interface, déplacements de carte et mouvements des rames."
              toggle={() => change({ reduceMotion: !draft.reduceMotion })}
            />
            <Switch
              label="Aperçu hors service"
              icon={TramFront}
              active={draft.autoPreview}
              detail="Afficher le prochain service à l’ouverture."
              toggle={() => change({ autoPreview: !draft.autoPreview })}
            />
          </>
        )}
        {section === 'À bord' && (
          <>
            <p className="preference-intro">
              {isAndroid()
                ? 'Démarre la marche ou le suivi à bord pour continuer écran verrouillé. La détection d’activité et les mesures des capteurs restent sur ce téléphone.'
                : 'En direct, touche « Suivre à bord » pour lancer tes alertes. Pour les recevoir écran verrouillé, le serveur utilise ta course et les arrêts, sans tes coordonnées GPS.'}
            </p>
            <RideControls
              settings={draft}
              change={change}
              sensors={{
                active: draft.sensors,
                toggle: () => change({ sensors: !draft.sensors }),
                detail: isAndroid()
                  ? 'Estimer ta progression avec les capteurs du téléphone quand le signal faiblit.'
                  : 'En cas de perte du signal, estimer ta progression sur les rails avec les capteurs de mouvement. MyTEC doit rester visible.',
              }}
            />
          </>
        )}
      </div>
      <p className="preferences-info" role="status">
        {reset
          ? 'Réglages d’origine sélectionnés. Enregistre pour les appliquer.'
          : storageError
            ? 'Stockage indisponible. Ces réglages ne dureront que le temps de cette session.'
            : isAndroid()
              ? 'Tes préférences restent sur ce téléphone.'
              : 'Tes préférences restent dans ce navigateur.'}
      </p>
    </Modal>
  )
}
