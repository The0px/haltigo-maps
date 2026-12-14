import { useState } from 'react'
import { MapPinned } from 'lucide-react'
import { plansPath } from '../../shared/plans'
import type { Station } from '../../shared/types'
import { android, isAndroid } from '../android'
import { Modal, useModal } from './Modal'
import './plans-button.css'

export function PlansButton({ station, line }: { station: Station; line?: string }) {
  const [open, show] = useState(false)
  const control = useModal(() => show(false))
  function view() {
    if (isAndroid()) android({ type: 'plans', station: station.id, line })
    else show(true)
  }
  return (
    <>
      <button
        type="button"
        className="plans-link"
        aria-label="Plan d’accès au tram"
        title="Accès à la station sur Apple Plans"
        aria-haspopup="dialog"
        onClick={view}
      >
        <MapPinned size={15} aria-hidden />
        Plan d’accès
      </button>
      {open && (
        <Modal
          title={'Accès · ' + station.name}
          icon={MapPinned}
          control={control}
          className="plans-modal"
        >
          <iframe
            title={'Accès à ' + station.name + ' sur Apple Plans'}
            src={plansPath(station.id, line)}
            tabIndex={0}
            allow="geolocation 'none'; camera 'none'; microphone 'none'"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          />
        </Modal>
      )}
    </>
  )
}
