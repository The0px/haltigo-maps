import { useState } from 'react'
import { Smartphone } from 'lucide-react'
import { androidJourney, type AndroidRequest } from '../android'
export { androidJourney } from '../android'

// Compatibility handoff for installed 0.1.0 builds. Recent APKs use the site's
// normal guidance buttons and the bidirectional MyTECNative channel instead.
declare global {
  interface Window {
    MyTECAndroid?: { postMessage: (message: string) => void }
  }
}

export function androidAvailable() {
  return (
    typeof window !== 'undefined' &&
    window.location?.origin === 'https://mytec.nxtaigen.com' &&
    typeof window.MyTECAndroid?.postMessage === 'function'
  )
}

export function AndroidJourney({
  className = 'primary',
  ...request
}: AndroidRequest & { className?: string }) {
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
