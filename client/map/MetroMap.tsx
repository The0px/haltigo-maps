import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Box,
  Check,
  Compass,
  Crosshair,
  LocateFixed,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  TramFront,
  X,
} from 'lucide-react'
import { Map as GlMap, LngLatBounds, setWorkerUrl, type MapMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import './map.css'
import { cityStyle } from './style'
import { Trams } from './train'
import { collectMarkers, layoutMarkers, type MarkerRef } from './markers'
import { attachRails, drawRails, type Highlight } from './rails'
import type { MapSettings } from '../preferences'
import type { RailNetwork } from './railNetwork'
import { color, headsign, type Timetable, type Train } from '../../shared/metro'
import type { Coord, Line, Place, Station } from '../../shared/types'
import { clamp } from '../../shared/geo'

setWorkerUrl(workerUrl)
const HOME: Coord = [4.445, 50.4107]
export type Focus = {
  points: Coord[]
  zoom?: number
  maxZoom?: number
  instant?: boolean
  home?: boolean
}
export type Pin = { coord: Coord; kind: 'start' | 'end' | 'you' | 'target'; label?: string }
type Props = {
  settings: MapSettings
  setView: (threeD: boolean) => void
  tt: Timetable
  trains: Train[]
  line?: Line
  station?: string
  train?: string
  focus?: Focus
  onStation: (s: Station) => void
  onTrain: (t: Train) => void
  onLocate: () => void
  pinMode?: boolean
  onPick: (p?: Place) => void
  highlights?: Highlight[]
  pins?: Pin[]
  interval: number
  rails: RailNetwork
  compact: boolean
  end?: string
  panel: boolean
  follow?: boolean
  onPan?: () => void
}
const narrow = () => window.matchMedia('(max-width: 760px)').matches
const empty: Highlight[] = []
const cardSpace = () => (innerWidth <= 1000 ? 362 : 422)
function safeArea(compact: boolean, panel = false) {
  const phone = narrow()
  const mobileSheet = compact
    ? 92
    : panel
      ? Math.min(innerHeight * 0.55, 520)
      : Math.min(innerHeight * 0.47, 412)
  return {
    left: phone ? 0 : cardSpace(),
    right: phone ? 0 : 34,
    bottom: phone ? mobileSheet : 14,
    top: phone ? 50 : 14,
  }
}
function startZoom(compact: boolean) {
  const pad = safeArea(compact)
  const available = Math.min(
    innerHeight - pad.bottom - pad.top,
    (innerWidth - pad.left - pad.right) * (narrow() ? 1.02 : 0.94),
  )
  return clamp(14.69 + Math.log2(Math.max(220, available) / 790), 12.65, 15.28)
}
const mapView = (threeD: boolean) => ({ pitch: threeD ? 46 : 0, bearing: threeD ? -18 : 0 })

function moveTo(
  map: GlMap,
  focus: Focus,
  settings: MapSettings,
  compact: boolean,
  panel = false,
  view?: ReturnType<typeof mapView>,
) {
  const area = safeArea(compact, panel)
  const duration = settings.reduceMotion || focus.instant ? 0 : 650
  if (focus.home) {
    map.easeTo({
      center: HOME,
      zoom: startZoom(compact),
      ...mapView(settings.threeD),
      padding: area,
      duration,
    })
  } else if (focus.points.length === 1) {
    map.easeTo({
      center: focus.points[0],
      zoom: focus.zoom ?? map.getZoom(),
      padding: area,
      duration,
      ...view,
    })
  } else if (focus.points.length) {
    const bounds = new LngLatBounds()
    for (const p of focus.points) bounds.extend(p)
    map.setPadding(area)
    map.fitBounds(bounds, {
      padding: {
        top: narrow() ? 40 : 90,
        right: narrow() ? 63 : 100,
        bottom: narrow() ? 32 : 62,
        left: narrow() ? 34 : 70,
      },
      duration,
      maxZoom: focus.maxZoom ?? 16.2,
      bearing: 0,
      ...view,
      linear: true,
    })
  }
}
export function MetroMap(props: Props) {
  const {
    tt,
    station,
    train,
    line,
    trains,
    focus,
    compact,
    settings,
    pins = [],
    highlights = empty,
  } = props
  const still = settings.reduceMotion
  const motion = still ? 0 : 550
  const holder = useRef<HTMLDivElement>(null)
  const marks = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<GlMap>()
  const [error, setError] = useState(false)
  const [bearing, setBearing] = useState(settings.threeD ? -18 : 0)
  const [threeD, setThreeD] = useState(settings.threeD)
  const camera = useRef<
    (Pick<Props, 'focus' | 'compact' | 'panel'> & { map: GlMap; threeD: boolean }) | null
  >(null)
  const [picked, setPicked] = useState<Coord>()
  const [baseReady, setBaseReady] = useState(true)
  const fleet = useRef<Trams | undefined>(undefined)
  const markers = useRef<MarkerRef[]>([])
  const current = useRef(props)
  current.current = props
  const railData = props.rails
  const stations = Object.values(tt.data.stations).filter((s) => !line || s.lines.includes(line))
  const layout = (map: GlMap) =>
    layoutMarkers(map, fleet.current, markers.current, current.current.settings.stationLabels)
  const draw = () => {
    if (map) layout(map)
  }
  useEffect(() => {
    let m: GlMap
    try {
      m = new GlMap({
        container: holder.current!,
        style: cityStyle(),
        center: HOME,
        zoom: startZoom(current.current.compact),
        ...mapView(settings.threeD),
        minZoom: 9,
        maxZoom: 19,
        maxPitch: 70,
        attributionControl: false,
        renderWorldCopies: false,
        canvasContextAttributes: { antialias: true },
        maxBounds: [
          [2.24, 49.16],
          [6.79, 51.72],
        ],
        locale: {
          'Map.Title': 'Métro de Charleroi',
          'Map.Description': 'Sélectionne une station ou une rame pour voir ses horaires.',
        },
      })
    } catch {
      setError(true)
      return
    }
    m.setPadding(safeArea(current.current.compact))
    const resize = () => {
      m.resize()
      m.setPadding(safeArea(current.current.compact, current.current.panel))
      if (marks.current) {
        markers.current = collectMarkers(
          marks.current,
          current.current.train,
          current.current.station,
          current.current.end,
        )
        layout(m)
      }
    }
    const pick = (ev: MapMouseEvent) => {
      if (current.current.pinMode) setPicked([ev.lngLat.lng, ev.lngLat.lat])
    }
    m.on('click', pick)
    m.on('dragstart', () => current.current.onPan?.())
    m.on('zoomstart', (ev) => {
      if (ev.originalEvent) current.current.onPan?.()
    })
    m.on('move', () => layout(m))
    m.on('rotate', () => setBearing(m.getBearing()))
    m.on('pitchend', () => setThreeD(m.getPitch() > 5))
    m.on('error', (e) => {
      if ('sourceId' in e && e.sourceId === 'base' && !m.isSourceLoaded('base')) setBaseReady(false)
    })
    m.on('sourcedata', (e) => {
      if (e.sourceId === 'base' && e.isSourceLoaded) setBaseReady(true)
    })
    m.once('style.load', () => {
      attachRails(m)
      try {
        const trams = new Trams()
        m.addLayer(trams)
        fleet.current = trams
      } catch {
        setError(true)
      }
      setMap(m)
    })
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      m.remove()
      fleet.current = undefined
    }
  }, [])
  useEffect(() => {
    if (!map) return
    drawRails(map, railData.sections, line, highlights)
  }, [map, railData, line, highlights])
  useEffect(() => {
    if (!map) return
    const previous = camera.current
    const { panel } = props
    camera.current = { map, focus, compact, panel, threeD: settings.threeD }
    // MapLibre cancels an ongoing ease when another starts in the same frame.
    const view = previous?.threeD !== settings.threeD ? mapView(settings.threeD) : undefined
    const reposition =
      previous?.map !== map ||
      previous.focus !== focus ||
      previous.compact !== compact ||
      previous.panel !== panel
    if (reposition && focus) moveTo(map, focus, settings, compact, panel, view)
    else if (reposition)
      map.easeTo({ padding: safeArea(compact, panel), duration: still ? 0 : 250, ...view })
    else if (view) map.easeTo({ ...view, duration: motion })
  }, [map, focus, compact, props.panel, settings.threeD])
  useLayoutEffect(() => {
    if (!map || !marks.current) return
    markers.current = collectMarkers(marks.current, train, station, props.end)
    fleet.current?.update(
      trains,
      railData,
      !line && !highlights.some((h) => h.line),
      train,
      still ? 0 : props.interval,
      draw,
    )
    draw()
  }, [
    map,
    trains,
    station,
    train,
    pins,
    line,
    picked,
    props.interval,
    props.end,
    railData,
    highlights,
    still,
    settings.stationLabels,
  ])
  useEffect(() => {
    setPicked(undefined)
    if (map) map.getCanvas().style.cursor = props.pinMode ? 'crosshair' : ''
  }, [props.pinMode, map])
  const displayedPins: Pin[] =
    picked && props.pinMode ? [...pins, { kind: 'target', coord: picked }] : pins
  function goHome() {
    props.onPan?.()
    if (map) moveTo(map, { home: true, points: [] }, settings, compact, props.panel)
  }
  return (
    <div className={'map-shell' + (props.pinMode ? ' picking' : '')}>
      <div ref={holder} className="map-host" aria-label="Carte interactive des métros de Charleroi" />
      <div ref={marks} className="markers" hidden={!map}>
        {stations.map((s) => (
          <div
            key={s.id}
            data-mark="station"
            data-id={s.id}
            data-x={railData.station(s)[0]}
            data-y={railData.station(s)[1]}
            data-side={s.coord[0] < 4.445 ? 'left' : 'right'}
            data-hub={
              s.lines.length >= 2 || ['Monument', 'Soleilmont', 'Faubourg de Bruxelles'].includes(s.name)
            }
            className={
              'place-mark' + (s.id === station ? ' current' : s.id === props.end ? ' destination' : '')
            }
          >
            <button
              className="station-stop"
              type="button"
              aria-label={'Station ' + s.name}
              onClick={() => props.onStation(s)}
            >
              <span className="dot" />
              <span className="stop-title">{s.name}</span>
            </button>
          </div>
        ))}
        {trains.map((t) => (
          <div
            key={t.key}
            data-mark="train"
            data-id={t.key}
            data-x={t.position[0]}
            data-y={t.position[1]}
            className={'vehicle-mark' + (train === t.key ? ' chosen' : '')}
          >
            <button
              className="vehicle-target"
              type="button"
              onClick={() => props.onTrain(t)}
              aria-label={`${t.line} vers ${t.run ? headsign(t.run.pattern) : (t.next?.station.name ?? 'Charleroi')} · ${t.observation ? 'Position TEC' : 'Position estimée'}`}
            >
              {error && <TramFront size={22} className="substitute" />}
              <span className="car-target" aria-hidden="true" />
              <span className="car-target" aria-hidden="true" />
              <span className={'vehicle-label ' + t.line} style={{ background: color(t.line) }}>
                {t.observation && <i />}
                {t.line}
              </span>
            </button>
          </div>
        ))}
        {displayedPins.map((pin, i) => (
          <div
            key={pin.kind + i}
            data-mark="pin"
            data-id={'pin' + i}
            data-x={pin.coord[0]}
            data-y={pin.coord[1]}
            className={'map-pin ' + pin.kind}
          >
            {pin.kind === 'you' ? <span /> : <MapPin size={36} strokeWidth={2.2} fill="currentColor" />}
            {pin.label && <strong>{pin.label}</strong>}
          </div>
        ))}
      </div>
      {props.pinMode && (
        <div className="pick-banner">
          <button className="icon-btn" onClick={() => props.onPick()} aria-label="Annuler">
            <X />
          </button>
          <strong>{picked ? 'Utiliser ce point ?' : 'Choisis un point sur la carte'}</strong>
          {picked && (
            <button
              className="icon-btn brand-bg"
              onClick={() =>
                props.onPick({
                  name: 'Point sur la carte',
                  coord: picked,
                  source: 'pin',
                  detail: picked[1].toFixed(5) + ', ' + picked[0].toFixed(5),
                })
              }
              aria-label="Valider ce point"
            >
              <Check />
            </button>
          )}
        </div>
      )}
      {(!baseReady || error) && (
        <p className="map-error">
          {error ? 'Vue 3D indisponible sur ce navigateur.' : 'Fond de carte indisponible.'}
        </p>
      )}
      <div className="map-tools" aria-label="Outils cartographiques">
        <button
          className="isolate"
          aria-label="Recentrer sur Charleroi"
          title="Recentrer sur Charleroi"
          onClick={goHome}
        >
          <Compass size={23} style={{ transform: `rotate(${-45 - bearing}deg)` }} />
        </button>
        <button
          className="isolate dim"
          aria-label={threeD ? 'Afficher la carte en 2D' : 'Afficher la carte en 3D'}
          title={threeD ? 'Passer en 2D' : 'Passer en 3D'}
          onClick={() => {
            if (threeD !== settings.threeD) map?.easeTo({ ...mapView(!threeD), duration: motion })
            props.setView(!threeD)
          }}
        >
          <Box size={18} />
          {threeD ? '2D' : '3D'}
        </button>
        <button
          className="isolate"
          title="Voir tout le réseau"
          aria-label="Voir tout le réseau"
          onClick={() => {
            props.onPan?.()
            if (map)
              moveTo(map, { points: stations.map((s) => s.coord) }, settings, compact, props.panel)
          }}
        >
          <Maximize2 size={19} />
        </button>
        <div className="zoom isolate">
          <button aria-label="Zoom avant" onClick={() => map?.zoomIn({ duration: motion / 2 })}>
            <Plus />
          </button>
          <button aria-label="Zoom arrière" onClick={() => map?.zoomOut({ duration: motion / 2 })}>
            <Minus />
          </button>
        </div>
        <button
          className={'isolate gps-btn' + (props.follow ? ' following' : '')}
          onClick={props.onLocate}
          aria-label="Me localiser"
          title="Me localiser"
        >
          {props.follow ? <LocateFixed /> : <Crosshair />}
        </button>
      </div>
      <div className="credits">
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{' '}
        ·{' '}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
          OpenMapTiles
        </a>{' '}
        ·{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap
        </a>
      </div>
    </div>
  )
}
