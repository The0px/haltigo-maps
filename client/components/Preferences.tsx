import { cities, cityIds, cityName, regionName, type HomeCity } from '../regions'
import { HelpAndSupport } from './RiderLinks'
import { QuickGuide } from './Welcome'
import { operators, type Operator } from '../../shared/transit'
import { operatorLabel } from '../transit/common'
import { chooseLanguage, useLanguage } from '../language'
import { languages, languageNames, locale, type LanguageSetting, tr } from '../../shared/i18n'
import { useEffect, useState } from 'react'
import {
  Activity,
  CircleHelp,
  Download,
  CheckCircle2,
  Bell,
  BellRing,
  Clock3,
  Compass,
  Eye,
  Footprints,
  MapPin,
  Languages,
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
      <span>{tr('Marge avant le départ')}</span>
      <ChoiceField
        compact
        icon={Clock3}
        label={tr('Marge avant le départ')}
        value={margin}
        onChange={setMargin}
        options={margins.map((n) => ({ value: n, label: n ? duration(n) : tr('Aucune') }))}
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
          : tr('Alertes à distance indisponibles. Garde Haltigo Maps ouvert.'),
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
          ? tr(
              'Notifications bloquées. Dans les paramètres du site et d’Android, autorise les notifications pour Haltigo Maps ou Chrome.',
            )
          : tr('Autorisation non accordée. Le suivi à l’écran reste disponible.'),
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
        e instanceof Error && e.name === 'Error' ? e.message : tr('Impossible de programmer l’essai.'),
      )
    }
  }
  return (
    <div className="rider-tools">
      <Switch label={tr('Localisation hybride')} icon={Smartphone} {...sensors} />
      {isAndroid() ? (
        <AndroidPermissions />
      ) : (
        <>
          <Switch
            label={tr('Notifications')}
            icon={notifications ? BellRing : Bell}
            active={notifications}
            disabled={asking || !canNotify}
            toggle={toggleNotifications}
            detail={
              !canNotify
                ? tr('Indisponibles sur ce navigateur')
                : asking
                  ? tr('En attente de ton autorisation…')
                  : !notifications
                    ? canPush
                      ? tr('Pendant le trajet, même écran verrouillé.')
                      : tr('Pendant que la page reste ouverte.')
                    : undefined
            }
          />
          {notifications && canPush && (
            <>
              <Switch
                label={tr('Écran verrouillé')}
                active={background}
                icon={LockKeyhole}
                disabled={asking}
                toggle={() => (background ? change({ background: false }) : void enableBackground())}
                detail={
                  background
                    ? tr(
                        'Suivi par le serveur. Les passages sans signal TEC sont indiqués comme estimés.',
                      )
                    : tr('Active les alertes quand Haltigo Maps est en veille.')
                }
              />
              {background && (
                <div className="push-test">
                  {pushState === 'failed' || pushState === 'ended' ? (
                    <button className="soft-btn" onClick={retry} type="button">
                      <RotateCcw size={16} />
                      {tr('Relancer les alertes')}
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
                        ? tr('Préparation…')
                        : test === 'scheduled'
                          ? tr('Essai programmé')
                          : tr('Tester écran verrouillé')}
                    </button>
                  )}
                  <p role="status">
                    {test === 'scheduled'
                      ? tr('Verrouille ton écran maintenant. Une notification est prévue dans environ') +
                        ' ' +
                        testDelay +
                        ' secondes.'
                      : test === 'sent'
                        ? tr(
                            'Rien reçu ? Vérifie les notifications de Haltigo Maps et de Chrome sur l’écran de verrouillage Android.',
                          )
                        : !live
                          ? tr('Le test arrive après') +
                            ' ' +
                            testDelay +
                            (' ' + tr('secondes. Pense à enregistrer tes réglages.'))
                          : tr('L’essai ne modifie pas ton trajet.')}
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
        label={tr('Annonces vocales')}
        icon={Volume2}
        active={voice}
        disabled={!sample.available}
        detail={!sample.available ? tr('Synthèse vocale indisponible sur cet appareil.') : undefined}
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
                : sample.speak(tr('Essai du guide vocal. Prochain arrêt, Palais.'))
            }
          >
            {sample.speaking ? <Square size={15} /> : <Volume2 size={16} />}
            {sample.speaking ? tr('Arrêter l’essai') : tr('Tester la voix')}
          </button>
          <p role="status">
            {sample.error ||
              (sample.speaking
                ? (sample.voice ? tr('Voix de') + ' ' + sample.voice + ' · ' : '') +
                  tr('Lecture de l’annonce de Palais…')
                : sample.finished
                  ? (sample.voice
                      ? tr('Essai terminé avec') + ' ' + sample.voice
                      : tr('Essai terminé')) +
                    tr('. Si tu n’as rien entendu, vérifie le volume multimédia.')
                  : tr('Pour écouter ton trajet, choisis une rame puis « Essai vocal ».'))}
          </p>
        </div>
      )}
      {(isAndroid() || !live || notifications || voice) && (
        <div className="margin-picker">
          <span>{tr('Alertes')}</span>
          <ChoiceField<AlertMode>
            label={tr('Alertes')}
            icon={Bell}
            compact
            value={alertMode}
            onChange={(value) => change({ alertMode: value })}
            options={[
              { value: 'all', label: tr('Chaque arrêt') },
              { value: 'arrival', label: tr('Avant et à l’arrivée') },
            ]}
          />
        </div>
      )}
      {(isAndroid() || 'wakeLock' in navigator) && (
        <Switch
          label={awake ? tr('Écran maintenu allumé') : tr('Garder l’écran allumé')}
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
        {status === 'ready' ? <CheckCircle2 size={16} /> : <Download size={16} />}
        {tr('Carte hors connexion')}
      </strong>
      {status === 'ready' ? (
        <span>
          {tr(
            'Les horaires du métro de Charleroi et les rues proches des stations sont disponibles hors connexion.',
          )}
        </span>
      ) : status === 'pending' ? (
        <span>{tr('Préparation du plan et des chemins à pied…')}</span>
      ) : (
        <>
          <span>{tr('Enregistre le métro de Charleroi et les rues autour des stations.')}</span>
          <button type="button" className="soft-btn" onClick={() => prepareOffline(true)}>
            {tr('Enregistrer la carte de Charleroi')}
          </button>
        </>
      )}
    </section>
  )
}

function LanguagePicker() {
  const { preference, device } = useLanguage()
  return (
    <div className="preference-block language-picker">
      <h3>{tr('Langue')}</h3>
      <ChoiceField<LanguageSetting>
        icon={Languages}
        label={tr('Langue de l’application')}
        value={preference}
        options={[
          { value: 'auto', label: tr('Langue de l’appareil') + ' · ' + languageNames[device] },
          ...languages.map((value) => ({ value, label: languageNames[value] })),
        ]}
        onChange={chooseLanguage}
      />
    </div>
  )
}

const sections = ['Trajets', 'Carte', 'À bord'] as const
function GuideDialog({ close }: { close: () => void }) {
  const control = useModal(close)
  return (
    <Modal title={tr('Comment ça marche ?')} icon={CircleHelp} control={control}>
      <QuickGuide />
    </Modal>
  )
}

export function PreferencesModal({
  tt,
  regional = false,
  initial,
  save,
  close,
  storageError,
}: {
  tt: Timetable
  regional?: boolean
  initial: Preferences
  save: (v: Preferences) => void
  close: () => void
  storageError: boolean
}) {
  const [draft, setDraft] = useState(() => ({ ...initial, ...supportedRideSettings(initial) }))
  const [section, setSection] = useState<(typeof sections)[number]>('Trajets')
  const [reset, setReset] = useState(false)
  const [guide, showGuide] = useState(false)
  const modal = useModal(close)
  const content = useSlide<HTMLDivElement>(sections.indexOf(section))
  function change(patch: Partial<Preferences>) {
    setDraft((old) => preferencesFor(tt, { ...old, ...patch }))
    setReset(false)
  }
  const stations = Object.values(tt.data.stations)
    .filter((s) => !draft.homeLine || s.lines.includes(draft.homeLine))
    .sort((a, b) => a.name.localeCompare(b.name, locale()))
  return (
    <Modal
      title={tr('Paramètres') + ' · ' + tr('Bêta')}
      className="preferences-modal"
      icon={Settings2}
      control={modal}
      footer={
        <>
          <button
            type="button"
            className="soft-btn"
            onClick={() => {
              setDraft(preferencesFor(tt, { homeCity: initial.homeCity }))
              setReset(true)
            }}
          >
            <RotateCcw size={15} />
            {tr('Réinitialiser')}
          </button>
          <button type="button" className="primary" onClick={() => modal.finish(() => save(draft))}>
            {tr('Enregistrer')}
          </button>
        </>
      }
    >
      <div
        className="time-modes preference-sections"
        role="group"
        aria-label={tr('Rubriques des paramètres')}
      >
        {sections.map((name) => (
          <button
            type="button"
            key={name}
            onClick={() => setSection(name)}
            aria-pressed={section === name}
          >
            {tr(name)}
          </button>
        ))}
      </div>

      <div className="preference-content" ref={content}>
        {section === 'Trajets' && (
          <>
            <LanguagePicker />
            <div className="preference-block">
              <h3>{tr('Ville à l’ouverture')}</h3>
              <ChoiceField<HomeCity>
                label={tr('Ville à l’ouverture')}
                icon={MapPin}
                search={tr('Rechercher une ville')}
                options={cityIds.map((value) => ({
                  value,
                  label: cityName(value),
                  group: regionName(cities[value].region),
                }))}
                value={draft.homeCity ?? 'charleroi'}
                onChange={(value) => change({ homeCity: value, homeOperator: undefined })}
              />
            </div>
            <button type="button" className="soft-btn guide-help" onClick={() => showGuide(true)}>
              <CircleHelp size={17} />
              {tr('Comment ça marche ?')}
            </button>
            {guide && <GuideDialog close={() => showGuide(false)} />}
            {isAndroid() ? <AndroidVersion /> : <InstallButton />}
            {regional ? (
              <div className="preference-block">
                <h3>{tr('Réseau à l’ouverture')}</h3>
                <ChoiceField<Operator | ''>
                  label={tr('Réseau à l’ouverture')}
                  icon={Layers3}
                  options={[
                    { value: '', label: tr('Tous les réseaux') },
                    ...operators.map((value) => ({ value, label: operatorLabel(value) })),
                  ]}
                  value={draft.homeOperator ?? ''}
                  onChange={(value) => change({ homeOperator: value || undefined })}
                />
              </div>
            ) : (
              <>
                <div className="preference-block">
                  <h3>
                    {tr('Métro de Charleroi')} · {tr('Ligne par défaut')}
                  </h3>
                  <Lines
                    lines={tt.lines}
                    value={draft.homeLine || undefined}
                    onChange={(homeLine) => change({ homeLine: homeLine ?? '' })}
                  />
                </div>
                <div className="preference-block">
                  <h3>{tr('Station d’accueil')}</h3>
                  <ChoiceField
                    label={tr('Station d’accueil')}
                    icon={MapPin}
                    search={tr('Rechercher une station')}
                    value={draft.homeStation}
                    onChange={(homeStation) => change({ homeStation })}
                    options={stations.map((s) => ({ value: s.id, label: s.name, detail: s.city }))}
                  />
                </div>
              </>
            )}
            <div className="preference-block">
              <h3>{tr('Allure de marche')}</h3>
              <ChoiceField<WalkingPace>
                label={tr('Allure de marche')}
                icon={Footprints}
                options={paceOptions()}
                value={draft.pace}
                onChange={(pace) => change({ pace })}
              />
              <MarginPicker margin={draft.margin} setMargin={(margin) => change({ margin })} />
              <Switch
                label={tr('Boussole à pied')}
                icon={Compass}
                active={draft.walkCompass}
                toggle={() => change({ walkCompass: !draft.walkCompass })}
                detail={tr(
                  'En guidage GPS, orienter la vue et le plan selon la direction du téléphone.',
                )}
              />
            </div>
            <HelpAndSupport />
          </>
        )}
        {section === 'Carte' && (
          <>
            <OfflineAccess />
            <Switch
              label={tr('Carte détaillée en ligne')}
              icon={Layers3}
              active={draft.googleMaps}
              detail={tr(
                'Carte 3D, adresses et marche. Désactive cette option pour économiser les données. Réactivation à la prochaine ouverture.',
              )}
              toggle={() => change({ googleMaps: !draft.googleMaps })}
            />
            <Switch
              label={tr(regional ? 'Noms des arrêts' : 'Noms des stations')}
              icon={Eye}
              active={draft.stationLabels}
              detail={tr('Le départ et l’arrivée restent visibles.')}
              toggle={() => change({ stationLabels: !draft.stationLabels })}
            />
            {!regional && (
              <Switch
                label={tr('Mode souterrain')}
                icon={Moon}
                active={draft.tunnelMode}
                detail={tr('La carte s’assombrit dans les tunnels.')}
                toggle={() => change({ tunnelMode: !draft.tunnelMode })}
              />
            )}
            <Switch
              label={tr('Réduire les animations')}
              icon={Activity}
              active={draft.reduceMotion}
              detail={tr('Interface, déplacements de carte et mouvements des rames.')}
              toggle={() => change({ reduceMotion: !draft.reduceMotion })}
            />
            {!regional && (
              <Switch
                label={tr('Aperçu hors service')}
                icon={TramFront}
                active={draft.autoPreview}
                detail={tr('Afficher le prochain service à l’ouverture.')}
                toggle={() => change({ autoPreview: !draft.autoPreview })}
              />
            )}
          </>
        )}
        {section === 'À bord' && (
          <>
            <p className="preference-intro">
              {regional
                ? tr(
                    isAndroid()
                      ? 'Dans ta course, choisis « Suivre ma course » puis vérifie où tu descends. À chaque correspondance, démarre le suivi du véhicule suivant.'
                      : 'Sur le site, les alertes à bord sont disponibles pour le métro de Charleroi. Avec l’application Android, tu peux suivre une course sur les quatre réseaux.',
                  )
                : isAndroid()
                  ? tr(
                      'Démarre la marche ou le suivi à bord pour continuer écran verrouillé. La détection d’activité et les mesures des capteurs restent sur ce téléphone.',
                    )
                  : tr(
                      'En direct, touche « Suivre à bord » pour lancer tes alertes. Pour les recevoir écran verrouillé, le serveur utilise ta course et les arrêts, sans tes coordonnées GPS.',
                    )}
            </p>
            <RideControls
              settings={draft}
              change={change}
              sensors={{
                active: draft.sensors,
                toggle: () => change({ sensors: !draft.sensors }),
                detail: isAndroid()
                  ? tr('Estimer ta progression avec les capteurs du téléphone quand le signal faiblit.')
                  : tr(
                      'En cas de perte du signal, estimer ta progression sur les rails avec les capteurs de mouvement. Haltigo Maps doit rester visible.',
                    ),
              }}
            />
          </>
        )}
      </div>
      <p className="preferences-info" role="status">
        {reset
          ? tr('Réglages d’origine sélectionnés. Enregistre pour les appliquer.')
          : storageError
            ? tr('Stockage indisponible. Ces réglages ne dureront que le temps de cette session.')
            : isAndroid()
              ? tr('Tes préférences restent sur ce téléphone.')
              : tr('Tes préférences restent dans ce navigateur.')}
      </p>
    </Modal>
  )
}
