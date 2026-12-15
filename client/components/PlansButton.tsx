import { tr } from '../../shared/i18n'
import { useState, type ComponentProps } from 'react'
import { MapPinned } from 'lucide-react'
import { plansPath } from '../../shared/plans'
import type { Station } from '../../shared/types'
import { android, isAndroid } from '../android'
import { Modal, useModal } from './Modal'
import './plans-button.css'

function PlansFrame(props: ComponentProps<'iframe'>) {
  return (
    <iframe
      {...props}
      tabIndex={0}
      allow="geolocation 'none'; camera 'none'; microphone 'none'"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    />
  )
}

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
        aria-label={tr('Plan d’accès au tram')}
        title={tr('Accès à la station')}
        aria-haspopup="dialog"
        onClick={view}
      >
        <MapPinned size={15} aria-hidden />
        {tr('Plan d’accès')}
      </button>
      {open && (
        <Modal
          title={tr('Accès ·') + ' ' + station.name}
          icon={MapPinned}
          control={control}
          className="plans-modal"
        >
          <PlansFrame title={tr('Accès à') + ' ' + station.name} src={plansPath(station.id, line)} />
        </Modal>
      )}
    </>
  )
}
