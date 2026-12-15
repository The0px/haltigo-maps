import { android, isAndroid } from '../android'
import { transitBounds } from '../../shared/geo'
import { followVehicle } from './followVehicle'
import { cities } from '../regions'
import { tr, language } from '../../shared/i18n'
import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Box,
  Check,
  Compass,
  Crosshair,
  LocateFixed,
  Layers3,
  Building2,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  TramFront,
  X,
} from 'lucide-react'
import type { Map as GlMap, MapMouseEvent } from 'maplibre-gl'
import './map.css'
import { CabDialog } from '../cab/CabDialog'
import { TransitLayer, type TransitDisplay } from '../transit/TransitLayer'
import { RiderMarker } from './RiderMarker'
import type { Fix } from '../../shared/tracking'
import { cityStyle, vectorView } from './style'
import type { CityLayer } from './cityLayer'
import { watchViewport } from './basemapHealth'
import { firstFrame, watchBasemap } from './firstFrame'
import {
  cameraTools,
  loadLocal,
  enableStandard,
  guiding,
  loadStandard,
  standardOf,
  startStandard,
  styleStandard,
} from './standard'
import { CityCredits, FreeMapCredits } from '../city/Credits'
import type { VisitView } from './CityTour'
import { stationSequence } from './visit'
import type { Trams } from './train'
import type { Drawing } from './motion'
import { collectMarkers, layoutMarkers, markerObstacles, moveVehicles, type MarkerRef } from './markers'
import { attachRails, drawRails, tunnelStyle, drawTunnels, type Highlight } from './rails'
import type { MapSettings } from '../preferences'
import { canFrame, needsRecentering, safeArea, startZoom, type Layout } from './viewport'
import type { Rail, RailNetwork } from './railNetwork'
import { color, headsign, type Timetable, type Train } from '../../shared/metro'
import type { Coord, Line, Place, Station } from '../../shared/types'

const HOME = cities.charleroi.coord
export type Focus = {
  points: Coord[]
  zoom?: number
  maxZoom?: number
  instant?: boolean
  home?: boolean
  tracking?: boolean
  rider?: boolean
}
export type Pin = { coord: Coord; kind: 'start' | 'end' | 'you' | 'target'; label?: string }
type Props = Layout & {
  startCenter: Coord
  transit?: TransitDisplay | null
  rider?: Fix
  onFirstMap?: () => void
  settings: MapSettings
  setView: (threeD: boolean) => void
  tt: Timetable
  trains: Train[]
  drawings: ReadonlyMap<string, Drawing>
  suspended: boolean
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
  end?: string
  tunnel?: Rail
  follow?: boolean
  followPoint?: Coord
  onPan?: () => void
}
const empty: Highlight[] = []
const mapView = (threeD: boolean) => ({ pitch: threeD ? 51 : 0, bearing: threeD ? -18 : 0 })

