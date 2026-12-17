import { NoticeLinks } from '../components/RiderLinks'
import type { RailNetwork } from '../map/railNetwork'
import { routeSegments } from '../../shared/routeShape'
import type { Timetable } from '../../shared/metro'
import { isCharleroi, metroService } from './metroService'
import { useTunnel } from './useTunnel'
import { GooglePlaces } from '../components/GooglePlaces'
import { cities, cityIds, cityName, localMap } from '../regions'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Clock3,
  CornerUpRight,
  Crosshair,
  MapPin,
  Search,
  X,
} from 'lucide-react'
import { language, locale, tr } from '../../shared/i18n'
import { TripHeader, TripOptions } from '../components/TripOptions'
import { ArrivalStatus } from '../components/JourneyTime'
import { clock, plusDay, today } from '../../shared/time'
import { distance, inBelgium } from '../../shared/geo'
import { paceAdjustment } from '../../shared/walking'
import {
  courseOf,
  displayedCoord,
  forecastDelay,
  nextPassageTime,
  mapVehicle,
  movingService,
  presentationOffset,
  serviceProgress,
  type LineInfo,
  type TransitStop,
  type TransitFilter,
  type RunInfo,
  type MovingService,
  type TransitRequests,
  type DataSource,
} from '../../shared/transit'
import type { Preferences } from '../preferences'
import {
  areaInterval,
  connectionKey,
  journeyChoice,
  journeyPhase,
  liveWindow,
  serviceInterval,
} from './live'
import { MapAction } from '../mobile'
import { useAndroid } from '../android'
import { AndroidResume } from '../components/AndroidControls'
import { followingOnDevice, rideOffset } from './TransitTracking'
import { tripSection, sectionGeometry, type SegmentChoice } from '../../shared/segment'
import type { Line } from '../../shared/types'
import { asPlace, type useLocation } from '../location'
import { useDestinations } from '../useDestinations'
import type { useFavourites } from './useFavourites'
import { placeDetail } from '../components/Planner'
import { Favorite, Header } from '../components/Common'
import { Grip, MapDock } from '../components/MobileSheet'
import { HomeIdentity, SourceLink, TopControls } from '../components/HomeControls'
import { NetworkLines, type TripDraft } from './Filters'
import {
  NetworkPlanner,
  NearbyBoard,
  AreaTraffic,
  draftPlace,
  type Side,
  type Location,
  type Form,
} from './TransitHome'
import { TimeMenu, type TimeMode } from '../components/JourneyTime'
import { ChoiceField } from '../components/ChoiceField'
import { WalkingNotice } from '../components/WalkingNotice'
import { useJourneyWalks } from './journeyWalks'
import type { WalkPlan } from '../walk/course'
import type { Focus } from '../map/MetroMap'
import {
  Alerts,
  Loading,
  operatorLabel,
  modeLabel,
  serviceLabel,
  TransportStop,
  LineBadge,
  TransportTime,
  useTransit,
} from './common'
import { savedDepartures } from './favorites'
import { Departures, JourneyStops, useRoadLayer, LineSummary, Proposal, type WalkClick } from './Details'
import type { TransitDisplay, Segment } from './TransitLayer'
import { coverageFor, type Area } from './coverage'

type Page =
  | { type: 'home' }
  | { type: 'search'; side?: Side }
  | { type: 'about' }
  | { type: 'traffic' }
  | { type: 'saved' }
  | { type: 'board'; stop: TransitStop; at?: number; line?: LineInfo }
  | { type: 'line'; line: LineInfo; at?: number; variant?: number }
  | {
      type: 'trip'
      whole?: boolean
      at?: number
      run: {
        line: Pick<LineInfo, 'operator'>
        ref: string
        day: string
        destination: string
      } & SegmentChoice
    }
  | { type: 'planner' }
  | { type: 'results'; options: TransitRequests['plan'][0] }
