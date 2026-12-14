import { useState } from 'react'
import { Smartphone } from 'lucide-react'
import { stepText, type Ride } from '../../shared/journey'
import type { Walk } from '../../shared/types'
import { walkCourse } from '../../shared/walking'

declare global {
  interface Window {
    MyTECAndroid?: { postMessage: (message: string) => void }
  }
}

export function androidAvailable() {
  return (
    typeof window !== 'undefined' &&
    window.location.origin === 'https://mytec.nxtaigen.com' &&
    typeof window.MyTECAndroid?.postMessage === 'function'
  )
}

type Request = { rides?: Ride[]; before?: Walk; after?: Walk; deadline?: number }

function foot(walk?: Walk) {
  if (!walk || walk.path.length < 2 || walk.distance < 1) return
  const { offsets } = walkCourse(walk)
  return {
    path: walk.path,
    duration: Math.max(1, Math.round(walk.duration)),
    cues: walk.steps.map((step, i) => ({ at: offsets[i], text: stepText(step) })),
  }
}

// Only transfer the rider's selected itinerary to this app's own native process.
export function androidJourney({ rides = [], before, after, deadline }: Request) {
  return JSON.stringify({
    type: 'journey.v1',
    rides: rides.map(({ run, from, to }) => ({
      trip: run.trip.id,
      date: run.date,
      line: run.line,
      from: from.index,
      to: to.index,
      start: from.station.id,
      end: to.station.id,
    })),
    before: foot(before),
    after: foot(after),
    deadline,
  })
}

export function AndroidJourney({ className = 'primary', ...request }: Request & { className?: string }) {
  const [failed, setFailed] = useState(false)
  if (!androidAvailable()) return null
  return (
    <button
      className={className}
      type="button"
      aria-label="Suivre ce trajet sur Android, même écran verrouillé"
      onClick={() => {
        try {
          const payload = androidJourney(request)
          if (!window.MyTECAndroid || payload.length > 480000) throw new Error()
          window.MyTECAndroid.postMessage(payload)
          setFailed(false)
        } catch {
          setFailed(true)
        }
      }}
    >
      <Smartphone size={17} />
      {failed ? 'Réessayer le suivi' : 'Suivi Android'}
    </button>
  )
}
