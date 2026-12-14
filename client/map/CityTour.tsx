import { tr } from '../../shared/i18n'
import { useLayoutEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, Clock3, X } from 'lucide-react'
import type { Map as GlMap } from 'maplibre-gl'
import { cameraTools } from './standard'
import type { Station, Coord } from '../../shared/types'
import { distance } from '../../shared/geo'
import { accessPoints, stationAccess } from '../../shared/stationAccess'
import { landmarks } from '../city/landmarks'
import { coordinates } from '../city/space'
import { safeArea, type Layout } from './viewport'
import type { stationSequence } from './visit'

export type VisitView = NonNullable<ReturnType<typeof stationSequence>> & {
  previous: { pitch: number; bearing: number; zoom: number; center: Coord }
  manual: boolean
}

export function visitCamera(map: GlMap, layout: Layout, visit: VisitView) {
  const host = map.getContainer()
  const pad = safeArea(host, layout)
  const w = Math.max(150, host.clientWidth - pad.left - pad.right)
  const h = Math.max(150, host.clientHeight - pad.top - pad.bottom)
  const station = visit.stops[visit.index]
  const target = landmarks.find((l) => l.station === station.id)
  const entries = accessPoints(station)
  const center: Coord = target
    ? coordinates(target.at)
    : [
        entries.reduce((sum, p) => sum + p[0], 0) / entries.length,
        entries.reduce((sum, p) => sum + p[1], 0) / entries.length,
      ]
  const span = Math.max(45, ...entries.map((p) => distance(p, center)))
  const factor = Math.min(1.25, Math.min(w, h) / 685)
  return {
    center,
    bearing: target?.bearing ?? -20,
    zoom: (target?.zoom ?? 18.5 - Math.log2(span / 45)) + Math.log2(factor),
    offset: [-12, Math.min(h, w, 685) * 0.069] as [number, number],
    pitch: target?.pitch ?? 52,
    padding: pad,
  }
}
type Props = {
  map: GlMap
  visit: VisitView
  step: (visit: VisitView) => void
  close: () => void
  open: (station: Station) => void
  suspended: boolean
}
export function CityTour({ map, visit, step, close, open, suspended }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const { index, stops } = visit
  const station = stops[index]
  const move = (n: number) => {
    if (stops[index + n]) step({ ...visit, index: index + n })
  }
  useLayoutEffect(() => {
    box.current?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    const entrances = stationAccess(station.id)
    const points = entrances?.map((e) => e.door) ?? [station.coord]
    const markers = points.map((point, i) => {
      const element = document.createElement('span')
      element.className = 'visit-marker' + (entrances ? ' entrance-pin' : '')
      element.setAttribute('role', 'img')
      element.setAttribute(
        'aria-label',
        entrances ? tr('Entrée piétonne') + ' ' + (i + 1) : tr('Arrêt TEC') + ' ' + station.name,
      )
      const { Marker } = cameraTools(map)
      return new Marker({ element, anchor: 'bottom' }).setLngLat(point).addTo(map)
    })
    return () => {
      for (const marker of markers) marker.remove()
    }
  }, [map, station])
  useLayoutEffect(() => {
    if (suspended) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [close, suspended])
  return (
    <div
      className="city-tour"
      role="region"
      aria-label={tr('Stations en 3D')}
      ref={box}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        move(e.key === 'ArrowRight' ? 1 : -1)
      }}
    >
      <button
        type="button"
        aria-label={tr('Station précédente')}
        disabled={!index}
        onClick={() => move(-1)}
      >
        <ChevronLeft size={20} />
      </button>
      <button
        type="button"
        className="visit-station"
        aria-live="polite"
        aria-atomic="true"
        aria-label={tr('Voir les horaires de') + ' ' + station.name}
        onClick={() => open(station)}
      >
        <small>
          <Clock3 size={13} />
          {visit.line} {tr('· Horaires')}
        </small>
        <strong>{station.name}</strong>
      </button>
      <button
        type="button"
        aria-label={tr('Station suivante')}
        disabled={index === stops.length - 1}
        onClick={() => move(1)}
      >
        <ChevronRight size={20} />
      </button>
      <button type="button" aria-label={tr('Quitter les stations 3D')} onClick={close}>
        <X size={18} />
      </button>
    </div>
  )
}
