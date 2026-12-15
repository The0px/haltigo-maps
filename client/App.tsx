import { prepareLocalNetwork } from './offline'
import { locale, tr } from '../shared/i18n'
import { TransitPanel } from './transit/TransitPanel'
import { Welcome } from './components/Welcome'
import { cities, isHomeCity, localMap } from './regions'
import { charleroi } from './transit/filtering'
import { NetworkLines, type TripDraft } from './transit/Filters'
import type { TransitFilter } from '../shared/transit'
import { distance, inBelgium, normalize } from '../shared/geo'
import { useFavourites } from './transit/useFavourites'
import { localStop } from './transit/favorites'
import { HomeIdentity, SourceLink, TopControls } from './components/HomeControls'
import type { TransitDisplay } from './transit/TransitLayer'
import { useLanguage } from './language'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ChevronUp,
  Eye,
  Info,
  Map as MapIcon,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  Radio,
  X,
} from 'lucide-react'
import { readStored, useNetwork, useClock, useStored } from './data'
import { preferencesFor, type Preferences } from './preferences'
import { useReducedMotion, useSlide } from './motion'
import { useModalOpen } from './components/Modal'
import { PreferencesModal } from './components/Preferences'
import { fresh, type Timetable, type Departure, type Train, type Visit } from '../shared/metro'
import type { Line, Station, Place, Walk } from '../shared/types'
import {
  linePath,
  requiresPreview,
  refreshRide,
  remainingJourney,
  type Continuation,
  type Ride,
} from '../shared/journey'
import { previewTime, rideProgress, type Progress } from '../shared/tracking'
import { estimatedTrain, hybridStep, type StationFix, type TrackingState } from './hybrid'
import { useRideSensors } from './rideSensors'
import { arrivalMinute, clock, today } from '../shared/time'
import type { Focus, Pin } from './map/MetroMap'
import { buildRails, railOffset, rideDisplay, underground } from './map/railNetwork'
import { estimatedPlatform, previewCurves, targetPose, trainDrawing, type Drawing } from './map/motion'
import type { Highlight } from './map/rails'
import { Board } from './components/Board'
import { Header } from './components/Common'
import { Grip, MapDock, MapReturn } from './components/MobileSheet'
import { MapAction, phoneView, usePanelScroll, usePhoneLayout } from './mobile'
import { Planner, stationPlace, type Field, type Fields } from './components/Planner'
import { Stations, Schedule } from './components/Schedule'
import { Traffic, About } from './components/Traffic'
import { TimeMenu, type TimeChoice, type TimeMode } from './components/JourneyTime'
import { concerns } from '../shared/alerts'
import { JourneyPanel } from './components/JourneyPanel'
import { RunPanel } from './components/RunPanel'
import { RidePanel } from './components/RidePanel'
import { ResumeWatch } from './components/ResumeWatch'
import { AndroidResume, AndroidTripModal } from './components/AndroidControls'
import { activeRide, android, androidProgress, isAndroid, trackAndroid, useAndroid } from './android'
import type { SavedWatch } from './push'
import { useRoutes } from './routing'
import { footPoint } from './city/access'
import type { OpenWalk, WalkPlan } from './walk/course'
import { WalkNavigation } from './walk/WalkNavigation'
import { asPlace, useLocation, useReroute } from './location'
import { Startup } from './components/Startup'
import './panels.css'

const Cabin = lazy(() =>
  import('./cab/Cabin').catch(() => ({
    default: () => (
      <div role="status" className="map-pending">
        {tr('Cabine indisponible. Vérifie ta connexion puis rouvre Haltigo Maps.')}
      </div>
    ),
  })),
)
function MissingMap({ onFirstMap }: { onFirstMap?: () => void }) {
  useEffect(() => onFirstMap?.(), [onFirstMap])
  return (
    <p role="status" className="map-pending">
      {tr('Carte indisponible. Les horaires restent accessibles.')}
    </p>
  )
}
const MetroMap = lazy(() =>
  import('./map/MetroMap').then((m) => ({ default: m.MetroMap })).catch(() => ({ default: MissingMap })),
)
type Page =
  | 'home'
  | 'planner'
  | 'timetable'
  | 'stations'
  | 'saved'
  | 'run'
  | 'routes'
  | 'ride'
  | 'traffic'
  | 'about'
const previewTick = 500

function usePreferences() {
  return useStored<Partial<Preferences>>('preferences', {})
}
type WorkspaceProps = {
  preferences: ReturnType<typeof usePreferences>
  device: ReturnType<typeof useAndroid>
}

