import type { Map as GlMap } from 'maplibre-gl'
import { lazy, Suspense, useRef } from 'react'
import { ArrowLeft, ScanEye } from 'lucide-react'
import { tr } from '../../shared/i18n'
import { Modal, useModal } from '../components/Modal'
import type { CabSession } from '../transit/TransitLayer'
import type { MapSettings } from '../preferences'
import './service-cab.css'

const ServiceCab = lazy(() => import('./ServiceCab').catch(() => ({ default: CabError })))

export function CabError() {
  return (
    <p className="service-message" role="status">
      {tr('Cabine indisponible. Vérifie ta connexion puis rouvre Haltigo Maps.')}
    </p>
  )
}
export function CabDialog({
  session,
  map,
  settings,
}: {
  session: CabSession
  map?: GlMap
  settings: MapSettings
}) {
  const cursor = useRef(session.at)
  const control = useModal(() => session.close(cursor.current))
  return (
    <Modal
      title={tr('Vue du conducteur')}
      control={control}
      icon={ScanEye}
      className="service-cab"
      fullscreen
    >
      <button
        className="service-back"
        onClick={control.cancel}
        data-autofocus
        aria-label={tr('Revenir à la carte')}
      >
        <ArrowLeft size={20} />
        <span>{tr('Carte')}</span>
      </button>
      <Suspense
        fallback={
          <p role="status" className="service-message">
            {tr('Préparation de la cabine…')}
          </p>
        }
      >
        <ServiceCab
          key={session.trip.ref + session.trip.day}
          trip={session.trip}
          local={session.local}
          selection={session.selection}
          at={session.at}
          cursor={cursor}
          map={map}
          reduced={settings.reduceMotion}
          tunnels={settings.tunnelMode}
        />
      </Suspense>
    </Modal>
  )
}
