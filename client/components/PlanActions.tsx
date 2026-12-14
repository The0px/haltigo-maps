import { CalendarClock, CornerUpRight, LocateFixed, MapPin } from 'lucide-react'
import { tr } from '../../shared/i18n'

type ActionProps = {
  plan: () => void
  schedule?: () => void
  nearby?: boolean
  dock?: boolean
  station?: string
}
export function PlanActions({ plan, schedule, nearby, dock, station }: ActionProps) {
  const Icon = nearby ? MapPin : CornerUpRight
  return (
    <div className={dock ? 'dock-actions' : 'plan-actions'}>
      <button className="primary" type="button" onClick={plan}>
        <Icon size={dock ? 21 : 19} strokeWidth={2.5} />
        {tr(nearby ? 'Trouver ma station' : dock ? 'Itinéraire' : 'Calculer l’itinéraire')}
      </button>
      {schedule && (
        <button
          type="button"
          className="soft-btn"
          onClick={schedule}
          aria-description={station && tr('Départs de') + ' ' + station}
        >
          <CalendarClock size={dock ? 20 : 17} />
          {tr('Horaires')}
        </button>
      )}
    </div>
  )
}

export function UsePosition({ locate, disabled }: { locate: () => void; disabled?: boolean }) {
  return (
    <button
      aria-label={tr('Utiliser ma position comme départ')}
      disabled={disabled}
      className="clear-input gps-quick"
      type="button"
      onClick={locate}
    >
      <LocateFixed size={16} />
      {tr('Ma position')}
    </button>
  )
}
