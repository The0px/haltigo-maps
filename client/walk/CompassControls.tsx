import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Compass, Navigation2, RotateCcw, Smartphone } from 'lucide-react'
import { turnAngle } from '../../shared/geo'
import { pathAlignment, watchCompass, type Alignment, type CompassReading } from './compass'

type CompassAccess = { requestPermission?: (absolute?: boolean) => Promise<string> }

export function useWalkCompass(live: boolean, preferred: boolean, ready: boolean, reduced: boolean) {
  const api: CompassAccess | undefined = window.isSecureContext
    ? (window.DeviceOrientationEvent as CompassAccess | undefined)
    : undefined
  const touch = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches
  const [choice, select] = useState<boolean>()
  const [access, setAccess] = useState<'initial' | 'asking' | 'denied' | 'granted'>('initial')
  const [attempt, retry] = useState(0)
  const [reading, setReading] = useState<CompassReading>({ status: 'waiting' })
  // No sensor access in a preview unless the rider explicitly requests it.
  const selected = choice ?? (live && preferred && touch && !!api)
  const needsTap = !!api?.requestPermission && access !== 'granted'
  const listen = selected && !!api && !needsTap && ready
  useEffect(() => {
    if (!listen) {
      setReading({ status: 'waiting' })
      return
    }
    return watchCompass(setReading, reduced)
  }, [listen, attempt, reduced])
  const status = !selected
    ? 'off'
    : !api
      ? 'unsupported'
      : needsTap
        ? access === 'initial'
          ? 'permission'
          : access
        : !ready
          ? 'paused'
          : reading.status
  const pressed = (listen && status !== 'unavailable') || status === 'paused'
  async function toggle() {
    if (status === 'asking') return
    if (pressed || status === 'unsupported') {
      select(false)
      return
    }
    select(true)
    if (api?.requestPermission && needsTap) {
      setAccess('asking')
      try {
        const permission = await api.requestPermission(true)
        setAccess(permission === 'granted' ? 'granted' : 'denied')
      } catch {
        setAccess('denied')
      }
    } else retry((n) => n + 1)
  }
  return {
    visible: !!api || touch,
    status,
    pressed,
    motion: listen ? reading.motion : undefined,
    toggle: () => void toggle(),
  }
}
type Control = ReturnType<typeof useWalkCompass>

export function CompassButton({ compass }: { compass: Control }) {
  if (!compass.visible) return null
  const { status, motion, pressed, toggle } = compass
  const retry = status === 'unavailable' || status === 'denied'
  const label = pressed
    ? 'Désactiver la boussole'
    : retry
      ? 'Réessayer la boussole'
      : status === 'unsupported'
        ? 'Fermer le message de la boussole'
        : 'Activer la boussole'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={status === 'asking'}
      onClick={toggle}
    >
      {motion ? (
        <svg className="walking-compass" viewBox="0 0 32 32" width={32} height={32} aria-hidden="true">
          <circle cx="16" cy="16" r="15" fill="white" />
          <g transform={'rotate(' + -motion.to + ' 16 16)'}>
            <path d="M16 3 21 16H11Z" fill="#db3543" />
            <path d="M16 29 21 16H11Z" fill="#243d64" />
            <circle cx="16" cy="16" r="2" fill="white" />
          </g>
        </svg>
      ) : retry ? (
        <RotateCcw size={21} />
      ) : (
        <Compass size={23} />
      )}
    </button>
  )
}

const hints: Record<Alignment, string> = {
  ahead: 'devant toi',
  left: 'à gauche',
  right: 'à droite',
  behind: 'derrière toi',
}
const labels = {
  waiting: 'Recherche du nord…',
  weak: 'Cap incertain · Vue sur le trajet',
  unavailable: 'Aucun cap reçu · Vue sur le trajet',
  unsupported: 'Boussole indisponible sur cet appareil',
  denied: 'Accès refusé · Vue sur le trajet',
  asking: 'Autorisation en attente…',
  permission: 'Autoriser la boussole',
}

export function CompassGuide({
  compass,
  route,
  free,
  entrance,
}: {
  compass: Control
  route: number
  free: boolean
  entrance: boolean
}) {
  const { motion, status } = compass
  const previous = useRef<Alignment>(undefined)
  const angle = motion ? turnAngle(motion.to, route) : 0
  const hint = pathAlignment(angle, previous.current)
  useLayoutEffect(() => {
    previous.current = motion ? hint : undefined
  }, [hint, motion])
  if (motion)
    return (
      <div className="walking-orientation" data-aligned={(hint === 'ahead' && !free) || undefined}>
        {free ? (
          <Smartphone size={17} />
        ) : (
          <span className="walking-bearing">
            <Navigation2
              size={17}
              aria-hidden
              fill="currentColor"
              style={{ transform: 'rotate(' + angle + 'deg)' }}
            />
          </span>
        )}
        <span role="status">
          {free ? 'Vue libre' : (entrance ? 'Entrée ' : 'Chemin ') + hints[hint]}
        </span>
        <span className="walking-sensor">Boussole</span>
      </div>
    )
  if (!(status in labels)) return null
  if (status === 'permission')
    return (
      <button type="button" className="walking-orientation" onClick={compass.toggle}>
        <Compass size={19} />
        {labels.permission}
      </button>
    )
  return (
    <div className="walking-orientation" role="status">
      <Compass size={17} />
      {labels[status as keyof typeof labels]}
    </div>
  )
}