function Home({
  preferences,
  tt,
  offline,
  country,
  switchMode,
  device,
  loadingLocal,
  prepareMetro,
  localError,
  onFirstMap,
}: WorkspaceProps & {
  country: boolean
  loadingLocal: boolean
  prepareMetro: () => void
  localError: string
  switchMode: (next: 'local' | 'belgium') => void
  onFirstMap?: () => void
  tt: Timetable
  offline: boolean
}) {
  const [atlas, publish] = useState<TransitDisplay | null>(null)
  const [walkPlan, setWalkPlan] = useState<WalkPlan>()
  // Marker interpolation runs separately. A network overview does not need
  // a complete React redraw every second, unlike guidance and live journeys.
  const now = useClock(
    country && !walkPlan && !device?.tracking && !atlas?.segments.length ? 10000 : 1000,
  )
  const tripState = device?.trip
  const [showTracking, setShowTracking] = useState(false)
  const rails = useMemo(() => buildRails(tt), [tt.data])
  const stationFocus = (s: Station): Focus => ({ points: [rails.station(s)], zoom: 15.8 })
  const [saved, storeSettings, storageError] = preferences
  const settings = useMemo(
    () => preferencesFor(tt, { margin: readStored('margin', 60), ...saved }),
    [tt.data, saved],
  )
  const [showSettings, setShowSettings] = useState(false)
  const dialogOpen = useModalOpen()
  const defaultStation = useMemo(() => preferencesFor(tt).homeStation, [tt.data])
  const homeFocus = (id: string): Focus =>
    id === defaultStation ? { points: [], home: true } : stationFocus(tt.data.stations[id])
  const [line, setLine] = useState<Line | undefined>(settings.homeLine || undefined)
  const [stationId, setStationId] = useState(settings.homeStation)
  const [networks, setNetworks] = useState<TransitFilter>({ operator: settings.homeOperator })
  const nationalDraft = useRef<TripDraft>({})
  const localDraft = useRef<(TripDraft & { line?: Line }) | undefined>(undefined)
  const { margin } = settings
  const [active, setActive] = useState<Field>()
  const [picking, setPicking] = useState<Field>()
  const [fields, setFields] = useState<Fields>({})
  const phone = usePhoneLayout()
  const [minimized, minimize] = useState(() => isAndroid() && !country && !device?.tracking)
  const [focus, setFocus] = useState<Focus | undefined>(() =>
    country
      ? { points: [localMap(networks, settings.homeCity)], zoom: 14.1, instant: true }
      : settings.homeStation === defaultStation
        ? undefined
        : { ...homeFocus(settings.homeStation), instant: true },
  )
  const [preview, setPreview] = useState<number | null>(() =>
    settings.autoPreview ? tt.servicePreview(now) : null,
  )
  const [auto, setAuto] = useState(preview !== null)
  const [playing, setPlaying] = useState(false)
  const [arriveBy, setArriveBy] = useState<number>()
  const [showTime, setShowTime] = useState<TimeMode>()
  const [history, pages] = useState<Page[]>(['home'])
  const [recent, setRecent] = useState<Place[]>([])
  const [selected, setSelected] = useState<Ride>()
  const [cab, setCab] = useState(false)
  const [wide, setWide] = useState(false)
  const [spectator, setSpectator] = useState(false)
  const [rate, setRate] = useState(10)
  const [testGuide, setTestGuide] = useState(false)
  const [resumed, setResumed] = useState<SavedWatch>()
  const [simulation, setSimulation] = useState<number>()
  const [continuation, setContinuation] = useState<Continuation>()
  const [arrival, setArrival] = useState<Progress>()
  const [stationFix, setStationFix] = useState<StationFix>()
  const [notice, setNotice] = useState('')
  const savedPlaces = useFavourites(tt.data.stations, now, setNotice)
  const favorites = savedPlaces.local
  useEffect(() => {
    if (localError) setNotice(localError)
  }, [localError])
  const [requesting, setRequesting] = useState(false)
  const [walking, setWalking] = useState(false)
  const [walkOrigin, setWalkOrigin] = useState<Place>()
  const [following, follow] = useState(false)
  const [pinBackup, setPinBackup] = useState<Focus>()
  const reduced = useReducedMotion(settings.reduceMotion)
  const sidebar = useSlide<HTMLElement>(history.length)
  const current = history.at(-1)!
  const regional = country && current === 'home'
  const homePage = current === 'home' || current === 'planner'
  const editing = phone && (current === 'planner' || (current === 'home' && !!active))
  const onboard = current === 'ride'
  const inCab = onboard && cab
  const immersive = inCab && wide
  const guidance = onboard || (current === 'routes' && walking)
  const screen = phoneView({
    phone,
    picking: !!picking,
    home: current === 'home',
    minimized: minimized || immersive,
    searching: !!active,
  })
  const mapOnly = screen === 'map'
  const showMap = () => {
    if (phone) minimize(true)
  }
  const expand = () => minimize(false)
  const sim = onboard && simulation !== undefined
  const frameTime = sim && rate === 1 ? 1000 : previewTick
  const inRoutes = history.includes('routes')
  const station = tt.data.stations[stationId] ?? Object.values(tt.data.stations)[0]
  const connected = !offline && fresh(tt.live?.vehicles, now, 125) && !tt.live?.vehicles.error
  const ride = useMemo(() => refreshRide(tt, selected), [tt, selected])
  const previewEnd = sim && ride ? previewTime(ride, ride.to) : undefined
  const personal =
    onboard &&
    !sim &&
    !spectator &&
    !arrival &&
    ride &&
    !ride.run.cancelled &&
    !ride.from.skipped &&
    !ride.to.skipped
      ? ride.run.key
      : undefined
  const wantsFix = walking || !!personal || !!walkPlan?.live
  const mapLocation = !onboard && !walkPlan && !(regional && atlas?.cabin) && !showSettings
  const location = useLocation(wantsFix, mapLocation, device)
  const { fix, point } = location
  const { error: gpsError, retry } = location
  useEffect(() => {
    if (!focus?.rider || !point || screen === 'panel' || point.accuracy > 100) return
    // Panning replaces this focus, but the independent blue dot keeps moving.
    setFocus((prev) =>
      prev?.rider &&
      distance(prev.points[0], point.coord) >= Math.max(2, Math.min(point.accuracy * 0.25, 8))
        ? { points: [point.coord], tracking: true, rider: true }
        : prev,
    )
  }, [point, focus?.rider, screen])
  const routeFields = walking && walkOrigin ? { ...fields, origin: walkOrigin } : fields
  const earliest = arriveBy == null ? (preview ?? now) : now
  const state = useRoutes(
    tt,
    earliest,
    routeFields,
    line,
    inRoutes,
    margin,
    walking,
    fix,
    arriveBy,
    settings.pace,
  )
  // An arrival deadline is not the time at which the tram is boarded. Preview
  // the planned ride at its departure while keeping nearby departures live.
  const boarding = state.selected?.board
  const mapPreview =
    arriveBy != null && inRoutes
      ? !walking && boarding != null && boarding > now + 600
        ? boarding
        : null
      : preview
  const at = (onboard ? (simulation ?? now) : mapPreview) ?? now
  const timed = onboard ? sim : mapPreview !== null
  const timeline = useMemo(
    () => (regional ? [] : tt.trains(at, timed).filter((t) => timed || !!t.observation)),
    [regional, tt, at, timed],
  )
  const transfer = useMemo(() => refreshRide(tt, continuation?.next), [tt, continuation])
  const tracked = current === 'run' || onboard ? ride : undefined
  const train = tracked && timeline.find((t) => t.key === tracked.run.key)
  const visibleLine = tracked?.run.line ?? line
  const track = ride && rails.tracks[ride.run.trip.pattern]
  const sensors = useRideSensors(device?.tracking ? undefined : personal, settings.sensors)
  const nativeProgress =
    onboard && !sim && !spectator && ride ? androidProgress(tt, ride, tripState) : undefined
  const previous = useRef<TrackingState | undefined>(undefined)
  const stateAt =
    onboard && ride && track && !arrival && !sim && !nativeProgress
      ? hybridStep(
          {
            tt,
            ride,
            rail: track,
            at,
            fix: spectator ? undefined : fix,
            vehicle: train?.observation,
            motion: sensors.reading,
            station: stationFix,
          },
          previous.current,
        )
      : undefined
  const progress =
    onboard && ride
      ? (nativeProgress ??
        arrival ??
        stateAt?.progress ??
        rideProgress(tt, ride, at, undefined, undefined, undefined, sim))
      : undefined
  useLayoutEffect(() => {
    previous.current = stateAt
  }, [stateAt])
  const projected = nativeProgress ?? (progress?.source === 'hybrid' ? progress : undefined)
  const trains = useMemo(() => {
    if (onboard && tracked) {
      if (projected && track) return [estimatedTrain(tracked, projected, track)]
      if (train) return [train]
      if (sim)
        return [
          {
            ...tt.estimate(tracked.run, at),
            run: tracked.run,
            key: tracked.run.key,
            line: tracked.run.line,
          },
        ]
      return []
    }
    if (current === 'routes' && state.selected)
      return timeline.filter((t) => state.selected!.rides.some((r) => r.run.key === t.key))
    return timeline.filter((t) => !visibleLine || t.line === visibleLine)
  }, [
    timeline,
    visibleLine,
    train,
    onboard,
    tracked,
    sim,
    at,
    tt,
    current,
    state.selected,
    projected,
    track,
  ])
  const curves = useMemo(
    () => (sim && ride && track ? previewCurves(tt, ride, track) : []),
    [sim, ride, track, tt],
  )
  const lastDrawings = useRef(new Map<string, Drawing>())
  const drawings = useMemo(() => {
    const targets = new Map<string, Drawing>()
    for (const t of trains)
      targets.set(t.key, trainDrawing(t, rails, at, !reduced, lastDrawings.current.get(t.key)))
    return targets
  }, [trains, rails, at, reduced])
  useLayoutEffect(() => {
    lastDrawings.current = drawings
  }, [drawings])
  const drawing = tracked && drawings.get(tracked.run.key)
  const position = drawing?.pose
  const estimatedStop = train && drawing && estimatedPlatform(train, drawing)
  const offset =
    track && progress && (progress.source !== 'tec' || position?.rail !== track)
      ? railOffset(track, progress.offset)
      : position?.rail && position.rail === track
        ? position.offset
        : undefined
  const reading =
    track && progress && offset != null ? rideDisplay(track, progress, offset, estimatedStop) : undefined
  const tunnel =
    tracked && track && offset != null && underground(track, offset) && progress?.source !== 'outside'
      ? track
      : undefined
  const tunnelMap = settings.tunnelMode ? tunnel : undefined
  const followPoint =
    progress && track && offset != null && progress.source !== 'outside'
      ? track.path.at(offset)
      : progress?.coord
  useEffect(() => {
    if (
      !arrival &&
      progress?.observed &&
      progress.completed &&
      ride &&
      !ride.run.cancelled &&
      !ride.from.skipped &&
      !ride.to.skipped
    )
      setArrival(progress)
  }, [progress, arrival, ride])
  const hasAlerts = useMemo(() => concerns(tt, now).length > 0, [tt])
  useReroute(
    walking && !state.atStation,
    fix,
    routeFields.origin?.coord,
    state.walkState?.source === 'off-route',
    setWalkOrigin,
    !!walkPlan,
  )

  function push(p: Page) {
    setShowTime(undefined)
    setActive(undefined)
    minimize(p === 'ride')
    setPlaying(false)
    pages((prev) => (prev.at(-1) === p ? prev : [...prev, p]))
  }
  function back() {
    setShowTime(undefined)
    expand()
    setActive(undefined)
    setPlaying(false)
    follow(false)
    if (current === 'routes') setWalking(false)
    if (onboard) {
      setArrival(undefined)
      setSimulation(undefined)
    }
    if (current === 'run' && history.at(-2) === 'timetable') setFocus(stationFocus(station))
    if (history.length > 1) pages((h) => h.slice(0, -1))
  }
  function home(clear = false) {
    pages(['home'])
    setPlaying(false)
    setShowTime(undefined)
    setActive(undefined)
    expand()
    setWalking(false)
    follow(false)
    if (clear) {
      setArriveBy(undefined)
      setFocus(homeFocus(settings.homeStation))
      setLine(settings.homeLine || undefined)
      setStationId(settings.homeStation)
      setFields({})
    }
  }
  function planFromHome() {
    home()
    if (phone) pages(['home', 'planner'])
  }
  function applySettings(value: Preferences) {
    const next = preferencesFor(tt, value)
    storeSettings(next)
    if (isAndroid())
      android({
        type: 'preferences',
        sensors: next.sensors,
        voice: next.voice,
        stops: next.alertMode === 'all',
      })
    if (next.homeCity !== settings.homeCity && !country && current === 'home' && !device?.tracking) {
      openNetworks({ operator: next.homeOperator }, false, next.homeCity)
    } else if (next.homeStation !== settings.homeStation || next.homeLine !== settings.homeLine) {
      setLine(next.homeLine || undefined)
      setStationId(next.homeStation)
      setFocus(homeFocus(next.homeStation))
    }
    if (next.autoPreview !== settings.autoPreview && (auto || preview === null)) {
      const sample = next.autoPreview ? tt.servicePreview(now) : null
      setAuto(sample !== null)
      setPreview(sample)
    }
    if (!storageError) setNotice(tr('Paramètres enregistrés'))
  }
  useEffect(() => {
    if (storageError)
      setNotice(tr('Stockage indisponible. Tes réglages restent actifs pendant cette session.'))
  }, [storageError])
  function setWhen(t: number | null, mode: TimeMode = 'depart') {
    const by = mode === 'arrive' && t != null
    const mapTime = by ? (walking || !settings.autoPreview ? null : tt.servicePreview(now)) : t
    setArriveBy(by ? t : undefined)
    setAuto(by && mapTime !== null)
    setPreview(mapTime)
    setPlaying(false)
    state.selectJourney('')
    if (current === 'run' || current === 'timetable') {
      if (inRoutes && fields.destination) {
        pages((h) => h.slice(0, h.lastIndexOf('routes') + 1))
        expand()
      } else if (by) planFromHome()
      else home()
    } else if (by && current === 'routes' && !fields.destination) {
      planFromHome()
      setActive('destination')
    } else if (by && current === 'home' && phone) push('planner')
    if (t !== null && walking && !by) setWalking(false)
  }
  function changeLine(l?: Line) {
    setLine(l)
    if (l && !station.lines.includes(l)) {
      const nearby = tt.closest(fields.origin?.coord ?? station.coord, l)[0]
      if (nearby) setStationId(nearby.id)
    }
    setActive(undefined)
  }
  function openMetro(line: Line | undefined, draft: TripDraft) {
    localDraft.current = { ...draft, line }
    switchMode('local')
  }
  useLayoutEffect(() => {
    const draft = localDraft.current
    if (country || !draft) return
    localDraft.current = undefined
    const toLocal = (p?: Place) => {
      if (p?.source !== 'station') return p
      const closest = tt
        .closest(p.coord, undefined, true)
        .find((s) => distance(p.coord, s.coord) < 350 && normalize(p.name).endsWith(normalize(s.name)))
      return closest ? stationPlace(closest) : p
    }
    home(true)
    const origin = toLocal(draft.from)
    setFields({ origin, destination: toLocal(draft.to) })
    setLine(draft.line)
    const chosen = tt.data.stations[settings.homeStation]
    if (draft.line && !chosen.lines.includes(draft.line)) {
      const nearest = tt.closest(origin?.coord ?? chosen.coord, draft.line)[0]
      if (nearest) setStationId(nearest.id)
    }
    if (draft.planning && phone) pages(['home', 'planner'])
    if (draft.at) setWhen(draft.at, draft.mode)
    else {
      const sample = settings.autoPreview ? tt.servicePreview(now) : null
      setAuto(sample !== null)
      setPreview(sample)
    }
  }, [country])
  function openNetworks(filter: TransitFilter, saved = false, city = settings.homeCity) {
    nationalDraft.current = {
      saved,
      from: fields.origin,
      to: fields.destination,
      mode: arriveBy != null ? 'arrive' : 'depart',
      at: arriveBy ?? (!auto ? (preview ?? undefined) : undefined),
      planning: current === 'planner',
    }
    home(true)
    setNetworks(filter)
    setFocus({ points: [localMap(filter, city)], zoom: 14.1 })
    switchMode('belgium')
  }
  const filters = (
    <NetworkLines
      nearMetro
      filter={charleroi}
      change={openNetworks}
      lines={tt.lines}
      line={line}
      metro={changeLine}
    />
  )
  function selectStation(s: Station) {
    if (onboard) {
      follow(false)
      setFocus(stationFocus(s))
      return
    }
    if (picking) return
    expand()
    setStationId(s.id)
    if (line && !s.lines.includes(line)) setLine(undefined)
    if (current === 'stations' || current === 'saved') {
      const prev = history.slice(0, -1)
      pages(prev.at(-1) === 'timetable' ? prev : [...prev, 'timetable'])
    } else if (homePage) {
      setActive(undefined)
      if (phone) push('timetable')
    } else if (current !== 'timetable') push('timetable')
    setFocus(stationFocus(s))
  }
  function choose(f: Field, p: Place) {
    expand()
    setFields((v) => ({ ...v, [f]: p }))
    setActive(undefined)
    setPicking(undefined)
    if (p.source !== 'gps' && p.source !== 'google')
      setRecent((v) => [p, ...v.filter((t) => t.name !== p.name || t.detail !== p.detail)].slice(0, 5))
    if (f === 'origin') {
      const near = tt.closest(p.coord, line)[0]
      if (near) setStationId(near.id)
    }
    const other = fields[f === 'origin' ? 'destination' : 'origin']
    setFocus({ points: other ? [p.coord, other.coord] : [p.coord], zoom: 15.8 })
  }
  function useStation(field: Field) {
    planFromHome()
    choose(field, stationPlace(station))
    const other = field === 'origin' ? 'destination' : 'origin'
    if (!fields[other]) setActive(other)
  }
  function chooseOnMap(field: Field) {
    setActive(undefined)
    setPicking(field)
    setPinBackup(focus)
  }
  async function gps(field?: Field) {
    if (onboard && followPoint) {
      follow(true)
      setFocus({ points: [followPoint], zoom: 16.5 })
      return
    }
    if (requesting) return
    setRequesting(true)
    try {
      const pos = await location.current()
      if (!inBelgium(pos.coord)) throw Error(tr('Aucun arrêt à proximité.'))
      const p = asPlace(pos)
      if (field) choose(field, p)
      else {
        setFocus({ points: [p.coord], zoom: 16.3, rider: true })
        const near = tt.closest(p.coord, line)[0]
        if (near) setStationId(near.id)
        setNotice(tr(pos.accuracy > 50 ? 'Position approximative' : 'Position trouvée'))
      }
    } catch (e) {
      setNotice((e as Error).message)
    } finally {
      setRequesting(false)
    }
  }
  function routeAfter(r: Ride): Continuation | undefined {
    const destination = fields.destination
    const planned = remainingJourney(r, state.selected, state.details?.fromStation, destination?.name)
    if (planned) return planned
    // A just-boarded tram has left the forward search, but its destination is still known.
    if (current === 'routes' && arriveBy != null && destination?.station === r.to.station.id)
      return { destination: destination.name, target: { by: arriveBy, walkSeconds: 0 } }
  }
  function chooseRide(r: Ride, after = routeAfter(r)) {
    setContinuation(after)
    setSelected(r)
    setWalking(false)
    push('run')
    const t = timeline.find((t) => t.key === r.run.key)
    follow(!!t)
    setFocus(
      t
        ? { points: [(drawings.get(t.key)?.pose ?? targetPose(t, rails)).coord], zoom: 16.6 }
        : { points: linePath(rails, r).coords },
    )
  }
  function depart(d: Departure) {
    chooseRide({ run: d.run, from: d.visit, to: d.run.visits.at(-1)! })
  }
  function selectTrain(t: Train) {
    if (onboard || picking) return
    if (!t.run) {
      setNotice(tr('Rame') + ' ' + t.line + (' ' + tr('· horaires de cette course indisponibles.')))
      setFocus({ points: [targetPose(t, rails).coord], zoom: 16 })
      return
    }
    const index = Math.min(
      t.run.visits.length - 2,
      t.current?.index ?? Math.max(0, (t.next?.index ?? t.run.visits.length - 1) - 1),
    )
    chooseRide({ run: t.run, from: t.run.visits[index], to: t.run.visits.at(-1)! })
  }
  function followRide(r: Ride) {
    const next = current === 'run' && selected?.run.key === r.run.key ? continuation : routeAfter(r)
    if (
      isAndroid() &&
      !trackAndroid(
        { rides: next?.next ? [r, next.next] : [r], after: next?.walk, deadline: next?.target?.by },
        settings,
        true,
      )
    ) {
      setNotice(tr('Le suivi écran verrouillé est indisponible pour ce trajet.'))
    }
  }
  function board(r: Ride, watch?: SavedWatch, view: 'ride' | 'cab' | 'voice' | 'resume' = 'ride') {
    const cabOnly = view === 'cab'
    const voicePreview = view === 'voice'
    setTestGuide(voicePreview)
    previous.current = undefined
    setStationFix(undefined)
    setResumed(watch)
    const example =
      voicePreview ||
      (view !== 'resume' && !watch && (requiresPreview(r, now, timed) || (cabOnly && !train)))
    if (!example && view === 'ride') followRide(r)
    setWide(false)
    setCab(cabOnly)
    setSpectator(cabOnly && !example)
    setRate(cabOnly ? 1 : 10)
    if (current !== 'run' || selected?.run.key !== r.run.key || selected.to.index !== r.to.index)
      setContinuation(routeAfter(r))
    setArrival(undefined)
    setSelected(r)
    setWalking(false)
    follow(true)
    setSimulation(example ? previewTime(r, r.from) : undefined)
    setFocus({ points: [rails.station(r.from.station)], zoom: 16.3 })
    push('ride')
    if (voicePreview) expand()
    if (voicePreview || (cabOnly && example && !reduced)) setPlaying(true)
  }
  const lastStage = useRef<string>(undefined)
  const lastTracking = useRef(false)
  useEffect(() => {
    if (!device) return
    const stage = tripState?.stage
    const stageKey = stage && stage + '-' + tripState?.ride?.key
    const changed = stageKey !== lastStage.current
    lastStage.current = stageKey
    if (lastTracking.current && !device.tracking) {
      setShowTracking(false)
      if (walkPlan?.live) setWalkPlan(undefined)
      setWalking(false)
      if (onboard && !sim && !spectator) back()
    }
    lastTracking.current = device.tracking
    if (!changed || !stage || !tripState) return
    if (tripState.ride?.operator) {
      if (stage === 'WAIT') setShowTracking(true)
      return
    }
    const r = activeRide(tt, tripState)
    if ((stage === 'RIDE' || stage === 'ALIGHT') && r) {
      if (walkPlan?.live) setWalkPlan(undefined)
      if (!onboard || selected?.run.key !== r.run.key || sim || spectator) {
        setShowTracking(false)
        board(r, undefined, 'resume')
      }
    } else if (stage === 'WAIT') {
      if (walkPlan?.live) setWalkPlan(undefined)
      if (onboard && !sim && !spectator) back()
      setShowTracking(true)
    } else if (stage === 'WALK' && !tripState.ride && onboard && !sim && continuation?.walk) {
      if (!walkPlan?.live) openWalk('fromStation', true)
    } else if (stage === 'DONE' && walkPlan?.live) {
      setNotice(tr('Tu es arrivé à destination.'))
    }
  }, [device, tt])
  useEffect(() => {
    const show = () => setShowTracking(true)
    window.addEventListener('haltigo-trip', show)
    return () => window.removeEventListener('haltigo-trip', show)
  }, [])
  function testVoice(ride: Ride) {
    board(ride, undefined, 'voice')
  }
  function togglePlay() {
    if (!ride) return
    if (previewEnd != null && at >= previewEnd) setSimulation(previewTime(ride, ride.from))
    setPlaying(!playing)
  }
  function switchView() {
    setWide(false)
    setCab(!inCab)
    follow(true)
  }
  function finishRide(continueTrip = false) {
    if (!ride) return
    setArrival(undefined)
    setSimulation(undefined)
    setContinuation(undefined)
    setSelected(undefined)
    if (sim) {
      if (continueTrip && transfer) {
        follow(false)
        setPlaying(false)
        pages((h) => h.slice(0, -1).filter((p) => p !== 'run'))
        chooseRide(transfer, { ...continuation, next: undefined })
      } else back()
      return
    }
    if (nativeProgress) {
      if (continueTrip && tripState?.stage === 'ALIGHT') android({ type: 'confirm', stage: 'ALIGHT' })
      else android({ type: 'stop' })
    }
    const stop = ride.to.station
    if (!continueTrip) setArriveBy(undefined)
    home()
    setStationId(stop.id)
    setFocus(stationFocus(stop))
    const origin = stationPlace(stop)
    setFields({ origin, destination: continueTrip ? fields.destination : undefined })
    if (continueTrip && transfer) {
      setLine(undefined)
      if (
        transfer.run.cancelled ||
        !transfer.from.board ||
        !transfer.to.alight ||
        now > transfer.from.departure + 30
      ) {
        state.selectStation('')
        setNotice(tr('La correspondance a changé. Recherche du prochain départ.'))
        push('routes')
      } else chooseRide(transfer, { ...continuation, next: undefined })
    }
  }
  function boardFocus(v?: Visit) {
    showMap()
    if (inCab && (!v || !sim)) setCab(false)
    if (v) {
      follow(sim)
      setFocus(stationFocus(v.station))
      return
    }
    const point = followPoint ?? position?.coord ?? train?.position
    if (point) {
      follow(true)
      setFocus({ points: [point], zoom: 16.5 })
    }
  }
  function launchWalk(plan: WalkPlan) {
    setPlaying(false)
    if (plan.live) {
      const approach = plan.leg === 'toStation'
      if (isAndroid()) {
        const toFinish =
          plan.leg === 'fromStation' &&
          (tripState?.stage === 'ALIGHT' || (tripState?.stage === 'WALK' && !tripState.ride))
        if (toFinish && tripState?.stage === 'ALIGHT') android({ type: 'confirm', stage: 'ALIGHT' })
        else if (!toFinish && !(approach && walking && device?.tracking)) {
          const selected = approach ? state.selected : undefined
          const reachable = selected && selected.leave <= now + 3600
          if (
            !trackAndroid(
              {
                before: plan.walk,
                rides: reachable ? selected.rides : undefined,
                after: reachable ? state.details?.fromStation : undefined,
                deadline: plan.arriveBy ?? arriveBy,
              },
              settings,
            )
          ) {
            setNotice(tr('Le suivi écran verrouillé est indisponible pour ce trajet.'))
          }
        }
      }
      if (approach && !walking) {
        setAuto(false)
        setPreview(null)
        setWalkOrigin(undefined)
        if (plan.stationId) state.selectStation(plan.stationId)
        setFocus({ points: plan.walk.path, maxZoom: 17 })
      }
      setWalking(approach)
    }
    setWalkPlan(plan)
  }
  const openWalk: OpenWalk = (leg, live) => {
    const j = state.selected
    if (leg === 'toStation') {
      const walk = state.details?.toStation
      const station = state.accessPoint?.station
      if (!walk || !station) return
      launchWalk({
        leg,
        live,
        walk,
        target: footPoint(station, walk.path[0]),
        stationId: station.id,
        to: station.name,
        start: j?.leave ?? earliest,
        connection: j && { line: j.rides[0].run.line, departure: j.board },
      })
    } else {
      const walk = onboard ? continuation?.walk : state.details?.fromStation
      const to = onboard ? continuation?.destination : fields.destination?.name
      if (!walk || !to) return
      launchWalk({
        leg,
        live,
        walk,
        to,
        target: fields.destination ? footPoint(fields.destination, walk.path[0]) : walk.path.at(-1)!,
        start: onboard && ride ? ride.to.arrival : j ? j.arrival - j.end.duration : now,
        arriveBy: onboard ? continuation?.target?.by : arriveBy,
      })
    }
  }
  function changeWalking() {
    if (!walking) return openWalk('toStation', true)
    if (device?.tracking && (tripState?.stage === 'WALK' || tripState?.stage === 'WAIT'))
      android({ type: 'stop' })
    setWalking(false)
    minimize(false)
  }
  function focusWalk(w: Walk, reveal = false) {
    if (reveal) showMap()
    setFocus({ points: w.path, maxZoom: 17 })
  }
  const markers = useMemo(() => {
    const list: Pin[] = []
    if (onboard && progress) {
      if (progress.source === 'gps' || progress.source === 'outside')
        list.push({ coord: progress.coord, kind: 'you' })
      return list
    }
    if (homePage || current === 'routes') {
      if (fields.origin && !fields.origin.station) {
        if (fields.origin.source !== 'gps' || current === 'routes')
          list.push({ coord: fields.origin.coord, kind: 'start' })
      }
      if (fields.destination && !fields.destination.station)
        list.push({ coord: fields.destination.coord, kind: 'end' })
    }
    return list
  }, [current, fields, progress?.source, progress?.coord[0], progress?.coord[1]])
  const highlights = useMemo(() => {
    const paths: Highlight[] = []
    if (tracked) {
      paths.push(linePath(rails, tracked))
      if (!transfer && continuation?.walk) paths.push({ coords: continuation.walk.path })
    } else if (current === 'routes') {
      for (const r of state.selected?.rides ?? []) paths.push(linePath(rails, r))
      if (state.details?.toStation) paths.push({ coords: state.details.toStation.path })
      if (state.details?.fromStation) paths.push({ coords: state.details.fromStation.path })
    }
    return paths
  }, [
    rails,
    tracked?.run.trip.pattern,
    tracked?.from.index,
    tracked?.to.index,
    current,
    state.selected?.id,
    state.details,
    continuation?.walk,
    !!transfer,
  ])
  const key = state.selected?.id ?? state.accessPoint?.station.id
  function frameJourney() {
    if (current !== 'routes' || !state.details || !state.accessPoint) return
    const points = highlights.flatMap((h) => h.coords)
    if (points.length && !walking) setFocus({ points, maxZoom: 16.7 })
    if (walking && state.atStation) setFocus(stationFocus(state.accessPoint.station))
    else if (points.length && walking && state.details.toStation) focusWalk(state.details.toStation)
    if (!points.length) setFocus(stationFocus(state.accessPoint.station))
  }
  useEffect(frameJourney, [current, key, state.details?.key, state.atStation])
  useEffect(() => {
    if (!followPoint || !following || inCab || screen === 'panel') return
    setFocus({ points: [followPoint], zoom: 16.3, tracking: true })
  }, [!!followPoint, tracked?.run.key, following, inCab, screen])
  usePanelScroll(
    sidebar,
    screen,
    history.length,
    current === 'timetable' ? current + station.id : current,
    !!active,
  )
  useEffect(() => {
    if (!phone) expand()
  }, [phone])
  useEffect(() => {
    if (!playing) return
    if (previewEnd != null && at >= previewEnd) {
      setPlaying(false)
      return
    }
    const step = () => {
      if (ride && previewEnd != null)
        setSimulation((t) =>
          Math.min((t ?? previewTime(ride, ride.from)) + (rate * frameTime) / 1000, previewEnd),
        )
      else setPreview((a) => (a ? a + 2 : null))
    }
    let timer: number | undefined
    const resume = () => {
      window.clearInterval(timer)
      if (!document.hidden) timer = window.setInterval(step, frameTime)
    }
    resume()
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [
    playing,
    sim,
    ride?.from.departure,
    previewEnd,
    rate,
    frameTime,
    previewEnd != null && at >= previewEnd,
  ])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(''), 6500)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (regional || e.key !== 'Escape' || e.defaultPrevented || showTime || showSettings || walkPlan)
        return
      if (picking || active || immersive || inCab || mapOnly || current !== 'home') e.preventDefault()
      if (picking) setPicking(undefined)
      else if (active) setActive(undefined)
      else if (immersive) setWide(false)
      else if (inCab) switchView()
      else if (mapOnly) expand()
      else if (current !== 'home') back()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  })
  const toggleFavorite = (id: string) => savedPlaces.toggle(localStop(tt.data.stations[id]))
  useEffect(() => {
    if (regional || !auto || onboard || !homePage) return
    const proposed = tt.servicePreview(now)
    if (proposed === null) {
      setAuto(false)
      setPlaying(false)
    }
    if (!playing || proposed === null) setPreview(proposed)
  }, [tt, auto, onboard, current, regional])
  const openTime = (mode: TimeMode) => {
    setShowTime(mode)
    setPlaying(false)
    setActive(undefined)
  }
  const timeButton = () => openTime(arriveBy == null ? 'depart' : 'arrive')
  const timing: TimeChoice = {
    now,
    departure: arriveBy == null ? preview : (state.selected?.leave ?? arriveBy),
    arriveBy,
    open: openTime,
  }
  const actionProps = { tt, at, now }
  const currentStop = onboard
    ? reading?.stop?.station.id
    : tracked
      ? (estimatedStop?.station.id ?? tracked.from.station.id)
      : current === 'routes'
        ? state.accessPoint?.station.id
        : station.id
  const mapVisible = screen !== 'panel'
  const showPreview = timed && homePage && !active && mapVisible
  const showDirect = !timed && homePage && !active && mapVisible
  const hasEstimates = trains.some((t) => !t.observation)
  const hasReported = trains.some((t) => !!t.observation)
  const openPlanner = () => push('planner')
  const hasMapAction = phone && ['routes', 'run', 'ride', 'timetable'].includes(current)
  const revealMap = () => {
    if (current === 'routes') frameJourney()
    if (current === 'timetable') setFocus(stationFocus(station))
    showMap()
  }
  const collapse = () => {
    if (active) setActive(undefined)
    else if (hasMapAction) revealMap()
    else if (current === 'home') showMap()
    else back()
  }
  const stationSummary = current === 'timetable'
  const tripTitle =
    current === 'run'
      ? ride?.to.station.name
      : (fields.destination?.name ?? state.accessPoint?.station.name)
  const trip = state.selected
  const summary = stationSummary
    ? tr('Horaires de la station')
    : current === 'run'
      ? tr('Détail du métro')
      : trip
        ? tr('Départ') +
          ' ' +
          clock(trip.leave) +
          (' ' + tr('· Arrivée') + ' ') +
          clock(arrivalMinute(trip.arrival))
        : tr('Mon itinéraire')
  const destinationId =
    tracked?.to.station.id ??
    (current === 'routes' ? state.selected?.end.station.id : fields.destination?.station)
  return (
    <div
      className={'app' + (active ? ' searching' : '') + (picking ? ' pinning' : '')}
      inert={!!onFirstMap}
      data-transit={regional ? '' : undefined}
      data-screen={screen}
      data-page={current}
      data-cab={inCab ? '' : undefined}
      data-immersive={immersive ? '' : undefined}
    >
      <div
        data-map-surface=""
        className="map-stage"
        inert={!mapVisible}
        aria-hidden={!mapVisible || undefined}
      >
        <Suspense
          fallback={
            <div role="status" className="map-pending">
              {inCab ? tr('Ouverture de la cabine…') : tr('Chargement de la carte…')}
            </div>
          }
        >
          {inCab && track && ride && progress && reading && offset != null ? (
            <Cabin
              tt={tt}
              at={at}
              rail={track}
              ride={ride}
              offset={offset}
              source={progress.source}
              reading={reading}
              underground={!!tunnel}
              preview={sim}
              reduced={reduced}
              active={mapVisible && !dialogOpen}
              interval={reduced ? 0 : sim ? (playing ? frameTime : 0) : 1000}
              stopping={!!drawing?.pause}
            />
          ) : (
            <MetroMap
              startCenter={country ? localMap(networks, settings.homeCity) : cities.charleroi.coord}
              transit={regional ? atlas : undefined}
              rider={point}
              onFirstMap={onFirstMap}
              tunnel={tunnelMap}
              tt={tt}
              settings={{ ...settings, reduceMotion: reduced }}
              setView={(threeD) => storeSettings({ ...settings, threeD })}
              line={visibleLine}
              trains={trains}
              drawings={drawings}
              suspended={dialogOpen}
              station={currentStop}
              train={tracked?.run.key}
              focus={focus}
              rails={rails}
              interval={timed ? (playing ? frameTime : 0) : 1000}
              screen={screen}
              onboard={onboard}
              end={destinationId}
              onStation={selectStation}
              onTrain={selectTrain}
              onLocate={() => void gps()}
              highlights={highlights}
              pins={regional ? undefined : markers}
              follow={following || !!focus?.rider}
              followPoint={followPoint}
              onPan={() => {
                follow(false)
                if (focus?.rider) setFocus(undefined)
                if (regional) atlas?.pan()
              }}
              pinMode={!!picking}
              onPick={(p) => {
                if (picking && p) choose(picking, p)
                else setFocus(pinBackup)
                setPicking(undefined)
              }}
            />
          )}
        </Suspense>
        {onboard && mapVisible && (
          <div className={'ride-view' + (tunnelMap || inCab ? ' dark' : '')}>
            <button type="button" className="view-switch" onClick={switchView}>
              {inCab ? <MapIcon size={18} /> : <Eye size={18} />}
              {inCab ? tr('Carte') : tr('Cabine')}
            </button>
            {tunnel && (
              <span className="tunnel-flag">
                <Moon size={15} />
                {tr('Souterrain')}
              </span>
            )}
            {sim && (
              <button
                type="button"
                aria-label={tr('Vitesse de lecture ×') + rate}
                className="play-rate"
                onClick={() => setRate(rate === 1 ? 4 : rate === 4 ? 10 : 1)}
              >
                ×{rate}
              </button>
            )}
            {inCab && (
              <button
                className="wide-cab"
                type="button"
                aria-label={immersive ? tr('Réduire la cabine') : tr('Agrandir la cabine')}
                onClick={() => setWide(!wide)}
              >
                {immersive ? <Minimize size={19} /> : <Maximize size={19} />}
              </button>
            )}
          </div>
        )}
        {immersive && sim && (
          <button
            type="button"
            className="float-play"
            aria-label={playing ? tr('Pause') : tr('Lire le trajet')}
            onClick={togglePlay}
          >
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </button>
        )}
      </div>
      {regional && (
        <TransitPanel
          tt={tt}
          rails={rails}
          prepareMetro={prepareMetro}
          now={now}
          phone={phone}
          loadingLocal={loadingLocal}
          preferences={settings}
          updating={!!device?.update?.version}
          suspended={!!walkPlan || showSettings}
          metro={openMetro}
          lines={tt.lines}
          filter={networks}
          savedPlaces={savedPlaces}
          setFilter={setNetworks}
          draft={nationalDraft.current}
          showSettings={showSettings}
          settings={() => setShowSettings(true)}
          focus={setFocus}
          location={location}
          publish={publish}
          walk={launchWalk}
          feedback={setNotice}
        />
      )}
      {!regional && !picking && (
        <>
          <MapAction.Provider value={hasMapAction ? revealMap : undefined}>
            <aside className="sidebar" ref={sidebar}>
              {phone && (
                <Grip
                  raise={mapOnly ? expand : screen === 'home' ? openPlanner : undefined}
                  lower={mapOnly ? undefined : collapse}
                />
              )}
              {homePage ? (
                <>
                  <section className="card top-card">
                    {editing ? (
                      <Header
                        title={
                          active
                            ? active === 'origin'
                              ? tr('Point de départ')
                              : tr('Destination')
                            : tr('Mon trajet')
                        }
                        onBack={collapse}
                      />
                    ) : (
                      <HomeIdentity
                        region="Charleroi"
                        reset={() => home(true)}
                        saved={!!savedPlaces.all.length}
                        favorites={() =>
                          savedPlaces.all.length > favorites.length
                            ? openNetworks({}, true)
                            : push('saved')
                        }
                        settings={() => {
                          setActive(undefined)
                          setPlaying(false)
                          setShowSettings(true)
                        }}
                        updating={!!device?.update?.version}
                        expanded={showSettings}
                      />
                    )}
                    {!editing &&
                      !mapOnly &&
                      (isAndroid() ? <AndroidResume /> : <ResumeWatch tt={tt} resume={board} />)}
                    {screen === 'home' ? (
                      <MapDock plan={openPlanner} schedule={() => push('timetable')} station={station}>
                        {filters}
                      </MapDock>
                    ) : (
                      !mapOnly && (
                        <Planner
                          line={line}
                          filters={filters}
                          tt={tt}
                          fields={fields}
                          active={active}
                          setActive={setActive}
                          onChoose={choose}
                          onFields={setFields}
                          onGps={(f) => void gps(f)}
                          onPick={chooseOnMap}
                          favorites={favorites}
                          schedule={phone ? undefined : () => push('timetable')}
                          recent={recent}
                          onClear={() => setRecent([])}
                          timing={timing}
                          pace={settings.pace}
                          onWalk={(walk) => {
                            if (!fields.destination) return
                            launchWalk({
                              leg: 'direct',
                              stationId: fields.destination.station,
                              walk,
                              live: false,
                              target: footPoint(fields.destination, walk.path[0]),
                              to: fields.destination.name,
                              start: arriveBy != null ? arriveBy - walk.duration : earliest,
                              arriveBy,
                            })
                          }}
                          onPlan={() => {
                            if (point && fields.origin?.source === 'gps')
                              setFields({ ...fields, origin: asPlace(point) })
                            push('routes')
                          }}
                          requesting={requesting}
                        />
                      )
                    )}
                  </section>
                  {!phone && !active && (
                    <Board
                      {...actionProps}
                      station={station}
                      line={line}
                      selectStation={() => push('stations')}
                      showSchedule={() => push('timetable')}
                      openRun={depart}
                      favorite={favorites.includes(station.id)}
                      toggleFavorite={() => toggleFavorite(station.id)}
                    />
                  )}
                </>
              ) : (
                <section className="card page" hidden={mapOnly && !guidance}>
                  {history.includes('timetable') && (
                    <div className="schedule-view" hidden={current !== 'timetable'}>
                      <Schedule
                        key={station.id}
                        {...actionProps}
                        station={station}
                        line={line}
                        favorite={favorites.includes(station.id)}
                        toggle={() => toggleFavorite(station.id)}
                        onLine={changeLine}
                        onChoose={() => push('stations')}
                        onDepart={depart}
                        onBack={back}
                        onTo={() => useStation('destination')}
                        onFrom={() => useStation('origin')}
                        onFocus={revealMap}
                      />
                    </div>
                  )}
                  {(current === 'saved' || current === 'stations') && (
                    <Stations
                      tt={tt}
                      saved={current === 'saved'}
                      favorites={favorites}
                      select={selectStation}
                      back={back}
                      toggle={toggleFavorite}
                    />
                  )}
                  {current === 'traffic' && (
                    <Traffic
                      tt={tt}
                      now={now}
                      offline={offline}
                      back={back}
                      info={() => push('about')}
                    />
                  )}
                  {current === 'about' && <About tt={tt} now={now} offline={offline} back={back} />}
                  {current === 'routes' && (
                    <JourneyPanel
                      {...actionProps}
                      onLine={(next) => {
                        const id = state.stationId
                        if (next && id && !tt.data.stations[id]?.lines.includes(next))
                          state.selectStation('')
                        state.selectJourney('')
                        changeLine(next)
                      }}
                      line={line}
                      state={state}
                      fields={routeFields}
                      back={back}
                      openRide={chooseRide}
                      testVoice={testVoice}
                      openRun={depart}
                      walking={walking}
                      beginWalk={changeWalking}
                      openWalk={openWalk}
                      gpsError={gpsError}
                      traffic={() => push('traffic')}
                      viewSchedule={(id) => {
                        setStationId(id)
                        setWalking(false)
                        push('timetable')
                      }}
                      margin={margin}
                      setMargin={(value) => {
                        state.selectJourney('')
                        storeSettings({ ...settings, margin: value })
                      }}
                      focusWalk={focusWalk}
                      timing={timing}
                      board={board}
                      preview={timed}
                    />
                  )}
                  {current === 'run' && ride && (
                    <RunPanel
                      {...actionProps}
                      ride={ride}
                      back={back}
                      train={train}
                      estimatedStop={estimatedStop}
                      board={board}
                      chooseRide={chooseRide}
                      cabin={() => board(ride, undefined, 'cab')}
                      testVoice={() => testVoice(ride)}
                      focus={boardFocus}
                      preview={timed}
                    />
                  )}
                  {onboard && ride && progress && reading && (
                    <RidePanel
                      defaults={settings}
                      testGuide={testGuide}
                      resumed={resumed}
                      spectator={spectator}
                      join={() => {
                        previous.current = undefined
                        followRide(ride)
                        setSpectator(false)
                      }}
                      sensors={
                        device?.tracking
                          ? {
                              active: settings.sensors,
                              detail: tripState?.label ?? tr('Localisation en cours…'),
                              toggle: () => {
                                const enabled = !settings.sensors
                                storeSettings({ ...settings, sensors: enabled })
                                android({ type: 'preferences', sensors: enabled })
                              },
                            }
                          : sensors.control
                      }
                      markStation={
                        nativeProgress
                          ? (index) => android({ type: 'correct', key: ride.run.key, index })
                          : sensors.reading
                            ? (index) => setStationFix({ index, time: now })
                            : undefined
                      }
                      key={ride.run.key}
                      now={now}
                      at={at}
                      ride={ride}
                      progress={progress}
                      reading={reading}
                      preview={sim}
                      transfer={transfer}
                      target={continuation?.target}
                      lastWalk={!transfer ? continuation?.walk : undefined}
                      destination={continuation?.destination}
                      openWalk={openWalk}
                      onWalk={(w, reveal) => {
                        follow(false)
                        setCab(false)
                        focusWalk(w, reveal)
                      }}
                      finish={finishRide}
                      back={back}
                      playing={playing}
                      curves={curves}
                      togglePlay={togglePlay}
                      seek={(t) => {
                        follow(true)
                        setPlaying(false)
                        setSimulation(t)
                      }}
                      gpsError={gpsError}
                      retry={retry}
                      focus={boardFocus}
                      following={following}
                    />
                  )}
                </section>
              )}
              {mapOnly &&
                (guidance ? (
                  <button className="expand-view" onClick={expand}>
                    {onboard ? tr('Arrêts et suivi') : tr('Détails de l’itinéraire')}
                    <ChevronUp size={19} />
                  </button>
                ) : (
                  <MapReturn
                    title={
                      homePage
                        ? 'Haltigo Maps'
                        : stationSummary
                          ? station.name
                          : (tripTitle ?? tr('Mon trajet'))
                    }
                    subtitle={homePage ? undefined : summary}
                    line={homePage ? undefined : visibleLine}
                    open={expand}
                  />
                ))}
            </aside>
          </MapAction.Provider>
          {!onboard && mapVisible && (
            <TopControls
              time={{
                at,
                now,
                connected,
                offline,
                preview: timed,
                compact: !phone && current === 'routes',
                onClick: phone || (!homePage && current !== 'routes') ? timeButton : undefined,
              }}
              alerts={hasAlerts}
              traffic={current !== 'traffic' ? () => push('traffic') : undefined}
            />
          )}
          {showTime && (
            <TimeMenu
              days={tt.days}
              choice={timing}
              initial={showTime}
              suggestedArrival={inRoutes ? state.selected?.arrival : undefined}
              select={setWhen}
              close={() => setShowTime(undefined)}
            />
          )}
          {showPreview && (
            <div data-map-surface="" className="preview-toolbar">
              <button
                className="play"
                aria-label={playing ? tr('Pause') : tr('Animer les rames')}
                onClick={() => {
                  setAuto(false)
                  setPlaying(!playing)
                }}
              >
                {playing ? (
                  <Pause size={15} fill="currentColor" />
                ) : (
                  <Play size={15} fill="currentColor" />
                )}
              </button>
              <div>
                <strong>{tr('Rames prévues')}</strong>
                <small>
                  {auto
                    ? today(now) === today(at)
                      ? tr('Avant le début du service')
                      : tr('Service terminé pour aujourd’hui')
                    : tr('Horaires du réseau ·') + ' ' + clock(at)}
                </small>
              </div>
              <button className="live-btn" onClick={() => setWhen(null)}>
                <Radio size={16} />
                {tr('Direct')}
              </button>
            </div>
          )}
          {showDirect &&
            (!trains.length || hasEstimates) &&
            (trains.length ? (
              <button
                data-map-surface=""
                className="preview-toolbar live-caption"
                onClick={() => push('about')}
              >
                {tr(hasReported ? 'Sans point, position estimée' : 'Positions estimées')}
                <Info size={15} />
              </button>
            ) : (
              <div role="status" data-map-surface="" className="preview-toolbar no-service">
                {connected
                  ? tr('Aucune rame') + (line ? ' ' + line : '') + (' ' + tr('signalée'))
                  : tr('Aucun passage prévu')}
              </div>
            ))}
          {!onboard &&
            mapVisible &&
            current !== 'traffic' &&
            current !== 'about' &&
            !(showDirect && trains.length) && (
              <SourceLink open={() => push('about')}>
                LETEC
                {!phone && (
                  <>
                    {' '}
                    · Open Data ·{' '}
                    {new Date(tt.data.published * 1000).toLocaleDateString(locale(), {
                      timeZone: 'Europe/Brussels',
                    })}
                  </>
                )}
              </SourceLink>
            )}
        </>
      )}
      {showSettings && (
        <PreferencesModal
          tt={tt}
          regional={regional}
          initial={settings}
          save={applySettings}
          storageError={storageError}
          close={() => setShowSettings(false)}
        />
      )}
      {showTracking && tripState && (
        <AndroidTripModal
          tt={tt}
          trip={tripState}
          close={() => setShowTracking(false)}
          resume={(r) => board(r, undefined, 'resume')}
        />
      )}
      {walkPlan && (
        <WalkNavigation
          plan={walkPlan}
          now={now}
          fix={fix}
          gpsError={gpsError}
          retry={retry}
          access={state}
          pace={settings.pace}
          keepAwake={settings.keepAwake}
          autoCompass={settings.walkCompass}
          nativeVoice={
            walkPlan.live && device?.tracking
              ? {
                  enabled: settings.voice,
                  toggle: () => {
                    const voice = !settings.voice
                    if (android({ type: 'preferences', voice })) storeSettings({ ...settings, voice })
                  },
                }
              : undefined
          }
          reduced={reduced}
          start={() => launchWalk({ ...walkPlan, live: true })}
          close={(keepTracking) => {
            setWalkPlan(undefined)
            if (
              walkPlan.live &&
              !keepTracking &&
              device?.tracking &&
              (tripState?.stage === 'WALK' || tripState?.stage === 'WAIT')
            )
              android({ type: 'stop' })
            if (walkPlan.live && walkPlan.leg === 'toStation') {
              setWalking(keepTracking)
              minimize(false)
            }
          }}
        />
      )}
      {(notice || requesting) && (
        <div className="toast" role="status">
          {requesting ? tr('Localisation en cours…') : notice}
          {!requesting && (
            <button
              className="icon-btn"
              onClick={() => setNotice('')}
              aria-label={tr('Fermer le message')}
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
export default function App() {
  useLanguage()
  const device = useAndroid()
  const preferences = usePreferences()
  const [saved, store] = preferences
  // An update during a trip should go straight back to guidance.
  const [resumed, resume] = useState(!!device?.tracking)
  useEffect(() => {
    if (device?.tracking) resume(true)
  }, [device?.tracking])
  if (!isAndroid() && !isHomeCity(saved?.homeCity) && !resumed && !device?.tracking)
    return (
      <Welcome
        finish={(city, notifications) =>
          store((old) => ({
            ...old,
            homeCity: city,
            ...(notifications ? { notifications: true } : {}),
            ...(city === 'charleroi' ? {} : { homeOperator: undefined }),
          }))
        }
      />
    )
  return <Workspace device={device} preferences={preferences} />
}

function Workspace({ device, preferences }: WorkspaceProps) {
  const charleroiHome = preferences[0]?.homeCity === 'charleroi'
  const [storedMode, rememberMode] = useStored<'local' | 'belgium'>('network-mode', 'belgium')
  const [network, setMode] = useState<'local' | 'belgium'>(() =>
    // The optional station tour is the only web document launched by the
    // native Android dashboard. It already handled language and permissions.
    (isAndroid() && !device?.tracking) ||
    (charleroiHome && !device?.trip?.ride?.operator && storedMode === 'local')
      ? 'local'
      : 'belgium',
  )
  function switchMode(mode: 'local' | 'belgium') {
    setMode(mode)
    rememberMode(mode)
  }
  const [localOnStart, setLocalOnStart] = useState(
    () =>
      (charleroiHome &&
        navigator.onLine === false &&
        !readStored<unknown[]>('transit-favourites', [])?.length) ||
      (!!device?.tracking && !device.trip?.ride?.operator),
  )
  const country = network === 'belgium' && !localOnStart
  useEffect(() => {
    if (!country) prepareLocalNetwork()
  }, [country])
  const [loadingLocal, loadLocal] = useState(false)
  const { timetable, offline, error, loaded, retry, prepareMetro } = useNetwork(country, loadingLocal)
  useEffect(() => {
    if (!loadingLocal || (!error && !loaded)) return
    loadLocal(false)
    if (loaded) switchMode('local')
  }, [loadingLocal, loaded, error])
  const [ready, setReady] = useState(false)
  const reveal = useCallback(() => setReady(true), [])
  return (
    <>
      <Startup network={!!timetable} ready={ready} error={error} retry={retry} skip={reveal} />
      {timetable && (
        <Home
          preferences={preferences}
          tt={timetable}
          prepareMetro={prepareMetro}
          device={device}
          country={country}
          loadingLocal={loadingLocal}
          localError={country ? error : ''}
          switchMode={(mode) => {
            setLocalOnStart(false)
            if (mode === 'local' && !loaded) {
              retry()
              loadLocal(true)
            } else switchMode(mode)
          }}

          offline={offline}
          onFirstMap={ready ? undefined : reveal}
        />
      )}
    </>
  )
}
