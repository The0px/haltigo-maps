import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  Clock3,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  Route,
  Smartphone,
  type LucideIcon,
} from 'lucide-react'
import { languageNames, languages, tr } from '../../shared/i18n'
import { android, isAndroid, useAndroid } from '../android'
import { chooseLanguage, useLanguage } from '../language'
import { locate, notificationPermission } from '../location'
import { cities, cityIds, cityName, homeFor, regions, regionName, type HomeCity } from '../regions'
import { greeting } from '../../shared/greeting'
import { NoticeLinks } from './RiderLinks'
import './welcome.css'

type Access = 'locate' | 'notify' | 'motion'
type AccessState = PermissionState | 'unavailable' | 'asking'
type PermissionChoice = { action: Access; icon: LucideIcon; title: string; description: string }

function permissionChoices(): PermissionChoice[] {
  const choices: PermissionChoice[] = [
    {
      action: 'locate',
      icon: LocateFixed,
      title: tr('Position'),
      description: tr('Trouver les arrêts proches et te guider pendant un trajet.'),
    },
    {
      action: 'notify',
      icon: Bell,
      title: tr('Notifications'),
      description: tr('Te prévenir à chaque arrêt ou juste avant de descendre.'),
    },
  ]
  if (isAndroid())
    choices.push({
      action: 'motion',
      icon: Smartphone,
      title: tr('Activité physique'),
      description: tr('Mieux distinguer la marche des déplacements à bord.'),
    })
  return choices
}
function Permissions({ accept }: { accept: () => void }) {
  const device = useAndroid()
  const [choices, setChoices] = useState<Partial<Record<Access, AccessState>>>({})
  const previous = useRef(device)
  const set = (action: Access, state: AccessState) => setChoices((c) => ({ ...c, [action]: state }))
  useEffect(() => {
    if (!device || previous.current === device) return
    previous.current = device
    setChoices((old) => {
      const next = { ...old }
      for (const action of ['locate', 'notify', 'motion'] as const) {
        if (device[action]) next[action] = 'granted'
        else if (old[action] === 'asking' || old[action] === 'granted') next[action] = 'denied'
      }
      return next
    })
  }, [device])
  useEffect(() => {
    if (isAndroid()) return
    let active = true
    if (!window.isSecureContext || !navigator.geolocation) set('locate', 'unavailable')
    if (!window.isSecureContext || !('Notification' in window)) set('notify', 'unavailable')
    else if (Notification.permission !== 'default') set('notify', Notification.permission)
    let grant: PermissionStatus | undefined
    const refresh = () => {
      if (active && grant && grant.state !== 'prompt') set('locate', grant.state)
    }
    if (window.isSecureContext && navigator.geolocation)
      void navigator.permissions
        ?.query({ name: 'geolocation' })
        .then((g) => {
          if (!active) return
          grant = g
          g.addEventListener('change', refresh)
          refresh()
        })
        .catch(() => {})
    return () => {
      active = false
      grant?.removeEventListener('change', refresh)
    }
  }, [])
  async function ask(action: Access) {
    set(action, 'asking')
    if (isAndroid()) {
      if (!android({ type: 'permission', permission: action })) set(action, 'unavailable')
      return
    }
    if (action === 'notify') {
      const v = await notificationPermission()
      if (v === 'granted') accept()
      set(action, v === 'unsupported' ? 'unavailable' : v === 'default' ? 'prompt' : v)
    } else if (action === 'locate') {
      try {
        await locate()
        set(action, 'granted')
      } catch {
        const state = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => undefined)
        set(action, state?.state ?? 'prompt')
      }
    }
  }
  return (
    <div className="welcome-access">
      {permissionChoices().map(({ action, title, description, icon: Icon }) => {
        const state = device?.[action] ? 'granted' : choices[action]
        return (
          <div className="welcome-permission" key={action}>
            <Icon size={21} />
            <div>
              <strong>{title}</strong>
              <p>{description}</p>
              {state === 'denied' && <small>{tr('Tu peux modifier ce choix dans les réglages.')}</small>}
            </div>
            <div role="status">
              {state === 'granted' ? (
                <span className="welcome-granted">
                  <Check size={16} /> {tr('Autorisé')}
                </span>
              ) : state === 'unavailable' ? (
                <span>{tr('Indisponible')}</span>
              ) : state === 'denied' && !device ? (
                <span>{tr('Refusé')}</span>
              ) : (
                <button
                  className="soft-btn"
                  disabled={state === 'asking'}
                  onClick={() =>
                    state === 'denied' && device
                      ? android({ type: action === 'notify' ? 'notifications' : 'settings' })
                      : void ask(action)
                  }
                >
                  {state === 'asking'
                    ? tr('En attente…')
                    : state === 'denied'
                      ? tr('Réglages')
                      : tr('Autoriser')}
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function QuickGuide() {
  const steps: [LucideIcon, string, string][] = [
    [
      Route,
      tr('Choisis tes transports'),
      tr('Touche un réseau ou un mode sur la carte. Touche-le à nouveau pour retirer le filtre.'),
    ],
    [
      Clock3,
      tr('Prépare ton arrivée'),
      tr('Indique ton départ et ta destination. Avec « Arriver avant », la marche finale est comprise.'),
    ],
    [
      MapPin,
      tr('Consulte les horaires'),
      tr(
        'Choisis un arrêt dans « Horaires » ou sur la carte. Touche un véhicule pour voir ses arrêts et ses horaires.',
      ),
    ],
    [
      Play,
      tr('Lance le suivi'),
      tr(
        'Choisis un départ puis démarre la marche ou le suivi à bord. Un aperçu permet de tester le trajet.',
      ),
    ],
  ]
  return (
    <div className="guide-body">
      <p>{tr('Haltigo réunit les trains, bus, trams et métros de Belgique sur une seule carte.')}</p>
      <ol className="welcome-guide">
        {steps.map(([Icon, title, description]) => (
          <li key={title}>
            <span>
              <Icon size={20} />
            </span>
            <div>
              <strong>{title}</strong>
              <p>{description}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Greeting({ selected }: { selected: boolean }) {
  const { language } = useLanguage()
  const [offset, advance] = useState(0)
  const [paused, pause] = useState(false)
  const [resumed, resume] = useState(false)
  const still = paused || (selected && !resumed)
  const index = (languages.indexOf(language) + (selected && !resumed ? 0 : offset)) % languages.length
  const word = greeting.words[index]
  const line = word.strokes[word.strokes.length - 1]
  return (
    <div className="welcome-writing" data-still={still || undefined}>
      <div
        key={word.code}
        lang={word.code}
        aria-hidden="true"
        className="welcome-word"
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget && !still) advance((n) => (n + 1) % languages.length)
        }}
        style={{ animationDuration: greeting.cycle + 'ms' }}
      >
        <svg viewBox="0 0 340 138" strokeLinecap="round" strokeLinejoin="round" fill="none">
          {word.strokes.map(({ points: p, start, end }, i) => (
            <path
              key={i}
              d={'M' + p[0] + ' ' + p[1] + 'C' + p.slice(2).join(' ')}
              stroke={i === word.strokes.length - 1 ? '#ffc51c' : 'currentColor'}
              strokeWidth="6.3"
              pathLength={1}
              style={{ animationDuration: end - start + 'ms', animationDelay: start + 'ms' }}
            />
          ))}
          <circle
            cx={line.points.at(-2)}
            cy={line.points.at(-1)}
            r="6"
            fill="white"
            stroke="currentColor"
            strokeWidth="4"
            style={{ animationDelay: line.end + 'ms' }}
          />
        </svg>
        <span>{word.prompt}</span>
      </div>
      <div className="welcome-prompts" aria-hidden="true">
        {greeting.words.map((w) => (
          <span lang={w.code} key={w.code}>
            {w.prompt}
          </span>
        ))}
      </div>
      <button
        type="button"
        className="welcome-pause"
        aria-label={still ? tr('Relancer l’animation') : tr('Mettre l’animation en pause')}
        onClick={() => {
          pause(!still)
          if (still) resume(true)
        }}
      >
        {still ? <Play size={16} /> : <Pause size={16} />}
      </button>
    </div>
  )
}

export function Welcome({ finish }: { finish: (city: HomeCity, notifications: boolean) => void }) {
  const { language } = useLanguage()
  const [step, go] = useState(0)
  const [picked, pick] = useState(0)
  const [selected, selectCity] = useState<HomeCity>()
  const [notifications, enable] = useState(false)
  const city = selected ?? homeFor(language)
  const area = cities[city].region
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    heading.current?.closest('.welcome-wrap')?.scrollTo(0, 0)
    const back = (e: KeyboardEvent) => {
      if (step > 0 && e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        go(step - 1)
      }
    }
    window.addEventListener('keydown', back)
    return () => window.removeEventListener('keydown', back)
  }, [step])
  const title = [
    tr('Choisis ta langue'),
    tr('Où ouvrir la carte ?'),
    tr('Tes autorisations'),
    tr('Bienvenue sur Haltigo Maps'),
  ][step]
  return (
    <main className="welcome-wrap">
      <section className="welcome" aria-labelledby="welcome-title">
        <header>
          <span>
            <img src="/haltigo.svg" alt="" width="34" height="34" />
            {tr('Haltigo Maps · Bêta')}
          </span>
          <div
            className="welcome-dots"
            role="progressbar"
            aria-valuenow={step + 1}
            aria-valuemax={4}
            aria-valuemin={1}
            aria-label={tr('Première ouverture')}
          >
            {[0, 1, 2, 3].map((i) => (
              <i key={i} data-active={step >= i || undefined} />
            ))}
          </div>
        </header>
        <div className="welcome-step" key={step}>
          <h1
            className={step === 0 ? 'welcome-sr-title' : undefined}
            id="welcome-title"
            tabIndex={-1}
            ref={heading}
          >
            {title}
          </h1>
          {step === 0 && (
            <>
              <Greeting key={picked} selected={picked > 0} />
              <div className="welcome-select">
                {languages.map((lang) => (
                  <button
                    type="button"
                    lang={lang}
                    key={lang}
                    aria-pressed={lang === language}
                    onClick={() => {
                      pick((n) => n + 1)
                      chooseLanguage(lang)
                    }}
                  >
                    <span>{lang.toUpperCase()}</span>
                    {languageNames[lang]}
                    {language === lang && <Check size={21} />}
                  </button>
                ))}
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <p>
                {tr(
                  'Choisis une région et ta ville de départ habituelle. Tu pourras toujours explorer toute la Belgique.',
                )}
              </p>
              <div className="welcome-regions" role="group" aria-label={tr('Région')}>
                {regions.map((region) => (
                  <button
                    key={region}
                    aria-pressed={area === region}
                    onClick={() => selectCity(homeFor(language, region))}
                  >
                    {regionName(region)}
                  </button>
                ))}
              </div>
              <h2>{tr('Ville à l’ouverture')}</h2>
              <div className="welcome-cities" role="group" aria-label={tr('Ville à l’ouverture')}>
                {cityIds
                  .filter((id) => cities[id].region === area)
                  .map((id) => (
                    <button key={id} aria-pressed={city === id} onClick={() => selectCity(id)}>
                      {id === city && <Check size={16} />}
                      {cityName(id)}
                    </button>
                  ))}
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <p>
                {tr(
                  'Ces accès sont facultatifs. Sans eux, tu peux chercher un trajet et consulter les horaires.',
                )}
              </p>
              <NoticeLinks />
              <Permissions accept={() => enable(true)} />
            </>
          )}
          {step === 3 && <QuickGuide />}
        </div>
        <footer>
          {step > 0 && (
            <button className="soft-btn" onClick={() => go(step - 1)} aria-label={tr('Retour')}>
              <ArrowLeft size={20} />
            </button>
          )}
          <button
            className="primary"
            onClick={() => {
              if (step === 0) chooseLanguage(language)
              if (step === 3) finish(city, notifications)
              else go(step + 1)
            }}
          >
            {step === 3 ? tr('Ouvrir la carte à {0}', cityName(city)) : tr('Continuer')}
            <ArrowRight size={19} />
          </button>
        </footer>
      </section>
    </main>
  )
}
