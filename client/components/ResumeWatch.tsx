import { tr } from '../../shared/i18n'
import { useEffect, useState } from 'react'
import { BellRing, X } from 'lucide-react'
import { savedWatch, stopWatch, type SavedWatch } from '../push'
import { resolveRide } from '../../shared/notifications'
import type { Ride } from '../../shared/journey'
import type { Timetable } from '../../shared/metro'

export function ResumeWatch({
  tt,
  resume,
}: {
  tt: Timetable
  resume: (ride: Ride, watch: SavedWatch) => void
}) {
  const [watch, setWatch] = useState<SavedWatch>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let disposed = false
    async function check() {
      if (document.hidden) return
      try {
        const result = await savedWatch()
        if (!disposed) {
          setWatch(result)
          setError(false)
        }
      } catch {
        // Keep the last known state until the phone can reach Haltigo Maps again.
      }
    }
    void check()
    const timer = setInterval(check, 30000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    return () => {
      disposed = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [])
  if (error)
    return (
      <p className="hint" role="status">
        {tr('Arrêt des alertes en attente de connexion.')}
      </p>
    )
  if (!watch) return null
  const ride = resolveRide(tt, watch.info.ride)
  return (
    <div className="resume-watch">
      <button
        type="button"
        className="resume-link"
        disabled={!ride}
        onClick={() => ride && resume(ride, watch)}
      >
        <BellRing size={18} />
        {ride
          ? tr('Reprendre ·') + ' ' + ride.run.line + ' ' + tr('vers') + ' ' + ride.to.station.name
          : tr('Alertes en cours')}
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={tr('Arrêter les alertes en cours')}
        onClick={async () => {
          setWatch(undefined)
          if (!(await stopWatch(watch.id))) setError(true)
        }}
      >
        <X size={18} />
      </button>
    </div>
  )
}
