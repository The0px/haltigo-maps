import { useEffect, useState } from 'react'
import { hasAlignment } from '../../shared/routeShape'
import type { TripResult } from '../../shared/transit'
import { underground, type Rail } from '../map/railNetwork'
import type { tunnelProfile } from '../../shared/tunnelProfile'

type Survey = {
  path: TripResult['path']
  profile: ReturnType<typeof tunnelProfile>
}

// The national tunnel survey is only needed when following a service.
// Loading it must never delay opening the timetable or the ordinary map.
export function useTunnel(trip: TripResult | undefined, offset: number | undefined, rail?: Rail) {
  const [survey, save] = useState<Survey>()
  useEffect(() => {
    if (rail || !trip || !hasAlignment(trip)) {
      save(undefined)
      return
    }
    let current = true
    void import('../../shared/tunnelProfile')
      .then(({ tunnelProfile }) => {
        if (current) save({ path: trip.path, profile: tunnelProfile(trip) })
      })
      .catch(() => {
        /* Keep the ordinary map available offline. */
      })
    return () => {
      current = false
    }
  }, [trip?.path, trip?.schematic, trip?.line.mode, rail])
  if (rail && trip && offset != null && underground(rail, offset)) return rail
  if (survey && trip?.path === survey.path && offset != null && Number.isFinite(offset))
    return survey.profile.section(offset)
}
