import type { TransitFilter, TransitStop } from '../../shared/transit'
import { language, tr } from '../../shared/i18n'
import { useEffect, useEffectEvent, useRef, useState, type ComponentProps } from 'react'
import { MapPinned } from 'lucide-react'
import { plansPath } from '../../shared/plans'
import type { Station } from '../../shared/types'
import { android, isAndroid } from '../android'
import type { HomeCity } from '../regions'
import { transit } from '../transit/common'
import { searchPage, stopResponse, type PlansSearch } from '../plans/protocol'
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
        title={tr('Accès à la station sur Apple Plans')}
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
          <PlansFrame
            title={tr('Accès à') + ' ' + station.name + (' ' + tr('sur Apple Plans'))}
            src={plansPath(station.id, line)}
          />
        </Modal>
      )}
    </>
  )
}

type PlaceProps = { query: string } & (
  | { local: true; line?: string; stations: Record<string, Station>; choose: (station: Station) => void }
  | { local?: false; city: HomeCity; filter: TransitFilter; choose: (stop: TransitStop) => void }
)

export function AppleSearchButton(props: PlaceProps) {
  const [dialog, open] = useState<PlansSearch>()
  const [status, setStatus] = useState<'ready' | 'loading' | 'error' | 'offline'>('ready')
  const frame = useRef<HTMLIFrameElement>(null)
  const pending = useRef<AbortController | null>(null)
  const control = useModal(() => {
    pending.current?.abort()
    pending.current = null
    setStatus('ready')
    open(undefined)
  })
  function launch() {
    if (navigator.onLine === false) {
      setStatus('offline')
      return
    }
    const config: PlansSearch = {
      type: 'plansSearch',
      query: props.query.trim().slice(0, 120),
      language: language(),
      ...(props.local
        ? { city: 'charleroi', local: true, line: props.line }
        : { city: props.city, operator: props.filter.operator, mode: props.filter.mode }),
    }
    setStatus('ready')
    if (isAndroid()) {
      if (!android(config)) setStatus('error')
    } else open(config)
  }
  // The separate document may only request a public ID. Re-read its name and
  // position from the timetable before handing anything to the route planner.
  const receive = useEffectEvent(async (data: unknown) => {
    if (!isAndroid() && !dialog) return
    if (!isAndroid() && data === 'plansClose') {
      void control.cancel()
      return
    }
    if (!stopResponse(data) || pending.current) return
    const request = new AbortController()
    pending.current = request
    setStatus('loading')
    try {
      let commit: (() => void) | undefined
      if (props.local) {
        const id = data.id.slice(4)
        const station =
          data.id.startsWith('tec:') && Object.hasOwn(props.stations, id)
            ? props.stations[id]
            : undefined
        if (station && (!props.line || station.lines.includes(props.line)))
          commit = () => props.choose(station)
      } else {
        const [stop] = await transit(
          'stops',
          { stop: data.id, ...props.filter },
          AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
        )
        if (stop?.id === data.id) commit = () => props.choose(stop)
      }
      if (request.signal.aborted) return
      if (!commit) throw Error()
      if (dialog) await control.finish(commit)
      else {
        setStatus('ready')
        commit()
      }
    } catch {
      if (!request.signal.aborted) setStatus('error')
    } finally {
      if (pending.current === request) pending.current = null
    }
  })
  useEffect(() => {
    function message(e: MessageEvent) {
      if (frame.current && e.origin === location.origin && e.source === frame.current.contentWindow)
        void receive(e.data)
    }
    function selected(e: Event) {
      void receive((e as CustomEvent).detail)
    }
    if (isAndroid()) window.addEventListener('haltigo-plans-stop', selected)
    else window.addEventListener('message', message)
    return () => {
      window.removeEventListener('message', message)
      window.removeEventListener('haltigo-plans-stop', selected)
      pending.current?.abort()
    }
  }, [])
  const feedback =
    status === 'ready' ? null : (
      <span className="plans-feedback" role="status">
        {status === 'loading'
          ? tr('Chargement…')
          : status === 'offline'
            ? tr('Apple Plans est momentanément indisponible.')
            : tr('Impossible de sélectionner cet arrêt. Réessaie.')}
      </span>
    )
  return (
    <>
      <button
        type="button"
        className={props.local ? 'plans-local' : 'be-quiet'}
        title={tr('Chercher une adresse ou un lieu avec Apple Plans')}
        aria-haspopup="dialog"
        onClick={launch}
        disabled={status === 'loading'}
      >
        <MapPinned size={17} aria-hidden />
        {tr('Apple Plans')}
      </button>
      {dialog ? (
        <Modal title={tr('Apple Plans')} icon={MapPinned} control={control} className="plans-modal">
          <PlansFrame
            title={tr('Chercher une adresse ou un lieu avec Apple Plans')}
            src={searchPage}
            ref={frame}
            onLoad={() => frame.current?.contentWindow?.postMessage(dialog, location.origin)}
          />
          {feedback}
        </Modal>
      ) : (
        feedback
      )}
    </>
  )
}