function moveTo(
  map: GlMap,
  focus: Focus,
  settings: MapSettings,
  layout: Layout,
  view?: ReturnType<typeof mapView>,
) {
  if (!canFrame(map.getContainer(), layout.screen)) return
  const area = safeArea(map.getContainer(), layout)
  const phone = layout.screen !== 'desktop'
  const duration = settings.reduceMotion || focus.instant ? 0 : focus.tracking ? 320 : 650
  if (focus.home) {
    map.easeTo({
      center: HOME,
      zoom: startZoom(map.getContainer(), layout),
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
    const { LngLatBounds } = cameraTools(map)
    const bounds = new LngLatBounds()
    for (const p of focus.points) bounds.extend(p)
    map.setPadding(area)
    map.fitBounds([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()], {
      padding: {
        top: phone ? 36 : 90,
        right: phone ? 68 : 100,
        bottom: phone ? 24 : 62,
        left: phone ? 38 : 70,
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
    screen,
    onboard,
    settings,
    pins = [],
    highlights = empty,
  } = props
  const regional = props.transit !== undefined
  const tunnel = regional ? (props.transit?.cabin ? undefined : props.transit?.tunnel) : props.tunnel
  const beneath = !!tunnel
  const title = regional
    ? tr('Carte des transports en Belgique')
    : tr('Carte interactive des métros de Charleroi')
  const still = settings.reduceMotion || !!props.onFirstMap
  const motion = still ? 0 : 550
  const holder = useRef<HTMLDivElement>(null)
  const marks = useRef<HTMLDivElement>(null)
  // A restored style has new custom layers but keeps the same map and camera.
  // Use a new identity so even a batched loss + restore reapplies the current trip.
  const [surface, setSurface] = useState<{ map: GlMap } | null>()
  const map = surface?.map
  const mapLanguage = language()
  useEffect(() => {
    if (!map) return
    if (!standardOf(map)) map.getCanvas().setAttribute('aria-label', title)
  }, [map, mapLanguage, title])
  const clearTunnel = useRef<(() => void) | undefined>(undefined)
  const [error, setError] = useState(false)
  const [mapLoading, setMapLoading] = useState(false)
  const [bearing, setBearing] = useState(settings.threeD ? -18 : 0)
  const [threeD, setThreeD] = useState(settings.threeD)
  const camera = useRef<
    (Layout & { map: GlMap; threeD: boolean; focus?: Focus; width: number; height: number }) | null
  >(null)
  const manualView = useRef(false)
  const previousView = useRef<VisitView['previous'] | undefined>(undefined)
  function viewport(m: GlMap): VisitView['previous'] {
    return {
      center: m.getCenter().toArray(),
      zoom: m.getZoom(),
      pitch: m.getPitch(),
      bearing: m.getBearing(),
    }
  }
  const [visit, setVisit] = useState<VisitView>()
  const openTour = useRef(isAndroid() && !regional && !onboard)
  const tourStarted = useRef(false)
  const touring = useRef<VisitView | undefined>(undefined)
  touring.current = visit
  const [toolsOpen, setToolsOpen] = useState(false)
  const toolBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setToolsOpen(false)
  }, [screen])
  useEffect(() => {
    if (!toolsOpen) return
    const close = (e: PointerEvent) => {
      if (!toolBox.current?.contains(e.target as Node)) setToolsOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setToolsOpen(false)
        toolBox.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape, true)
    }
  }, [toolsOpen])
  const [picked, setPicked] = useState<Coord>()
  const basePaint = useRef(false)
  const visibility = useRef<(() => void) | undefined>(undefined)
  useEffect(() => visibility.current?.(), [screen])
  const extras = useRef<typeof import('./metroLayers') | undefined>(undefined)
  const CityTour = extras.current?.CityTour
  const [decorated, setDecorated] = useState(false)
  const fleet = useRef<Trams | undefined>(undefined)
  const city = useRef<CityLayer | undefined>(undefined)
  const markers = useRef<MarkerRef[]>([])
  const obstacles = useRef<ReturnType<typeof markerObstacles> | undefined>(undefined)
  const current = useRef(props)
  current.current = props
  const railData = props.rails
  const stations = regional
    ? []
    : Object.values(tt.data.stations).filter((s) => !line || s.lines.includes(line))
  const layout = (map: GlMap) =>
    layoutMarkers(
      map,
      fleet.current,
      markers.current,
      current.current.settings.stationLabels,
      obstacles.current,
    )
  // A resize can interrupt an in-flight ease. Reapply the intended framing
  // once at the final size, unless the rider moved the map by hand.
  function syncCamera(m: GlMap) {
    const { screen, onboard, settings, focus } = current.current
    if (guiding(m) || !canFrame(m.getContainer(), screen)) return
    const { clientWidth: width, clientHeight: height } = m.getContainer()
    const prev = camera.current
    const resized = prev?.width !== width || prev.height !== height || prev.map !== m
    const switched = prev?.screen !== screen || prev.onboard !== onboard
    const moved = prev?.focus !== focus || prev?.map !== m
    const view = prev?.threeD !== settings.threeD ? mapView(settings.threeD) : undefined
    const picking =
      touring.current && (current.current.pinMode || touring.current.filter !== current.current.line)
    if (!resized && !switched && !moved && !view && !picking) return
    camera.current = { map: m, focus, screen, onboard, threeD: settings.threeD, width, height }
    if (prev?.focus !== focus) manualView.current = false
    if (resized) m.resize()
    if (touring.current) {
      if (moved || view || onboard || picking) {
        m.jumpTo({ ...touring.current.previous, ...view })
        manualView.current = moved ? false : touring.current.manual
        touring.current = undefined
        setVisit(undefined)
      } else if ((resized || switched) && extras.current) {
        m.easeTo({ ...extras.current.visitCamera(m, current.current, touring.current), duration: 0 })
        return
      }
    }
    if (focus && !manualView.current && (moved || resized)) {
      if (
        focus.tracking &&
        !resized &&
        !switched &&
        !view &&
        prev?.focus?.tracking &&
        !needsRecentering(
          m.project(focus.points[0]),
          m.project(m.getCenter()),
          width,
          height,
          safeArea(m.getContainer(), current.current),
        )
      )
        return
      moveTo(
        m,
        resized || switched ? { ...focus, instant: true } : focus,
        settings,
        current.current,
        view,
      )
    } else if (resized || switched) {
      m.jumpTo({ padding: safeArea(m.getContainer(), current.current), ...view })
    } else if (view) {
      m.easeTo({ ...view, duration: settings.reduceMotion ? 0 : 550 })
    }
  }
  function zoomGesture() {
    const view = current.current
    if (!view.transit?.following && !view.follow) pan()
  }
  function pan() {
    manualView.current = true
    current.current.onPan?.()
  }
  const draw = (vehiclesOnly = false) => {
    if (!map) return
    if (vehiclesOnly && fleet.current) moveVehicles(map, fleet.current, markers.current)
    else layout(map)
  }
  type LocalView = {
    sdk: Awaited<ReturnType<typeof loadLocal>>
    style?: ReturnType<typeof cityStyle>
    needsGround?: boolean
  }
  const [local, setLocal] = useState<LocalView>()
  const [engine, setEngine] = useState<Awaited<ReturnType<typeof loadStandard>>>()
  const [saved, setSaved] = useState(() => !navigator.onLine)
  const [retry, setRetry] = useState(0)
  function retryMap() {
    setError(false)
    setSurface(null)
    setEngine(false)
    setSaved(!navigator.onLine)
    setRetry((x) => x + 1)
  }

  useEffect(() => {
    let closed = false
    // Reconnect through the open renderer. Restoring a connection must
    // not reserve a second billable map, including in an Android tunnel.
    const online = () => setSaved(false)
    const offline = () => {
      closed = true
      setEngine(false)
      setSaved(true)
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    // The optional Android visit includes its own Charleroi buildings. Use
    // one local base for it so nearby roofs never cover the station model.
    if (openTour.current || !settings.googleMaps || !navigator.onLine) {
      setEngine(false)
    } else {
      void loadStandard().then((provider) => {
        if (!closed) setEngine(provider)
      })
    }
    return () => {
      closed = true
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [settings.googleMaps])
  useEffect(() => {
    if (engine !== false) return
    let closed = false
    void loadLocal()
      .then(async (sdk) => {
        const plan = saved ? await sdk.savedStyle() : undefined
        if (!closed) setLocal({ sdk, ...plan })
      })
      .catch(() => {
        if (closed) return
        setError(true)
        current.current.onFirstMap?.()
      })
    return () => {
      closed = true
    }
  }, [engine, saved, retry])
  useEffect(() => {
    if (engine === undefined || (!engine && !local)) return
    const cached = !engine && !!local?.style
    basePaint.current = false
    const host = holder.current!
    const container = document.createElement('div')
    container.className = 'map-scene'
    host.append(container)
    const options = {
      ...(previousView.current ?? {
        center: current.current.startCenter,
        zoom: startZoom(host, current.current),
        ...mapView(current.current.settings.threeD),
      }),
      minZoom: 6.5,
      locale: {
        'Map.Title': title,
        'Map.Description': tr('Sélectionne une station ou une rame pour voir ses horaires.'),
      },
    }
    let m: GlMap
    try {
      m = engine
        ? startStandard(engine, container, options)
        : new local!.sdk.Map({
            ...options,
            container,
            style: local?.style ?? cityStyle(),
            maxZoom: 21.3,
            maxPitch: 70,
            attributionControl: false,
            trackResize: false,
            renderWorldCopies: false,
            ...vectorView(window.devicePixelRatio),
            maxBounds: [
              [transitBounds.west, transitBounds.south],
              [transitBounds.east, transitBounds.north],
            ],
          })
    } catch {
      container.remove()
      if (engine) return setEngine(false)
      setError(true)
      current.current.onFirstMap?.()
      return
    }
    let switching = false
    let hasTile = false
    let lost = false
    let recovery: number | undefined
    const fallback = () => {
      if (switching) return
      switching = true
      if (cached) {
        setError(true)
        setSurface(undefined)
        current.current.onFirstMap?.()
        return
      }
      setSurface(null)
      if (engine) setEngine(false)
      if (!engine || !navigator.onLine) setSaved(true)
    }
    const startup = watchBasemap(
      cached ? 'saved' : !engine ? 'open' : engine.slowStart ? 'slow' : 'standard',
      fallback,
    )
    const health = watchViewport(m, {
      standard: !!engine,
      loading: setMapLoading,
      paused: () =>
        cached ||
        switching ||
        lost ||
        document.hidden ||
        !hasTile ||
        guiding(m) ||
        !canFrame(m.getContainer(), current.current.screen),
      confirmed: () => {
        if (basePaint.current) return
        basePaint.current = true
        startup.stop()
        if (engine) enableStandard(m)
        m.triggerRepaint()
      },
      failed: fallback,
    })
    let sized = false
    const resume = () => {
      if (switching) return
      sized = canFrame(m.getContainer(), current.current.screen)
      const hidden = document.hidden || !sized
      startup.pause(hidden)
      if (hidden) {
        window.clearTimeout(recovery)
        return
      }
      if (lost) recover()
      else health.moved()
    }
    function recover() {
      window.clearTimeout(recovery)
      if (!document.hidden)
        recovery = window.setTimeout(() => {
          if (lost && !document.hidden) fallback()
        }, 6500)
    }
    visibility.current = resume
    resume()
    document.addEventListener('visibilitychange', resume)
    const lifetime = engine
      ? window.setTimeout(
          () => {
            setSurface(null)
            setEngine(false)
          },
          11 * 3600 * 1000,
        )
      : undefined
    m.setPadding(safeArea(m.getContainer(), current.current))
    const pick = (ev: MapMouseEvent) => {
      if (!guiding(m) && current.current.pinMode) setPicked([ev.lngLat.lng, ev.lngLat.lat])
    }
    m.on('click', pick)
    m.on('dragstart', () => {
      if (!guiding(m)) pan()
    })
    m.on('zoomstart', (ev) => {
      if (ev.originalEvent) zoomGesture()
    })
    m.on('move', () => {
      if (!guiding(m) && !fleet.current) layout(m)
    })
    m.on('rotate', () => {
      if (!guiding(m)) setBearing(m.getBearing())
    })
    m.on('pitchend', () => {
      if (!guiding(m)) setThreeD(m.getPitch() > 5)
    })
    m.on('error', (e) => {
      const status = (e.error as Error & { status?: number })?.status
      if (engine && (status === 401 || status === 403 || status === 429)) return fallback()
      if (engine || ('sourceId' in e && e.sourceId === 'base')) health.problem()
    })
    m.on('sourcedata', (e) => {
      if (e.sourceId !== (engine ? 'google' : 'base')) return
      if (!hasTile && e.tile?.state === 'loaded') {
        hasTile = true
        startup.progress('tile')
        health.moved()
      }
    })
    m.on('webglcontextlost', () => {
      // Both custom layers are discarded. Keep a deadline even after the
      // initial successful render in case the browser never restores them.
      fleet.current = undefined
      city.current = undefined
      hasTile = basePaint.current = false
      lost = true
      setSurface(null)
      recover()
    })
    m.on('webglcontextrestored', () => {
      if (!lost) return
      if (m.getSource('rails')) {
        lost = false
        if (cached) basePaint.current = true
        hasTile = true
        window.clearTimeout(recovery)
        setSurface({ map: m })
        health.moved()
      }
    })
    let stopGround: (() => void) | undefined
    m.on('style.load', () => {
      startup.progress('style')
      lost = false
      window.clearTimeout(recovery)
      if (cached) basePaint.current = hasTile = true
      health.moved()
      if (!engine && local?.needsGround) {
        stopGround?.()
        stopGround = local.sdk.recoverGround(m)
      }
      // The serialized style already includes the GeoJSON sources on restoration.
      if (!m.getSource('rails')) attachRails(m)
      setError(false)
      setSurface({ map: m })
    })
    const observer = new ResizeObserver(() => {
      if (sized !== canFrame(m.getContainer(), current.current.screen)) resume()
      if (sized && !guiding(m) && (camera.current?.map === m || m.getSource('rails'))) {
        syncCamera(m)
        layout(m)
      }
    })
    observer.observe(m.getContainer())
    return () => {
      switching = true
      visibility.current = undefined
      document.removeEventListener('visibilitychange', resume)
      window.clearTimeout(recovery)
      observer.disconnect()
      health.close()
      startup.stop()
      window.clearTimeout(lifetime)
      clearTunnel.current = undefined
      stopGround?.()
      if (!guiding(m)) previousView.current = viewport(m)
      m.remove()
      setSurface(null)
      container.remove()
      fleet.current = undefined
      city.current = undefined
    }
  }, [engine, local])
  useLayoutEffect(() => {
    setDecorated(false)
    if (!map || regional) return
    let disposed = false
    const load = async () => {
      try {
        const module = await import('./metroLayers')
        if (disposed) return
        const { Trams, CityLayer } = (extras.current = module)
        if (!engine)
          try {
            const districts = new CityLayer(() => !!current.current.onFirstMap)
            map.addLayer(districts, local?.style ? undefined : 'districts')
            city.current = districts
          } catch {
            // The vector map and clickable trams work without the extra city meshes.
          }
        const trams = new Trams(cameraTools(map).MercatorCoordinate)
        map.addLayer(trams)
        fleet.current = trams
        setError(false)
      } catch {
        if (!disposed) setError(true)
      } finally {
        if (!disposed) setDecorated(true)
      }
    }
    void load()
    return () => {
      disposed = true
      for (const layer of [fleet.current, city.current]) {
        if (!layer) continue
        try {
          if (map.getLayer(layer.id)) map.removeLayer(layer.id)
        } catch {
          /* GL context lost */
        }
      }
      city.current = undefined
      fleet.current = undefined
    }
  }, [surface, regional])
  useLayoutEffect(() => {
    city.current?.setHidden(beneath || screen === 'panel')
  }, [screen, surface, beneath, decorated])
  useLayoutEffect(() => {
    if (!map || guiding(map)) return
    drawTunnels(map, tunnel)
  }, [surface, tunnel])
  useLayoutEffect(() => {
    if (!map || guiding(map)) return
    clearTunnel.current?.()
    clearTunnel.current = beneath ? tunnelStyle(map, cityStyle().layers) : undefined
  }, [surface, beneath])
  useLayoutEffect(() => {
    if (!map || guiding(map)) return
    const standard = standardOf(map)
    if (standard) styleStandard(standard, beneath)
    else if (!beneath && map.getLayer('buildings'))
      map.setLayoutProperty('buildings', 'visibility', threeD ? 'visible' : 'none')
  }, [surface, threeD, beneath, props.suspended])
  useEffect(() => {
    if (!map || regional) return
    drawRails(map, railData.sections, line, highlights)
  }, [surface, railData, line, highlights, regional])
  useEffect(() => {
    const show = props.onFirstMap
    if (!show) return
    if (screen === 'panel') return show()
    if (!map) return
    return firstFrame(
      map,
      () => (regional || decorated) && basePaint.current && !!marks.current && !city.current?.preparing,
      show,
    )
  }, [surface, props.onFirstMap, screen, regional, decorated])
  useLayoutEffect(() => {
    const key = props.train
    if (
      !map ||
      !key ||
      regional ||
      !props.follow ||
      focus?.rider ||
      screen === 'panel' ||
      props.suspended
    )
      return
    return followVehicle(
      map,
      () =>
        fleet.current?.position(key) ??
        current.current.drawings.get(key)?.pose.coord ??
        current.current.followPoint,
      settings.reduceMotion,
    )
  }, [
    map,
    props.train,
    regional,
    props.follow,
    focus?.rider,
    screen,
    props.suspended,
    settings.reduceMotion,
  ])
  useLayoutEffect(() => {
    if (map) syncCamera(map)
  }, [surface, focus, screen, onboard, settings.threeD, props.pinMode, line, props.suspended])
  useLayoutEffect(() => {
    obstacles.current = undefined
    if (!map || screen === 'panel') return
    const host = map.getContainer()
    const root = host.closest('.app')
    if (!root) return
    const controls = [
      ...root.querySelectorAll(
        '.sidebar,.map-tools,.credits,.top-controls > button,.data-link,.pick-banner,.preview-toolbar,.ride-view,.city-tour',
      ),
    ]
    function measure() {
      if (host.hasAttribute('data-guidance') || !canFrame(host, current.current.screen)) return
      obstacles.current = markerObstacles(host, controls)
      draw()
    }
    const observer = new ResizeObserver(measure)
    for (const element of [host, ...controls]) observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [surface, screen, onboard, !!trains.length, beneath, !!visit])
  useLayoutEffect(() => {
    if (!map) return
    // Keep underground lines and floating badges from crossing a facade
    // in the dedicated tour. Returning to the journey restores every layer.
    const layers = ['rails', 'rails-border', 'journey', 'journey-border', 'walk', 'walk-border']
    for (const id of layers)
      map.setLayoutProperty(id, 'visibility', visit || regional ? 'none' : 'visible')
  }, [surface, !!visit, regional])
  useLayoutEffect(() => {
    fleet.current?.setSuspended(regional || screen === 'panel' || props.suspended || !!visit)
    if (regional) {
      markers.current = []
      setVisit(undefined)
    }
  }, [screen, props.suspended, surface, !!visit, regional, decorated])
  useLayoutEffect(() => {
    if (regional || !map || !marks.current || screen === 'panel' || props.suspended || visit) return
    markers.current = collectMarkers(marks.current, train, station, props.end)
    if (!fleet.current) return draw()
    fleet.current.update(
      props.drawings,
      !line && !highlights.some((h) => h.line),
      train,
      still ? 0 : props.interval,
      draw,
    )
  }, [
    surface,
    screen,
    props.suspended,
    !!visit,
    props.drawings,
    regional,
    decorated,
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
  }, [props.pinMode])
  useEffect(() => {
    if (map) map.getCanvas().style.cursor = props.pinMode ? 'crosshair' : ''
  }, [props.pinMode, map])
  const displayedPins: Pin[] =
    picked && props.pinMode ? [...pins, { kind: 'target', coord: picked }] : pins
  function goHome() {
    setVisit(undefined)
    pan()
    if (map) moveTo(map, { home: true, points: [] }, settings, props)
  }
  function showPlace(v?: VisitView) {
    if (!map || !extras.current) return
    const selection =
      v ?? stationSequence(tt, map.getCenter().toArray(), line, manualView.current ? undefined : station)
    if (!selection) return
    const state = v ?? {
      ...selection,
      manual: manualView.current,
      previous: viewport(map),
    }
    pan()
    setVisit(state)
    map.easeTo({ ...extras.current.visitCamera(map, props, state), duration: still ? 0 : 860 })
  }
  useEffect(() => {
    if (
      !openTour.current ||
      tourStarted.current ||
      !decorated ||
      !map ||
      !city.current ||
      props.onFirstMap ||
      onboard ||
      regional ||
      screen === 'panel'
    )
      return
    tourStarted.current = true
    showPlace()
  }, [map, decorated, regional, props.onFirstMap, screen, onboard])
  function leaveTour() {
    if (!visit || !map) return
    if (openTour.current && android({ type: 'exit' })) return
    manualView.current = visit.manual
    setVisit(undefined)
    map.easeTo({ ...visit.previous, padding: safeArea(map.getContainer(), props), duration: motion })
    toolBox.current
      ?.querySelector<HTMLButtonElement>('.tools-toggle,.visit-city')
      ?.focus({ preventScroll: true })
  }
  return (
    <div
      className={'map-shell' + (props.pinMode ? ' picking' : '')}
      data-tunnel={beneath ? '' : undefined}
      data-visit={visit ? '' : undefined}
    >
      <div ref={holder} className="map-host" aria-label={title} />
      {/* A pinch can start on a label and end on the canvas. MapLibre must receive both touches. */}
      {map &&
        createPortal(
          <div ref={marks} className="markers">
            {stations.map((s) => (
              <div
                key={s.id}
                data-mark="station"
                data-id={s.id}
                data-x={railData.station(s)[0]}
                data-y={railData.station(s)[1]}
                data-side={s.coord[0] < 4.445 ? 'left' : 'right'}
                data-hub={
                  s.lines.length >= 2 ||
                  ['Monument', 'Soleilmont', 'Faubourg de Bruxelles'].includes(s.name)
                }
                className={
                  'place-mark' +
                  (s.id === station ? ' current' : s.id === props.end ? ' destination' : '')
                }
              >
                <button
                  className="station-stop"
                  type="button"
                  aria-label={tr('Station') + ' ' + s.name}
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
                  aria-label={tr(
                    '{0} vers {1} · {2}',
                    t.line,
                    t.run ? headsign(t.run.pattern) : (t.next?.station.name ?? 'Charleroi'),
                    t.observation ? tr('Position TEC') : tr('Position estimée'),
                  )}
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
                {pin.kind === 'you' ? (
                  <span />
                ) : (
                  <MapPin size={36} strokeWidth={2.2} fill="currentColor" />
                )}
                {pin.label && <strong>{pin.label}</strong>}
              </div>
            ))}
          </div>,
          map.getCanvasContainer(),
        )}
      {map && props.rider && !visit && !props.pinMode && (
        <RiderMarker map={map} fix={props.rider} reduced={settings.reduceMotion} />
      )}
      {props.transit?.cabin && (
        <CabDialog
          session={props.transit.cabin}
          map={local?.style ? undefined : map}
          settings={settings}
        />
      )}
      {map && props.transit && !props.transit.cabin && (
        <TransitLayer
          map={map}
          view={props.transit}
          labels={settings.stationLabels}
          reduced={settings.reduceMotion || props.suspended}
          suspended={props.suspended || screen === 'panel'}
        />
      )}
      {props.pinMode && (
        <div className="pick-banner">
          <button className="icon-btn" onClick={() => props.onPick()} aria-label={tr('Annuler')}>
            <X />
          </button>
          <strong>{picked ? tr('Utiliser ce point ?') : tr('Choisis un point sur la carte')}</strong>
          {picked && (
            <button
              className="icon-btn brand-bg"
              onClick={() =>
                props.onPick({
                  name: tr('Point sur la carte'),
                  coord: picked,
                  source: 'pin',
                  detail: picked[1].toFixed(5) + ', ' + picked[0].toFixed(5),
                })
              }
              aria-label={tr('Valider ce point')}
            >
              <Check />
            </button>
          )}
        </div>
      )}
      {mapLoading && surface && !error && !local?.style && (
        <p className="map-error map-wait" role="status">
          {tr('Chargement de la carte…')}
        </p>
      )}
      {surface === null && !error ? (
        <p className="map-error" role="status">
          {tr('Rétablissement de la carte…')}
        </p>
      ) : (
        (error || !!local?.style) && (
          <div className="map-error" role="status">
            <span>
              {error
                ? tr('Vue 3D indisponible sur ce navigateur.')
                : tr(navigator.onLine ? 'Plan simplifié' : 'Plan hors connexion')}
            </span>
            {(error || navigator.onLine) && (
              <button type="button" onClick={retryMap}>
                {tr('Réessayer')}
              </button>
            )}
          </div>
        )
      )}
      {CityTour && visit && map && !onboard && !props.pinMode && (
        <CityTour
          map={map}
          open={(stop) => {
            setVisit(undefined)
            props.onStation(stop)
          }}
          visit={visit}
          step={showPlace}
          close={leaveTour}
          suspended={toolsOpen || props.suspended}
        />
      )}
      <div className="map-tools" aria-label={tr('Outils cartographiques')} ref={toolBox}>
        {screen !== 'desktop' && (
          <button
            className="isolate tools-toggle"
            type="button"
            aria-label={tr('Options de la carte')}
            aria-expanded={toolsOpen}
            aria-controls="map-options"
            onClick={() => setToolsOpen(!toolsOpen)}
          >
            {toolsOpen ? <X size={21} /> : <Layers3 size={22} />}
          </button>
        )}
        <div
          className="map-options"
          id="map-options"
          hidden={screen !== 'desktop' && !toolsOpen}
          onClick={() => setToolsOpen(false)}
        >
          <button
            className="isolate"
            aria-label={regional ? tr('Recentrer') : tr('Recentrer sur Charleroi')}
            title={regional ? tr('Recentrer') : tr('Recentrer sur Charleroi')}
            onClick={props.transit?.reset ?? goHome}
          >
            <Compass size={23} style={{ transform: `rotate(${-45 - bearing}deg)` }} />
            {screen !== 'desktop' && tr('Recentrer')}
          </button>
          <button
            className="isolate dim"
            aria-label={threeD ? tr('Afficher la carte en 2D') : tr('Afficher la carte en 3D')}
            title={threeD ? tr('Passer en 2D') : tr('Passer en 3D')}
            onClick={() => {
              setVisit(undefined)
              if (threeD !== settings.threeD) map?.easeTo({ ...mapView(!threeD), duration: motion })
              props.setView(!threeD)
            }}
          >
            <Box size={18} />
            {screen !== 'desktop' && tr('Passer en') + ' '}
            {threeD ? '2D' : '3D'}
          </button>
          {!regional && (city.current || engine) && !onboard && !props.pinMode && (
            <button
              type="button"
              className="isolate visit-city"
              aria-label={tr('Stations 3D')}
              title={tr('Stations 3D')}
              aria-pressed={!!visit}
              onClick={() => (visit ? leaveTour() : showPlace())}
            >
              <Building2 size={19} />
              {screen !== 'desktop' && tr('Stations 3D')}
            </button>
          )}
          <button
            className="isolate"
            title={tr('Voir tout le réseau')}
            aria-label={tr('Voir tout le réseau')}
            onClick={() => {
              setVisit(undefined)
              pan()
              if (map)
                moveTo(
                  map,
                  {
                    points: regional
                      ? [
                          [2.55, 49.5],
                          [6.38, 51.5],
                        ]
                      : stations.map((s) => s.coord),
                  },
                  settings,
                  props,
                )
            }}
          >
            <Maximize2 size={19} />
            {screen !== 'desktop' && tr('Tout le réseau')}
          </button>
        </div>
        <div className="zoom isolate">
          <button
            aria-label={tr('Zoom avant')}
            onClick={() => {
              zoomGesture()
              map?.zoomIn({ duration: motion / 2 })
            }}
          >
            <Plus />
          </button>
          <button
            aria-label={tr('Zoom arrière')}
            onClick={() => {
              zoomGesture()
              map?.zoomOut({ duration: motion / 2 })
            }}
          >
            <Minus />
          </button>
        </div>
        <button
          className={'isolate gps-btn' + (props.follow ? ' following' : '')}
          onClick={props.transit?.locate ?? props.onLocate}
          aria-label={tr(focus?.rider && !props.rider ? 'Recherche du signal GPS…' : 'Me localiser')}
          title={tr(focus?.rider && !props.rider ? 'Recherche du signal GPS…' : 'Me localiser')}
          aria-busy={!!focus?.rider && !props.rider}
        >
          {props.follow ? <LocateFixed /> : <Crosshair />}
        </button>
      </div>
      <div className="credits" hidden={!!engine}>
        {engine ? null : local?.style ? (
          <>
            <span>{tr('Plan local')}</span> · <CityCredits />
          </>
        ) : (
          <FreeMapCredits>
            <CityCredits />
          </FreeMapCredits>
        )}
      </div>
    </div>
  )
}