const home: Page = { type: 'home' }
const initial: Area = { center: cities.charleroi.coord, radius: 2300, zoom: 14 }
const endpoint = (v: Location) => ('operator' in v ? { stop: v.id } : { coord: v.coord })
const emptyStops: TransitStop[] = []
const emptyVehicles: MovingService[] = []
type Props = {
  tt: Timetable
  rails: RailNetwork
  prepareMetro: () => void
  now: number
  phone: boolean
  loadingLocal: boolean
  preferences: Preferences
  updating: boolean
  suspended: boolean
  metro: (line: Line | undefined, draft: TripDraft) => void
  lines: Line[]
  filter: TransitFilter
  setFilter: (value: TransitFilter) => void
  draft: TripDraft
  savedPlaces: ReturnType<typeof useFavourites>
  showSettings: boolean
  settings: () => void
  focus: (v: Focus) => void
  location: ReturnType<typeof useLocation>
  publish: (data: TransitDisplay) => void
  walk: (plan: WalkPlan) => void
  feedback: (msg: string) => void
}
function Sources({ list }: { list: DataSource[] }) {
  return (
    <div className="be-sources">
      <NoticeLinks />
      <p>
        {tr('Le point vert indique un signal récent. Entre deux relevés, le déplacement est estimé.')}
      </p>
      <p>
        {tr(
          'Les prochains départs de tes favoris sont conservés sur cet appareil jusqu’à 24 h. Le direct et les itinéraires nationaux nécessitent une connexion.',
        )}
      </p>
      <h3>{tr('Vie privée')}</h3>
      <p>
        {tr(
          'Le calcul du trajet utilise les arrêts ou les points choisis. Le serveur reçoit les zones affichées et, si tu utilises « Ma position », les coordonnées nécessaires à ta demande.',
        )}
      </p>
      <h3>{tr('Réseaux')}</h3>
      {list.map((s) => (
        <p key={s.operator}>
          Source:{' '}
          {
            ({ tec: 'LETEC', stib: 'STIB-MIVB', sncb: 'NMBS-SNCB', delijn: 'De Lijn' } as const)[
              s.operator
            ]
          }{' '}
          – Open Data –{' '}
          {new Date(s.published * 1000).toLocaleDateString(locale(), { timeZone: 'Europe/Brussels' })}
        </p>
      ))}
      <p>
        <a
          href="https://opendata.infrabel.be/explore/dataset/lijnsecties/"
          target="_blank"
          rel="noreferrer"
        >
          Infrabel
        </a>{' '}
        · {tr('Tracés ferroviaires indicatifs')} · CC0
      </p>
      <p>
        {tr('Données adaptées par Haltigo Maps.')}{' '}
        <a
          href={'https://data.belgianmobility.io/' + (language() === 'nl' ? 'nl' : 'fr') + '/data.html'}
          target="_blank"
          rel="noreferrer"
        >
          Belgian Mobility
        </a>{' '}
        ·{' '}
        <a target="_blank" rel="noreferrer" href="https://creativecommons.org/licenses/by/4.0/">
          CC BY 4.0
        </a>
      </p>
    </div>
  )
}
export function TransitPanel({
  now,
  phone,
  loadingLocal,
  preferences,
  tt,
  rails,
  prepareMetro,
  updating,
  suspended,
  metro,
  lines,
  filter,
  setFilter,
  draft,
  savedPlaces,
  showSettings,
  settings,
  focus,
  location,
  publish,
  walk,
  feedback,
}: Props) {
  const { pace, margin } = preferences
  const tracked = useAndroid()?.trip
  const ongoing = tracked?.ride
  const [trail, setTrail] = useState<Page[]>(() =>
    draft.saved
      ? [home, { type: 'saved' }]
      : draft.planning && phone
        ? [home, { type: 'planner' }]
        : [home],
  )
  const page = trail.at(-1)!
  const [query, write] = useState('')
  const previousHome = useRef({ operator: preferences.homeOperator, city: preferences.homeCity })
  useEffect(() => {
    const next = { operator: preferences.homeOperator }
    const moved = preferences.homeCity !== previousHome.current.city
    if (moved || preferences.homeOperator !== previousHome.current.operator) {
      if (isHome && !ongoing) {
        setFilter(next)
        limitLine(undefined)
        focus({ points: [localMap(next, preferences.homeCity)], zoom: 14.1 })
      }
    }
    previousHome.current = { ...next, city: preferences.homeCity }
  }, [preferences.homeOperator, preferences.homeCity])
  const savedStops = savedPlaces.all
  const favourites = useMemo(
    () => savedStops.map((stop) => ({ ...stop, name: stop.names?.[language()] || stop.name })),
    [savedStops, language()],
  )
  const [where, setWhere] = useState(() => ({
    ...initial,
    center: localMap(filter, preferences.homeCity),
  }))
  const [coverage, cover] = useState(() => coverageFor(where))
  const [compact, shrink] = useState(false)
  const [follow, followRun] = useState(false)
  const [form, setForm] = useState<Form>({ from: draft.from, to: draft.to })
  const [preferred, choose] = useState<string>()
  const [limit, limitLine] = useState<LineInfo>()
  const [date, setDate] = useState<{ at?: number; mode?: TimeMode }>({ at: draft.at, mode: draft.mode })
  const [timeMenu, setTimeMenu] = useState<TimeMode>()
  const [foot, footStatus] = useState('')
  const walking = useRef<AbortController | null>(null)
  const request = useRef(false)
  const [gps, requestGps] = useState(false)
  // A slow location callback must not undo a change of destination, date
  // or screen, or open a journey after the rider has backed out.
  const intent = useRef(0)
  useLayoutEffect(() => {
    request.current = false
    requestGps(false)
    return () => {
      intent.current++
    }
  }, [page, form, date, filter.operator, filter.mode, limit, suspended])
  const card = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const selected = page.type === 'board' ? page.stop : undefined
  const isHome = page.type === 'home',
    searching = page.type === 'search'
  const input = searching ? page.side : undefined
  const text = query.trim()
  const near = where.center
  const nowDate = today(now)
  const visible = !suspended
  const planning = isHome || page.type === 'planner'
  const inCharleroi = distance(near, initial.center) < 22000
  const homeTime = date.mode === 'depart' ? date.at : undefined
  const sources = useTransit('sources', {}, 0)
  const [refreshSources, forceSources] = useState(0)
  useEffect(() => {
    if (!sources.value || sources.value.length === 4) return
    const t = setTimeout(() => {
      sources.retry()
      forceSources((i) => i + 1)
    }, 30000)
    return () => clearTimeout(t)
  }, [sources.value, refreshSources])
  const lookup = useTransit(
    'search',
    searching && text
      ? {
          ...filter,
          query: text,
          near,
          stopsOnly: !!input,
          preferredLine: input ? limit?.id : undefined,
        }
      : null,
    0,
    180,
  )
  const places = useDestinations(!!input && text.length > 2, text)
  const mapTime =
    page.type === 'trip' || page.type === 'board' || page.type === 'line' ? page.at : homeTime
  const area = useTransit(
    'area',
    visible &&
      (planning ||
        page.type === 'line' ||
        page.type === 'traffic' ||
        (searching && !text) ||
        page.type === 'board')
      ? {
          ...filter,
          ...(selected ? { operator: selected.operator, mode: undefined } : {}),
          ...(page.type === 'line'
            ? { line: page.line.id, operator: page.line.operator, mode: page.line.mode }
            : {}),
          center: searching ? near : coverage.center,
          radius: searching
            ? Math.max(where.radius, filter.mode === 'train' || filter.operator === 'sncb' ? 5000 : 2500)
            : coverage.radius,
          tracks: page.type !== 'line',
          at: mapTime,
        }
      : null,
    areaInterval(
      selected?.operator ?? (page.type === 'line' ? page.line.operator : filter.operator),
      coverage.radius,
      mapTime != null || !visible,
    ),
    225,
  )
  const nearby = area.value?.stops
  const closest = nearby?.[0]
  const metroStop =
    inCharleroi && !filter.mode && !filter.operator
      ? nearby?.find(
          (s) => s.operator === 'tec' && s.modes.includes('metro') && distance(s.coord, near) < 450,
        )
      : undefined
  const suggested = metroStop ?? closest
  const featured = !phone && isHome ? suggested : undefined
  const boardOptions =
    page.type === 'board'
      ? {
          stop: page.stop.id,
          mode: !page.line && page.stop.modes.includes(filter.mode!) ? filter.mode : undefined,
          line: page.line?.id,
          at: page.at ?? 0,
          traffic: !page.at,
        }
      : featured
        ? { stop: featured.id, mode: filter.mode, at: homeTime ?? 0, traffic: !homeTime }
        : null
  const board = useTransit(
    'board',
    boardOptions,
    visible && boardOptions && liveWindow(boardOptions.at, now) ? 10000 : 0,
  )
  const regularBoard = boardOptions && !boardOptions.line && !boardOptions.mode && !boardOptions.at
  const boardStop = selected ?? featured
  const stored = boardStop && savedStops.find((s) => s.id === boardStop.id)
  const snapshot =
    regularBoard && (board.error || !board.value) ? savedDepartures(stored, now) : undefined
  useEffect(() => {
    if (!regularBoard || !stored || !board.value || board.error) return
    savedPlaces.refresh(stored, board.value)
  }, [regularBoard, board.value, board.error, stored?.id])
  const line = useTransit(
    'line',
    page.type === 'line' ? { line: page.line.id, at: page.at ?? 0 } : null,
    visible && page.type === 'line' && liveWindow(page.at, now) ? 60000 : 0,
  )
  const previewAt = page.type === 'trip' ? page.at : undefined
  const detail = useTransit(
    'trip',
    page.type === 'trip'
      ? { operator: page.run.line.operator, ref: page.run.ref, day: page.run.day }
      : null,
    visible && page.type === 'trip' && previewAt === undefined && page.run.day <= nowDate
      ? serviceInterval(page.run.line.operator, follow)
      : 0,
  )
  const requestPlan = page.type === 'results' ? page.options : null
  const result = useTransit(
    'plan',
    requestPlan,
    visible && requestPlan && liveWindow(requestPlan.at, now) ? 30000 : 0,
  )
  const preview = previewAt !== undefined
  const charleroiTrip = isCharleroi(detail.value)
  useEffect(() => {
    if (charleroiTrip && !rails.tracks.length) prepareMetro()
  }, [charleroiTrip, rails, prepareMetro])
  const local = useMemo(() => metroService(detail.value, tt, rails), [detail.value?.path, tt, rails])
  const trip = useMemo(() => {
    const value = detail.value
    if (!value) return
    const base = preview ? { ...value, vehicle: undefined, rail: undefined } : value
    return local
      ? { ...base, path: local.rail.path.coords, offsets: local.offsets, schematic: false }
      : base
  }, [detail.value, preview, local])
  const section = trip && page.type === 'trip' ? tripSection(trip, page.run, page.whole) : undefined
  const geometry = useMemo(
    () => (trip && section ? sectionGeometry(trip, section.from, section.to, !!local) : undefined),
    [trip?.path, section?.from, section?.to],
  )
  const tripTime = previewAt ?? now
  const onSection = !section?.partial || (tripTime >= section.departure && tripTime <= section.arrival)
  const {
    journey: scheduledJourney,
    index: choice,
    key: journeyKey,
    changed,
  } = journeyChoice(result.value, preferred)
  const paths = useJourneyWalks(
    requestPlan,
    scheduledJourney,
    form.from?.coord,
    form.to?.coord,
    pace,
    margin,
  )
  const { journey } = paths
  // Keep the active connection in sync between routing refreshes. The
  // trip request reuses the geometry and polls only changes after that.
  const liveLeg =
    visible && !requestPlan?.at
      ? (journey?.legs.find((l) => l.from.departure <= now && l.to.arrival >= now) ??
        journey?.legs.find((l) => l.from.departure > now && l.from.departure <= now + 300))
      : undefined
  const activeService = useTransit(
    'trip',
    liveLeg ? { operator: liveLeg.line.operator, ref: liveLeg.ref, day: liveLeg.day } : null,
    liveLeg ? serviceInterval(liveLeg.line.operator, true) : 0,
  )
  useEffect(() => {
    if (journeyKey && !preferred) choose(journeyKey)
  }, [journeyKey, preferred])
  const variant = line.value?.variants[page.type === 'line' ? (page.variant ?? 0) : 0]
  const progress = trip ? serviceProgress(trip, tripTime) : undefined
  const onBoard = trip && !preview && followingOnDevice(trip, tracked) ? tracked : undefined
  const riding = onBoard && !onBoard.away && (onBoard.stage === 'RIDE' || onBoard.stage === 'ALIGHT')
  const platform = trip && riding && onBoard.current != null ? trip.offsets[onBoard.current] : undefined
  const drawn =
    progress?.routeOffset != null && progress.coast && trip?.vehicle
      ? presentationOffset(
          { offset: progress.routeOffset, coast: progress.coast, time: trip.vehicle.time },
          tripTime,
        )
      : undefined
  const guidance =
    trip &&
    riding &&
    progress &&
    !progress.done &&
    !progress.waiting &&
    !progress.pendingDeparture &&
    progress.source !== 'gps' &&
    progress.source !== 'network'
      ? rideOffset(trip, onBoard, tripTime)
      : undefined
  const metres =
    guidance ??
    (trip && platform != null ? courseOf(trip.path).lengths[platform] : (drawn ?? progress?.routeOffset))
  const tunnel = useTunnel(
    onSection && !onBoard?.away && (riding || (progress && !progress.done && !progress.waiting))
      ? trip
      : undefined,
    metres,
    local?.rail,
  )
  const roadLayer = useRoadLayer(
    page.type === 'trip' &&
      trip?.line.mode === 'bus' &&
      onSection &&
      !preview &&
      !tunnel &&
      !!progress &&
      !progress.done &&
      !progress.waiting,
  )
  const stopIndex = riding ? (onBoard.current ?? onBoard.index) : progress?.index
  const stopName =
    trip &&
    onSection &&
    stopIndex != null &&
    !progress?.waiting &&
    !progress?.done &&
    (riding || !progress?.uncertainNext)
      ? trip.calls[stopIndex]?.stop.name
      : undefined
  const tunnelMap = preferences.tunnelMode && (follow || riding) ? tunnel : undefined
  const dayLimit =
    sources.value
      ?.filter((s) => !filter.operator || s.operator === filter.operator)
      .map((s) => s.last)
      .sort()
      .at(-1) ?? plusDay(nowDate, 30)
  const options = {
    now,
    departure: date.mode === 'depart' ? (date.at ?? null) : null,
    arriveBy: date.mode === 'arrive' ? date.at : undefined,
    open: setTimeMenu,
  }
  const active = filter.mode || filter.operator
  const held = !!timeMenu || suspended
  const go = (next: Page) => {
    shrink(false)
    followRun(false)
    setTrail((stack) => [...stack.slice(-16), next])
  }
  const replace = (next: Page) => setTrail((stack) => [...stack.slice(0, -1), next])
  const reset = () => {
    setTrail([home])
    shrink(false)
    followRun(false)
    setTimeMenu(undefined)
    write('')
  }
  function back() {
    if (compact) {
      shrink(false)
      return
    }
    if (page.type === 'search') write('')
    if (trail.length <= 1) {
      reset()
      return
    }
    followRun(false)
    setTrail((stack) => stack.slice(0, -1))
  }
  function openBoard(stop: TransitStop, line?: LineInfo) {
    if (selected?.id === stop.id) {
      shrink(false)
      return
    }
    go({ type: 'board', stop, line, at: mapTime })
  }
  function openTrip(run: RunInfo, fromMap = false) {
    if (page.type === 'trip') {
      shrink(false)
      followRun(true)
      return
    }
    go({
      type: 'trip',
      run: fromMap ? { ...run, index: undefined } : run,
      at: fromMap && page.type !== 'results' ? mapTime : undefined,
    })
    if (fromMap) followRun(true)
  }
  function openSearch(side?: Side) {
    write('')
    go({ type: 'search', side })
  }
  function changeFilter(v: TransitFilter) {
    setFilter(v)
    limitLine(undefined)
    if (planning && (v.operator || v.mode)) {
      if (!whereHasService(v)) focus({ points: [localMap(v, preferences.homeCity)], zoom: 14.1 })
      else if (where.zoom > 15) focus({ points: [near], zoom: 14.3 })
    }
  }
  function whereHasService(v: TransitFilter) {
    return area.value?.stops.some(
      (s) => (!v.operator || s.operator === v.operator) && (!v.mode || s.modes.includes(v.mode)),
    )
  }
  function pick(p: Location) {
    if (input) {
      setForm((f) => ({ ...f, [input]: p }))
      back()
    } else if ('operator' in p) openBoard(p)
  }
  async function position(side?: Side) {
    if (request.current) return
    const id = intent.current
    request.current = true
    requestGps(true)
    try {
      const fix = await location.current()
      if (id !== intent.current) return
      if (!inBelgium(fix.coord)) throw Error(tr('Aucun arrêt à proximité.'))
      if (side) {
        setForm((f) => ({ ...f, [side]: asPlace(fix) }))
        if (searching) back()
      }
      if (!side || (side === 'from' && !form.to)) {
        followRun(false)
        focus({ points: [fix.coord], zoom: fix.accuracy > 100 ? 14 : 15.8, rider: true })
        if (fix.accuracy > 50) feedback(tr('Position approximative'))
      }
    } catch (e) {
      if (id === intent.current) feedback((e as Error).message)
    } finally {
      if (id === intent.current) {
        request.current = false
        requestGps(false)
      }
    }
  }
  function plan(endpoint?: TransitStop, side: Side = 'from', only?: LineInfo) {
    limitLine(only)
    if (endpoint) setForm({ [side]: endpoint })
    go({ type: 'planner' })
  }
  async function find() {
    if (!form.from || !form.to) return
    let from = form.from
    // Sample the chosen origin at submission, not on every GPS event.
    if ('source' in from && from.source === 'gps') {
      if (request.current) return
      const id = intent.current
      request.current = true
      requestGps(true)
      try {
        const latest = await location.current()
        if (id !== intent.current) return
        if (!inBelgium(latest.coord)) throw Error(tr('Aucun arrêt à proximité.'))
        from = asPlace(latest)
        setForm({ ...form, from })
      } catch (e) {
        if (id === intent.current) feedback((e as Error).message)
        return
      } finally {
        if (id === intent.current) {
          request.current = false
          requestGps(false)
        }
      }
    }
    if (distance(from.coord, form.to.coord) < 5) {
      feedback(tr('Choisis deux lieux différents.'))
      return
    }
    choose(undefined)
    go({
      type: 'results',
      options: {
        ...filter,
        line: limit?.id,
        from: endpoint(from),
        to: endpoint(form.to),
        at: date.at ?? 0,
        arriveBy: date.mode === 'arrive',
        speed: 1.32 / (1 + paceAdjustment[pace] / 100),
        margin,
      },
    })
  }
  const viewWalk: WalkClick = async (a, b, deadline) => {
    walking.current?.abort()
    const task = (walking.current = new AbortController())
    footStatus(tr('Calcul…'))
    try {
      const path = await paths.get(a.coord, b.coord, true)
      if (!task.signal.aborted) {
        walk({
          leg: 'direct',
          live: false,
          walk: path,
          target: b.coord,
          to: b.name,
          start: deadline ? deadline - path.duration : now,
          arriveBy: deadline,
        })
        footStatus('')
      }
    } catch {
      if (!task.signal.aborted) footStatus(tr('Trajet indisponible'))
    }
  }
  useEffect(
    () => () => {
      walking.current?.abort()
    },
    [page],
  )
  useLayoutEffect(() => {
    card.current?.scrollTo(0, 0)
    if (searching) field.current?.focus({ preventScroll: true })
    if (!searching && !isHome)
      card.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }, [page.type === 'trip' ? page.run : page])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || held) return
      if (page.type !== 'home' || compact) {
        e.preventDefault()
        back()
      } else if (active) {
        e.preventDefault()
        setFilter({})
      }
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  })

  const segments = useMemo<Segment[]>(() => {
    if (trip && geometry) return routeSegments(geometry, trip.line.color)
    if (variant && line.value) return routeSegments(variant, line.value.line.color)
    if (!journey) return []
    const segments: Segment[] = []
    for (const { path } of paths.walks.values()) segments.push({ path, color: '#405bdd', dashed: true })
    for (const leg of journey.legs) segments.push(...routeSegments(leg, leg.line.color))
    return segments
  }, [geometry, trip?.line.color, trip?.schematic, variant, journey, paths.walks])
  const markers = useMemo(() => {
    if (geometry) return geometry.stops
    if (variant) return variant.stops
    if (journey) return journey.legs.flatMap((l) => [l.from.stop, l.to.stop])
    if (selected) return [selected, ...(area.value?.stops ?? []).filter((s) => s.id !== selected.id)]
    return area.value?.stops ?? emptyStops
  }, [geometry, variant, journey, selected, area.value])
  const anchors = geometry?.anchors
  function overview() {
    if (segments.length) focus({ points: segments.flatMap((s) => s.path), maxZoom: 15.5 })
    else if (selected) focus({ points: [selected.coord], zoom: 15.7 })
    else focus({ points: [localMap(filter, preferences.homeCity)], zoom: 14.1 })
  }
  const explored = useRef<'pan' | 'resume' | null>(null)
  useLayoutEffect(() => {
    explored.current = null
  }, [page])
  useEffect(() => {
    // Don't undo a manual pan when a slow trip response finally arrives.
    if (!explored.current && !follow && (selected || segments.length)) overview()
  }, [selected, variant, journeyKey, trip?.ref, trip?.day, section?.from, section?.to])
  const following =
    follow && onSection && progress && !progress.done && trip
      ? trip.line.operator + '/' + trip.day + '/' + trip.ref
      : undefined
  const actions = useRef({ position, overview, openTrip, openBoard, pick, input })
  actions.current = { position, overview, openTrip, openBoard, pick, input }
  const vehicles = useMemo(() => {
    if (journey)
      return journey.legs.flatMap((leg) => {
        const vehicle =
          leg === liveLeg && activeService.value ? movingService(activeService.value, now) : leg.vehicle
        const live = mapVehicle(vehicle)
        return live ? [live] : []
      })
    if (!trip) return area.value?.vehicles ?? emptyVehicles
    if (!onSection) return emptyVehicles
    if (guidance != null && progress && !progress.offRoute) {
      const course = courseOf(trip.path)
      const vehicle = movingService(trip, tripTime, {
        ...progress,
        coord: course.at(guidance),
        routeOffset: guidance,
      })
      // The active ride updates this position. Do not mix in schedule motion.
      if (vehicle?.trace) vehicle.trace.motion.length = 2
      if (vehicle && onBoard?.source === 'PEERS' && onBoard.assistedAt)
        vehicle.until = onBoard.assistedAt + 18
      return vehicle ? [vehicle] : []
    }
    const vehicle = mapVehicle(movingService(trip, tripTime, progress), preview)
    return vehicle ? [vehicle] : emptyVehicles
  }, [
    area.value,
    journey,
    liveLeg,
    activeService.value,
    trip,
    onSection,
    previewAt,
    guidance,
    onBoard?.source,
    onBoard?.assistedAt,
    (trip || liveLeg) && !preview && Math.floor(now / 5),
  ])
  const framed = useRef<string | null>(null)
  useEffect(() => {
    // Wait for the first usable position. Subsequent reports and signal
    // recoveries must not reset a zoom chosen while following this run.
    if (!follow) framed.current = null
    if (!following) return
    const key = following + '/' + (previewAt ?? 'live')
    if (framed.current === key || !vehicles[0]) return
    const point = displayedCoord(vehicles[0], tripTime)
    if (!point) return
    const resume = explored.current === 'resume'
    explored.current = null
    framed.current = key
    focus({
      points: [point],
      tracking: true,
      instant: preview,
      zoom: resume
        ? undefined
        : trip?.line.mode === 'train' || (trip?.line.mode === 'metro' && trip.line.operator === 'stib')
          ? phone
            ? 16.45
            : 17.2
          : phone
            ? 17.1
            : 17.65,
    })
  }, [follow, following, previewAt, vehicles])
  useLayoutEffect(() => {
    publish({
      tunnel: tunnelMap,
      segments,
      tracks: area.value?.tracks,
      at: trip ? previewAt : journey ? undefined : mapTime,
      stops: markers,
      anchors,
      vehicles,
      selected: selected?.id,
      following,
      move: (next) => {
        cover((old) => coverageFor(next, old))
        setWhere((old) =>
          old.center[0] === next.center[0] &&
          old.center[1] === next.center[1] &&
          old.radius === next.radius &&
          old.zoom === next.zoom
            ? old
            : next,
        )
      },
      locate: () => void actions.current.position(actions.current.input),
      reset: () => actions.current.overview(),
      pan: () => {
        if (following || !explored.current) explored.current = following ? 'resume' : 'pan'
        followRun(false)
      },
      choose: (s) => (actions.current.input ? actions.current.pick(s) : actions.current.openBoard(s)),
      select: (v) => actions.current.openTrip(v, true),
    })
  }, [
    following,
    tunnelMap,
    vehicles,
    segments,
    area.value?.tracks,
    previewAt,
    mapTime,
    markers,
    anchors,
    selected,
    trip,
    publish,
  ])
  const routeStatus = (s: TransitStop) => favourites.some((a) => a.id === s.id)
  const stops = (list: TransitStop[], fn: (s: TransitStop) => void) =>
    list.map((s) => <TransportStop key={s.id} stop={s} saved={routeStatus(s)} choose={() => fn(s)} />)
  const label =
    page.type === 'board'
      ? (board.value?.stop.name ?? page.stop.name)
      : page.type === 'line'
        ? page.line.name
        : page.type === 'trip'
          ? trip && section?.partial
            ? trip.calls[section.to].stop.name
            : (trip?.destination ?? page.run.destination)
          : page.type === 'traffic'
            ? tr('Perturbations')
            : page.type === 'planner' || page.type === 'results'
              ? tr('Mon itinéraire')
              : page.type === 'saved'
                ? tr('Mes favoris')
                : page.type === 'about'
                  ? tr('Données et confidentialité')
                  : searching
                    ? input === 'from'
                      ? tr('Point de départ')
                      : input === 'to'
                        ? tr('Destination')
                        : tr('Lignes et arrêts')
                    : tr('Haltigo Maps · Bêta')
  const lineResults = lookup.value?.lines ?? []
  const stopResults = lookup.value?.stops ?? emptyStops
  const available = area.value?.stops.slice(0, 7) ?? emptyStops
  const matchesLine = lineResults.some((l) => l.name.toLowerCase() === text.toLowerCase())
  const resultsLines = !!lineResults.length && (
    <>
      <h3>{tr('Lignes')}</h3>
      {lineResults.slice(0, matchesLine ? 20 : 7).map((l) => (
        <LineSummary key={l.id} line={l} open={() => go({ type: 'line', line: l, at: mapTime })} />
      ))}
    </>
  )
  function editFavorite(stop: TransitStop) {
    savedPlaces.toggle(stop, regularBoard ? board.value : undefined)
  }
  function chooseMetro(line?: Line) {
    if (loadingLocal) return
    metro(line, {
      from: draftPlace(form.from),
      to: draftPlace(form.to),
      ...date,
      planning: page.type === 'planner',
    })
  }
  const filters = (
    <NetworkLines
      filter={filter}
      change={changeFilter}
      lines={lines}
      metro={chooseMetro}
      loading={loadingLocal}
      nearMetro={inCharleroi}
    />
  )
  const planner = (
    <NetworkPlanner
      form={form}
      update={setForm}
      search={openSearch}
      gps={gps}
      locate={() => void position('from')}
      find={find}
      timing={options}
      schedule={!phone && isHome ? () => openSearch() : undefined}
    >
      {limit ? (
        <button className="be-quiet" onClick={() => limitLine(undefined)}>
          {tr('Cette ligne uniquement')} · {limit.name} <X size={16} />
        </button>
      ) : null}
      {filters}
    </NetworkPlanner>
  )
  const traffic = area.value?.traffic ?? []
  const connected =
    !area.error &&
    (traffic.some((feed) => !!feed.time && now - feed.time < 300) ||
      vehicles.some(
        (v) => (v.source === 'gps' || v.source === 'network') && Math.abs(now - v.time) < 35,
      ))
  const offline = navigator.onLine === false || !!(area.error && sources.error)
  const nearbyCity = cityIds.find((id) => distance(near, cities[id].coord) < 8500)
  const region = nearbyCity ? cityName(nearbyCity) : inCharleroi ? 'Charleroi' : tr('Belgique')
  function resetHome() {
    setForm({})
    setDate({})
    setFilter({})
    limitLine(undefined)
    reset()
    focus({ points: [localMap({}, preferences.homeCity)], zoom: 14 })
  }
  const toggleFollow = () => {
    if (follow) overview()
    followRun(!follow)
    if (phone) shrink(true)
  }
  const compactVehicle = phone && compact && trip && vehicles[0] && displayedCoord(vehicles[0], tripTime)
  const missingVehicle = trip?.line.operator === 'tec' && !preview && !riding && !compactVehicle
  const compactMessage =
    phone && compact && trip && section && !preview && !riding
      ? journeyPhase(trip.line, section, progress, now).message
      : undefined
  const compactStatus =
    compactMessage ??
    (missingVehicle
      ? tr('Position indisponible')
      : !stopName && progress?.uncertainNext
        ? tr('Horaire à confirmer')
        : undefined)
  const compactCall =
    compactVehicle && stopIndex != null && !preview && onSection ? trip?.calls[stopIndex] : undefined
  const departing =
    stopIndex !== (trip?.calls.length ?? 0) - 1 &&
    (riding ? onBoard.current != null : !!(progress?.atStop || progress?.pendingDeparture))
  const stopTime = compactCall && nextPassageTime(compactCall, now, departing)
  const goToMap = () => {
    if (page.type === 'results') overview()
    shrink(true)
  }
  const canFold = !searching && page.type !== 'planner'
  const headerActions = selected && (
    <Favorite active={routeStatus(selected)} onClick={() => editFavorite(selected)} />
  )

  return (
    <>
      {(isHome || page.type === 'traffic') && (
        <TopControls
          time={{
            at: homeTime ?? now,
            now,
            connected,
            offline,
            preview: !!homeTime,
            onClick: phone && isHome ? () => setTimeMenu(date.mode ?? 'depart') : undefined,
          }}
          traffic={isHome ? () => go({ type: 'traffic' }) : undefined}
          alerts={traffic.some((feed) => feed.alerts.length > 0)}
        />
      )}
      {isHome && (
        <SourceLink open={() => go({ type: 'about' })}>
          {filter.operator ? operatorLabel(filter.operator) : tr('Sources')}
        </SourceLink>
      )}
      <aside
        className={'sidebar ' + (isHome && !compact ? 'network-home' : 'be-side')}
        data-be-page={page.type}
        data-mini={(phone && compact) || undefined}
      >
        {phone && (
          <Grip
            raise={compact ? () => shrink(false) : isHome ? () => plan() : undefined}
            lower={!compact ? (canFold ? () => shrink(true) : back) : undefined}
          />
        )}
        {phone && compact ? (
          <div className="be-mini">
            <button className="be-compact" onClick={() => shrink(false)}>
              {trip && (stopName || compactStatus) ? (
                <>
                  <LineBadge line={trip.line} />
                  <span className="be-next">
                    {compactStatus ? (
                      <small>{compactStatus}</small>
                    ) : (
                      <small>
                        {preview
                          ? tr('Aperçu') + ' · '
                          : !riding &&
                              progress &&
                              (progress.source === 'planned' ||
                                progress.source === 'updated' ||
                                progress.coast)
                            ? tr('Position estimée') + ' · '
                            : ''}
                        {tunnel && tr('Dans le tunnel') + ' · '}
                        {riding && onBoard.current != null
                          ? tr('Arrêt actuel')
                          : !riding && progress?.atStop
                            ? tr(
                                progress.source === 'gps' || progress.source === 'network'
                                  ? 'À l’arrêt'
                                  : 'Arrêt estimé',
                              )
                            : tr('Prochain arrêt')}
                        {compactCall && stopTime != null && (
                          <span className="be-mini-time">
                            {' · '}
                            {compactCall.estimated || forecastDelay(compactCall, now, !departing) > 0
                              ? '≈ '
                              : ''}
                            {clock(stopTime)}
                          </span>
                        )}
                      </small>
                    )}
                    <strong>{compactStatus ? label : stopName}</strong>
                    {!compactStatus && stopName !== trip.destination && (
                      <span className="be-mini-destination">
                        {tr('Vers')} {trip.destination}
                      </span>
                    )}
                  </span>
                </>
              ) : (
                <span>{label}</span>
              )}
              <ChevronDown size={20} />
            </button>
            {roadLayer && <div className="be-views be-mini-traffic">{roadLayer}</div>}
            {compactVehicle && !follow && !preview && (
              <button
                type="button"
                className="be-resume"
                onClick={toggleFollow}
                aria-label={tr('Suivre sur la carte')}
              >
                <Crosshair size={19} />
                <span>{tr('Suivre')}</span>
              </button>
            )}
          </div>
        ) : isHome ? (
          <>
            <section className="card top-card">
              <HomeIdentity
                region={region}
                reset={resetHome}
                saved={!!favourites.length}
                favorites={() => go({ type: 'saved' })}
                settings={settings}
                updating={updating}
                expanded={showSettings}
              />
              <AndroidResume
                onShow={
                  ongoing?.operator
                    ? () =>
                        go({
                          type: 'trip',
                          run: {
                            line: { operator: ongoing.operator! },
                            ref: ongoing.trip,
                            day: ongoing.date,
                            destination: tracked!.title,
                            start: ongoing.from,
                            end: ongoing.to,
                          },
                        })
                    : undefined
                }
              />

              {phone ? (
                <MapDock plan={() => plan()} schedule={() => openSearch()}>
                  {filters}
                </MapDock>
              ) : (
                planner
              )}
              {loadingLocal && (
                <p className="be-notice" role="status">
                  {tr('Chargement…')}
                </p>
              )}
              {sources.error || navigator.onLine === false ? (
                <p className="be-notice">
                  {tr(
                    navigator.onLine === false
                      ? 'Hors connexion. Consulte tes favoris ou le métro de Charleroi.'
                      : 'Connexion nécessaire pour les autres réseaux. Le métro de Charleroi reste disponible.',
                  )}
                </p>
              ) : sources.value && sources.value.length < 4 ? (
                <p className="be-notice">{tr('Horaires en cours de mise à jour.')}</p>
              ) : null}
            </section>
            {!phone && (
              <NearbyBoard
                stop={featured}
                state={
                  featured
                    ? board
                    : area.error || area.loading
                      ? { error: area.error, loading: area.loading, retry: area.retry }
                      : board
                }
                now={now}
                favorite={!!featured && routeStatus(featured)}
                toggle={() => featured && editFavorite(featured)}
                select={() => openSearch()}
                timetable={() => featured && openBoard(featured)}
                trip={openTrip}
              />
            )}
          </>
        ) : (
          <section className="card be-card" ref={card}>
            <MapAction.Provider value={phone && canFold ? goToMap : undefined}>
              <Header title={label} onBack={back} actions={headerActions} />
            </MapAction.Provider>
            {page.type === 'traffic' && <AreaTraffic state={area} />}
            {searching && (
              <>
                <div className="be-input">
                  <Search size={19} />
                  <input
                    ref={field}
                    placeholder={input ? tr('Gare, arrêt ou adresse') : tr('Gare, arrêt ou ligne')}
                    aria-label={label}
                    value={query}
                    type="search"
                    autoComplete="off"
                    maxLength={120}
                    onChange={(e) => write(e.target.value)}
                  />
                  {query && (
                    <button
                      className="icon-btn"
                      onClick={() => {
                        write('')
                        field.current?.focus()
                      }}
                      aria-label={tr('Effacer')}
                    >
                      <X size={18} />
                    </button>
                  )}
                </div>
                {input && (
                  <button className="be-quiet" onClick={() => position(input)} disabled={gps}>
                    <Crosshair size={16} />
                    {gps ? tr('Localisation en cours…') : tr('Ma position')}
                  </button>
                )}

                {!!active && (
                  <button className="be-quiet" onClick={() => changeFilter({})}>
                    {[
                      filter.operator && operatorLabel(filter.operator),
                      filter.mode && modeLabel(filter.mode),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    <X size={15} />
                  </button>
                )}
                {text ? (
                  <>
                    <Loading state={lookup} />
                    {matchesLine && resultsLines}
                    {!!stopResults.length && (
                      <>
                        <h3>{tr('Arrêts et gares')}</h3>
                        {stops(stopResults, pick)}
                      </>
                    )}
                    {input && <GooglePlaces key={input} query={text} choose={pick} />}
                    {input && !!places.options.length && (
                      <>
                        <h3>{tr('Adresses et lieux')}</h3>
                        {places.options.map((p, i) => (
                          <button className="be-row" onClick={() => pick(p)} key={i}>
                            <MapPin size={20} />
                            <span className="be-copy">
                              <strong>{p.name}</strong>
                              <small>{placeDetail(p)}</small>
                            </span>
                          </button>
                        ))}
                      </>
                    )}
                    {!matchesLine && resultsLines}
                    {lookup.value &&
                      !lineResults.length &&
                      !stopResults.length &&
                      (!input || (!places.options.length && !places.busy)) && (
                        <p className="be-notice">{tr('Aucune ligne ni aucun arrêt trouvé.')}</p>
                      )}
                  </>
                ) : (
                  <>
                    {!!favourites.length && (
                      <>
                        <h3>{tr('Mes favoris')}</h3>
                        {stops(favourites, pick)}
                      </>
                    )}
                    <h3>{tr('Arrêts à proximité')}</h3>
                    <Loading state={area} />
                    {stops(available, pick)}
                    {area.value && !area.loading && !area.error && !available.length && (
                      <p className="be-notice">
                        {tr('Aucun arrêt à proximité. Recherche une gare ou un arrêt par son nom.')}
                      </p>
                    )}
                  </>
                )}
              </>
            )}
            {page.type === 'saved' &&
              (favourites.length ? (
                stops(favourites, openBoard)
              ) : (
                <p className="be-notice">
                  {tr('Tu peux enregistrer une gare ou un arrêt avec l’étoile.')}
                </p>
              ))}
            {page.type === 'about' && <Sources list={sources.value ?? []} />}
            {page.type === 'board' && (
              <>
                <div className="be-carrier">
                  {operatorLabel(page.stop.operator)} ·{' '}
                  {page.stop.modes.map((m) => serviceLabel(m, page.stop.operator)).join(' · ')}
                </div>
                <Loading state={board} />
                {snapshot && (
                  <section aria-live="polite">
                    <h3>{tr('Horaires enregistrés à {0}', clock(snapshot.at))}</h3>
                    <p className="be-notice">
                      {tr('Les retards et suppressions peuvent avoir changé.')}
                    </p>
                    {snapshot.departures.map((d, i) => (
                      <div className="be-row be-departure" key={i}>
                        <LineBadge line={d.line} number={d.number} />
                        <span className="be-copy">
                          <strong>{d.destination}</strong>
                          <small>{tr('Horaire prévu')}</small>
                        </span>
                        <TransportTime time={d.time} now={now} />
                      </div>
                    ))}
                  </section>
                )}
                {!snapshot && board.value && (
                  <Departures
                    board={board.value}
                    now={now}
                    open={openTrip}
                    select={openBoard}
                    at={page.at}
                    showTime={() => setTimeMenu('depart')}
                    paging={(at) => replace({ ...page, at })}
                    line={page.line}
                    chooseLine={(line) => replace({ ...page, line })}
                    choose={(side) => plan(page.stop, side, page.line)}
                  />
                )}
              </>
            )}
            {page.type === 'line' && (
              <>
                <LineSummary line={line.value?.line ?? page.line} />
                <Loading state={line} />
                {line.value && (
                  <>
                    <button
                      className="primary be-full"
                      onClick={() => {
                        changeFilter({ operator: page.line.operator, mode: page.line.mode })
                        plan(undefined, 'from', page.line)
                      }}
                    >
                      <CornerUpRight size={17} />
                      {tr('Itinéraire')}
                    </button>
                    {variant ? (
                      <>
                        <ChoiceField
                          label={tr('Choisir une direction')}
                          value={page.variant ?? 0}
                          options={line.value.variants.map((v, i) => ({
                            label: v.destination,
                            value: i,
                            detail: tr('{0} arrêts', v.stops.length),
                          }))}
                          onChange={(i) => replace({ ...page, variant: i })}
                        />
                        <Alerts data={line.value} />
                        <button
                          className="be-row"
                          onClick={() => openTrip({ ...variant, line: page.line })}
                        >
                          <Clock3 size={18} />
                          <strong>{tr('Détails et horaires')}</strong>
                          <ChevronRight size={17} />
                        </button>
                        {stops(
                          variant.stops.filter((s, i, a) => a.findIndex((v) => s.id === v.id) === i),
                          (s) => openBoard(s, page.line),
                        )}
                      </>
                    ) : (
                      <p className="be-notice">{tr('Aucun départ pour cette ligne à cette date.')}</p>
                    )}
                  </>
                )}
              </>
            )}
            {page.type === 'trip' && (
              <>
                <Loading state={detail} />
                {trip && section && (
                  <JourneyStops
                    roadLayer={roadLayer}
                    underground={!!tunnel}
                    section={section}
                    showInbound={() => {
                      replace({ ...page, whole: true, at: undefined })
                      followRun(true)
                      if (phone) shrink(true)
                    }}
                    toggleSection={() => {
                      replace({ ...page, whole: !page.whole, at: undefined })
                      followRun(false)
                      card.current?.scrollTo(0, 0)
                    }}
                    trip={trip}
                    now={now}
                    selection={page.run}
                    previewAt={previewAt}
                    seek={(at) => {
                      replace({ ...page, at })
                      followRun(at != null)
                      if (at == null) overview()
                    }}
                    preferences={preferences}
                    open={openBoard}
                    following={follow}
                    line={() => go({ type: 'line', line: trip.line, at: section.departure })}
                    follow={toggleFollow}
                  />
                )}
              </>
            )}

            {page.type === 'planner' && planner}
            {page.type === 'results' && form.from && form.to && (
              <>
                <TripHeader from={form.from.name} to={form.to.name} timing={options} edit={back} />
                <Loading state={result} />
                {result.value && !result.value.journeys.length && (
                  <p className="be-notice">
                    {tr('Aucun trajet trouvé. Essaie une autre heure ou élargis les réseaux.')}
                  </p>
                )}
                {journey && result.value && (
                  <>
                    {changed && (
                      <p role="status" className="be-notice">
                        {tr('Le départ choisi n’est plus disponible. Vérifie le nouvel horaire.')}
                      </p>
                    )}
                    <TripOptions
                      now={now}
                      options={result.value.journeys.map((j, i) => ({
                        departure: i === choice ? journey.departure : j.departure,
                        arrival: i === choice ? journey.arrival : j.arrival,
                        lines: j.legs.map((l) => l.line.name),
                        via: j.legs[0]?.from.stop.name ?? '',
                      }))}
                      selected={choice}
                      select={(index) => {
                        walking.current?.abort()
                        footStatus('')
                        choose(connectionKey(result.value!.journeys[index]))
                      }}
                    />
                    {page.options.arriveBy && (
                      <ArrivalStatus
                        arrival={journey.arrival}
                        deadline={page.options.at}
                        transferAtRisk={paths.atRisk}
                      />
                    )}
                    {paths.atRisk && (
                      <p role="status" className="be-notice">
                        {tr(
                          'La marche risque de te faire manquer la correspondance. Choisis un autre trajet.',
                        )}
                      </p>
                    )}
                    {paths.failed && (
                      <p role="status" className="be-notice">
                        {tr('Chemin piéton indisponible. Touche l’étape à pied pour réessayer.')}
                      </p>
                    )}
                    {paths.notice && <WalkingNotice walk={paths.notice} />}
                    <Proposal
                      trip={journey}
                      open={openTrip}
                      showVehicle={(v) => openTrip(v, true)}
                      from={form.from}
                      to={form.to}
                      now={now}
                      walk={viewWalk}
                      footStatus={foot && <p role="status">{foot}</p>}
                    />
                  </>
                )}
                {result.value?.journeys.some((v) => v.walk || v.legs.some((l) => l.walk)) && (
                  <p className="be-notice">
                    {tr('Les temps de marche sont estimés. Vérifie les correspondances sur place.')}
                  </p>
                )}
              </>
            )}
          </section>
        )}
      </aside>
      {timeMenu && (
        <TimeMenu
          initial={timeMenu}
          days={[nowDate, dayLimit < nowDate ? nowDate : dayLimit]}
          choice={
            page.type === 'board' ? { now, departure: page.at ?? null, open: setTimeMenu } : options
          }
          close={() => setTimeMenu(undefined)}
          select={(at, mode) => {
            setTimeMenu(undefined)
            if (page.type === 'board') {
              if (mode === 'arrive' && at) {
                plan(page.stop, 'to')
                setDate({ at, mode })
              } else replace({ ...page, at: at ?? undefined })
            } else {
              setDate({ mode, at: at ?? undefined })
              if (page.type === 'results') {
                choose(undefined)
                footStatus('')
                replace({
                  type: 'results',
                  options: {
                    ...page.options,
                    at: at ?? 0,
                    arriveBy: mode === 'arrive' && at != null,
                  },
                })
              }
              if (isHome && phone && mode === 'arrive' && at) plan()
            }
          }}
        />
      )}
    </>
  )
}
