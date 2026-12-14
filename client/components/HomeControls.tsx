import type { ComponentProps, ReactNode } from 'react'
import { Bell, Info, MapPin, Settings, Star } from 'lucide-react'
import { tr } from '../../shared/i18n'
import { TimeChip } from './Common'

export function HomeIdentity({
  region,
  reset,
  saved,
  favorites,
  settings,
  updating,
  expanded,
}: {
  region: string
  reset: () => void
  saved: boolean
  favorites: () => void
  settings: () => void
  updating: boolean
  expanded: boolean
}) {
  return (
    <div className="identity">
      <button className="wordmark" onClick={reset} title={tr('Réinitialiser la carte')}>
        <img src="/haltigo.svg" alt="" width="38" />
        <span className="brand-name">
          <strong>
            Haltigo <span>Maps</span>
          </strong>
          <span className="city">
            <MapPin size={12} />
            {region}
          </span>
        </span>
      </button>
      <button className="icon-btn saved" aria-label={tr('Mes favoris')} onClick={favorites}>
        <Star fill={saved ? 'var(--yellow)' : 'none'} size={21} />
      </button>
      <button
        className="icon-btn settings-trigger"
        type="button"
        aria-label={updating ? tr('Paramètres, mise à jour disponible') : tr('Paramètres')}
        title={tr('Paramètres')}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        onClick={settings}
      >
        <Settings size={20} />
        {updating && <i aria-hidden="true" />}
      </button>
    </div>
  )
}

export function TopControls({
  time,
  alerts,
  traffic,
}: {
  time: ComponentProps<typeof TimeChip>
  alerts: boolean
  traffic?: () => void
}) {
  return (
    <div data-map-surface="" className="top-controls">
      <TimeChip {...time} />
      {traffic && (
        <button className="alerts-trigger" aria-label={tr('Perturbations')} onClick={traffic}>
          <Bell size={21} />
          {alerts && <i />}
        </button>
      )}
    </div>
  )
}

export function SourceLink({ children, open }: { children: ReactNode; open: () => void }) {
  return (
    <button
      data-map-surface=""
      className="data-link"
      aria-label={tr('Sources et confidentialité')}
      onClick={open}
    >
      <Info size={13} />
      {children}
    </button>
  )
}
