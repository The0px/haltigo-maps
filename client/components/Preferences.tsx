import { useState } from 'react'
import {
  Activity,
  Bell,
  BellRing,
  Box,
  Clock3,
  Eye,
  Footprints,
  Map,
  MapPin,
  MonitorSmartphone,
  RotateCcw,
  Settings2,
  TramFront,
  Volume2,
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
import { Lines } from './Common'
import { useSlide } from '../motion'
import { Modal, useModal } from './Modal'
import { ChoiceField } from './ChoiceField'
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
  return {
    alertMode: p.alertMode,
    notifications: p.notifications && 'Notification' in window && Notification.permission === 'granted',
    voice: p.voice && 'speechSynthesis' in window,
    keepAwake: p.keepAwake && 'wakeLock' in navigator,
  }
}

export function RideControls({
  settings,
  change,
  live = false,
  awake,
}: {
  settings: RideSettings
  change: (v: Partial<RideSettings>) => void
  live?: boolean
  awake?: boolean
}) {
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState(false)
  const { voice, notifications, alertMode, keepAwake } = settings
  const canNotify = 'Notification' in window && window.isSecureContext
  async function toggleNotifications() {
    setProblem('')
    if (notifications) {
      change({ notifications: false })
      return
    }
    setAsking(true)
    const result = await notificationPermission()
    setAsking(false)
    if (result === 'granted') change({ notifications: true })
    else
      setProblem(
        result === 'denied'
          ? 'Notifications bloquées par ton navigateur. Les alertes à l’écran restent disponibles.'
          : 'Les notifications ne sont pas disponibles ici. Le suivi à l’écran reste actif.',
      )
  }
  return (
    <div className="rider-tools">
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
              : !live && !notifications && Notification.permission !== 'granted'
                ? 'Nécessite ton autorisation dans le navigateur.'
                : undefined
        }
      />
      {problem && (
        <p className="note warning" role="status">
          {problem}
        </p>
      )}
      {'speechSynthesis' in window && (
        <Switch
          label="Annonces vocales"
          icon={Volume2}
          active={voice}
          toggle={() => {
            if (live && voice) window.speechSynthesis.cancel()
            change({ voice: !voice })
          }}
        />
      )}
      {(!live || notifications || voice) && (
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
      {'wakeLock' in navigator && (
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
            </div>
          </>
        )}
        {section === 'Carte' && (
          <>
            <div className="preference-block">
              <h3>Vue de la carte</h3>
              <div className="view-options" role="group" aria-label="Vue de la carte">
                <button
                  type="button"
                  aria-pressed={!draft.threeD}
                  onClick={() => change({ threeD: false })}
                >
                  <Map size={19} />
                  2D
                </button>
                <button
                  type="button"
                  aria-pressed={draft.threeD}
                  onClick={() => change({ threeD: true })}
                >
                  <Box size={19} />
                  3D
                </button>
              </div>
            </div>
            <Switch
              label="Noms des stations"
              icon={Eye}
              active={draft.stationLabels}
              detail="Le départ et l’arrivée restent visibles."
              toggle={() => change({ stationLabels: !draft.stationLabels })}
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
              Ces réglages s’appliquent aux prochains trajets en direct. Tu peux aussi les modifier
              pendant le suivi.
            </p>
            <RideControls settings={draft} change={change} />
          </>
        )}
      </div>
      <p className="preferences-info" role="status">
        {reset
          ? 'Réglages d’origine sélectionnés. Enregistre pour les appliquer.'
          : storageError
            ? 'Stockage indisponible. Ces réglages ne dureront que le temps de cette session.'
            : 'Tes préférences restent dans ce navigateur.'}
      </p>
    </Modal>
  )
}
