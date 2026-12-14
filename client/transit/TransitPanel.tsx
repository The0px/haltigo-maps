import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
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
import { clock, dayLabel, nowSeconds, plusDay, today } from '../../shared/time'
import { distance, inBelgium } from '../../shared/geo'
import { paceAdjustment } from '../../shared/walking'
import {
  movingService,
  serviceProgress,
  type LineInfo,
  type Operator,
  type TransitStop,
  type TransitFilter,
  type RunInfo,
  type MovingService,
  type TransitRequests,
  type DataSource,
} from '../../shared/transit'
import type { Preferences } from '../preferences'
import { useAndroid } from '../android'
import { AndroidResume } from '../components/AndroidControls'
import { followingOnDevice, type SegmentChoice } from './TransitTracking'
import type { Coord, Line } from '../../shared/types'
import { asPlace, locate } from '../location'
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
import { footRequest } from '../footRequest'
import { requestMapService } from '../map/standard'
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
import { Departures, JourneyStops, LineSummary, Proposal, type WalkClick } from './Details'
import type { TransitDisplay, Area, Segment } from './TransitLayer'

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
const centers: Record<Operator, Coord> = {
  sncb: [4.336, 50.836],
  tec: [4.439, 50.407],
  delijn: [3.7106, 51.036],
  stib: [4.357, 50.846],
}
const initial: Area = { center: [4.444, 50.41], radius: 2300, zoom: 14 }
const endpoint = (v: Location) => ('operator' in v ? { stop: v.id } : { coord: v.coord })
const emptyStops: TransitStop[] = []
const emptyVehicles: MovingService[] = []
export const localMap = (f: TransitFilter): Coord =>
  f.operator === 'tec' && f.mode === 'tram'
    ? [5.567, 50.625]
    : f.operator
      ? centers[f.operator]
      : f.mode === 'train'
        ? centers.sncb
        : f.mode === 'tram' || f.mode === 'metro'
          ? centers.stib
          : initial.center
type Props = {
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
  publish: (data: TransitDisplay) => void
  walk: (plan: WalkPlan) => void
  feedback: (msg: string) => void
}
function Sources({ list }: { list: DataSource[] }) {
  return (
    <div className="be-sources">
      <p>{tr('Les positions sans point sont estimées.')}</p>
      <p>
        {tr(
          'Les prochains départs de tes favoris sont conservés sur cet appareil jusqu’à 24 h. Le direct et les itinéraires nationaux nécessitent une connexion.',
        )}
      </p>
      <h3>{tr('Vie privée')}</h3>
      <p>
        {tr(
          'Lors d’une recherche, Haltigo Maps utilise les arrêts ou les points choisis pour calculer ton trajet. Ta position précise reste sur ton téléphone quand tu explores la carte.',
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
  const previousHome = useRef(preferences.homeOperator)
  useEffect(() => {
    if (previousHome.current !== preferences.homeOperator)
      changeFilter({ operator: preferences.homeOperator })
    else if (preferences.homeOperator && filter.operator === preferences.homeOperator && !draft.planning)
      overview()
    previousHome.current = preferences.homeOperator
  }, [preferences.homeOperator])
  const savedStops = savedPlaces.all
  const favourites = useMemo(
    () => savedStops.map((stop) => ({ ...stop, name: stop.names?.[language()] || stop.name })),
    [savedStops, language()],
  )
  const [location, locateAt] = useState<Coord>()
  const [where, setWhere] = useState(initial)
  const [compact, shrink] = useState(false)
  const [follow, followRun] = useState(false)
  const [form, setForm] = useState<Form>({ from: draft.from, to: draft.to })
  const [choice, choose] = useState(0)
  const [limit, limitLine] = useState<LineInfo>()
  const [date, setDate] = useState<{ at?: number; mode?: TimeMode }>({ at: draft.at, mode: draft.mode })
  const [timeMenu, setTimeMenu] = useState<TimeMode>()
  const [foot, footStatus] = useState('')
  const walking = useRef<AbortController | null>(null)
  const request = useRef(false)
  const [gps, requestGps] = useState(false)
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
    searching && text ? { ...filter, query: text, near, stopsOnly: !!input } : null,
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
          center: near,
          radius: where.radius,
          tracks: page.type !== 'line',
          at: mapTime,
        }
      : null,
    mapTime ? 0 : 30000,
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
        }
      : featured
        ? { stop: featured.id, mode: filter.mode, at: homeTime ?? 0 }
        : null
  const board = useTransit(
    'board',
    boardOptions,
    visible && boardOptions && !boardOptions.at ? 30000 : 0,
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
  const line = useTransit('line', page.type === 'line' ? { line: page.line.id, at: page.at ?? 0 } : null)
  const previewAt = page.type === 'trip' ? page.at : undefined
  const detail = useTransit(
    'trip',
    page.type === 'trip'
      ? { operator: page.run.line.operator, ref: page.run.ref, day: page.run.day }
      : null,
    visible && previewAt === undefined ? 20000 : 0,
  )
  const result = useTransit('plan', page.type === 'results' ? page.options : null)
  const preview = previewAt !== undefined
  const trip = useMemo(
    () => (preview && detail.value ? { ...detail.value, vehicle: undefined } : detail.value),
    [detail.value, preview],
  )
  const tripTime = previewAt ?? now
  const journey = result.value?.journeys[choice]
  const variant = line.value?.variants[page.type === 'line' ? (page.variant ?? 0) : 0]
  const progress = trip ? serviceProgress(trip, tripTime) : undefined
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
    go({ type: 'trip', run, at: fromMap ? mapTime : undefined })
    if (fromMap) followRun(true)
  }
  function openSearch(side?: Side) {
    write('')
    go({ type: 'search', side })
  }
  function changeFilter(v: TransitFilter) {
    setFilter(v)
    limitLine(undefined)
    if (isHome && (v.operator || v.mode) && !whereHasService(v))
      focus({ points: [localMap(v)], zoom: 14.1 })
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
    request.current = true
    requestGps(true)
    try {
      const fix = await locate()
      if (!inBelgium(fix.coord)) throw Error(tr('Aucun arrêt à proximité.'))
      locateAt(fix.coord)
      if (side) {
        setForm((f) => ({ ...f, [side]: asPlace(fix) }))
        if (searching) back()
      } else {
        reset()
        setFilter({})
        focus({ points: [fix.coord], zoom: 15.5 })
      }
    } catch (e) {
      feedback((e as Error).message)
    } finally {
      request.current = false
      requestGps(false)
    }
  }
  function plan(endpoint?: TransitStop, side: Side = 'from', only?: LineInfo) {
    limitLine(only)
    if (endpoint) setForm({ [side]: endpoint })
    go({ type: 'planner' })
  }
  function find() {
    if (!form.from || !form.to) return
    if (distance(form.from.coord, form.to.coord) < 5) {
      feedback(tr('Choisis deux lieux différents.'))
      return
    }
    choose(0)
    go({
      type: 'results',
      options: {
        ...filter,
        line: limit?.id,
        from: endpoint(form.from),
        to: endpoint(form.to),
        at: date.at ?? nowSeconds(),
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
      const useMap = await requestMapService('directions')
      const path = await footRequest(
        { origin: a.coord, points: [b.coord], mode: 'route', pace },
        task.signal,
        useMap,
      )
      if (!Array.isArray(path) && !task.signal.aborted) {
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
    if (trip) return [{ path: trip.path, color: trip.line.color, dashed: trip.schematic }]
    if (variant && line.value)
      return [{ path: variant.path, color: line.value.line.color, dashed: variant.schematic }]
    if (!journey) return []
    const segments: Segment[] = []
    let prev = form.from?.coord
    for (const leg of journey.legs) {
      if (prev && leg.walk)
        segments.push({ path: [prev, leg.from.stop.coord], color: '#405bdd', dashed: true })
      segments.push({ path: leg.path, color: leg.line.color, dashed: leg.schematic })
      prev = leg.to.stop.coord
    }
    if (form.to && prev && journey.walk)
      segments.push({ path: [prev, form.to.coord], color: '#405bdd', dashed: true })
    return segments
  }, [trip?.path, trip?.line.color, trip?.schematic, variant, journey, form])
  const markers = useMemo(() => {
    if (trip) return trip.calls.map((c) => c.stop)
    if (variant) return variant.stops
    if (journey) return journey.legs.flatMap((l) => [l.from.stop, l.to.stop])
    if (selected) return [selected, ...(area.value?.stops ?? []).filter((s) => s.id !== selected.id)]
    return area.value?.stops ?? emptyStops
  }, [trip?.path, variant, journey, selected, area.value])
  const anchors = useMemo(
    () =>
      trip && trip.line.mode !== 'bus'
        ? trip.calls.map((c, i) => {
            const rail = trip.path[trip.offsets[i]]
            return rail && distance(c.stop.coord, rail) < 140 ? rail : c.stop.coord
          })
        : undefined,
    [trip?.path],
  )
  function overview() {
    if (segments.length) focus({ points: segments.flatMap((s) => s.path), maxZoom: 15.5 })
    else if (selected) focus({ points: [selected.coord], zoom: 15.7 })
    else focus({ points: [localMap(filter)], zoom: 14.1 })
  }
  useEffect(() => {
    if (!follow && (selected || segments.length)) overview()
  }, [selected, variant, journey, trip?.ref, trip?.day])
  useEffect(() => {
    if (follow && progress && !progress.done)
      focus({
        points: [progress.coord],
        tracking: true,
        instant: preview,
        zoom:
          trip?.line.mode === 'train' || (trip?.line.mode === 'metro' && trip.line.operator === 'stib')
            ? phone
              ? 16.45
              : 17.2
            : phone
              ? 17.1
              : 17.65,
      })
  }, [follow, progress?.index, trip, previewAt, preview ? 0 : Math.floor(now / 5)])
  const actions = useRef({ position, overview, openTrip, openBoard, pick, input })
  actions.current = { position, overview, openTrip, openBoard, pick, input }
  const vehicles = useMemo(() => {
    if (!trip) return area.value?.vehicles ?? emptyVehicles
    const vehicle = movingService(trip, tripTime, progress)
    return vehicle ? [vehicle] : emptyVehicles
  }, [area.value, trip, previewAt, trip && !preview && Math.floor(now / 5)])
  useLayoutEffect(() => {
    publish({
      segments,
      tracks: area.value?.tracks,
      at: trip ? previewAt : mapTime,
      stops: markers,
      anchors,
      vehicles,
      selected: selected?.id,
      you:
        trip &&
        followingOnDevice(trip, tracked) &&
        tracked?.fix &&
        now - tracked.fix.time < 20 &&
        tracked.fix.accuracy <= 100
          ? tracked.fix.coord
          : location,
      move: (next) =>
        setWhere((old) =>
          old.center[0] === next.center[0] &&
          old.center[1] === next.center[1] &&
          old.radius === next.radius &&
          old.zoom === next.zoom
            ? old
            : next,
        ),
      locate: () => void actions.current.position(actions.current.input),
      reset: () => actions.current.overview(),
      pan: () => followRun(false),
      choose: (s) => (actions.current.input ? actions.current.pick(s) : actions.current.openBoard(s)),
      select: (v) => actions.current.openTrip(v, true),
    })
  }, [
    vehicles,
    segments,
    area.value?.tracks,
    previewAt,
    mapTime,
    markers,
    anchors,
    location,
    selected,
    trip,
    tracked,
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
          ? (trip?.destination ?? page.run.destination)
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
                    : 'Haltigo Maps'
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
    >
      {limit ? (
        <button className="be-quiet" onClick={() => limitLine(undefined)}>
          {tr('Cette ligne uniquement')} · {limit.name} <X size={16} />
        </button>
      ) : (
        filters
      )}
    </NetworkPlanner>
  )
  const traffic = area.value?.traffic ?? []
  const connected = !area.error && traffic.some((feed) => !!feed.time && now - feed.time < 300)
  const offline = navigator.onLine === false || !!(area.error && sources.error)
  const region = filter.operator
    ? operatorLabel(filter.operator)
    : inCharleroi
      ? 'Charleroi'
      : tr('Belgique')
  function resetHome() {
    setForm({})
    setDate({})
    setFilter({})
    limitLine(undefined)
    reset()
    focus({ points: [initial.center], zoom: 14 })
  }
  const goToMap = () => {
    overview()
    if (phone) shrink(true)
  }
  const canFold = !searching && page.type !== 'planner'
  const headerActions = (
    <>
      {selected && <Favorite active={routeStatus(selected)} onClick={() => editFavorite(selected)} />}
      {phone && canFold && (
        <button className="icon-btn" onClick={() => shrink(true)} aria-label={tr('Réduire le panneau')}>
          <ChevronDown size={20} />
        </button>
      )}
    </>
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
          <button className="be-compact" onClick={() => shrink(false)}>
            <span>{label}</span>
            <ChevronDown size={20} />
          </button>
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
            <Header title={label} onBack={back} actions={headerActions} />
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
                {trip && (
                  <JourneyStops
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
                    line={() => go({ type: 'line', line: trip.line, at: trip.calls[0].departure })}
                    follow={() => {
                      if (follow) overview()
                      followRun(!follow)
                      if (phone) shrink(true)
                    }}
                  />
                )}
              </>
            )}

            {page.type === 'planner' && planner}
            {page.type === 'results' && form.from && form.to && (
              <>
                <p className="be-pair">
                  {form.from.name} <ArrowRight size={15} /> {form.to.name}
                </p>
                <button className="be-quiet" onClick={back}>
                  <Clock3 size={16} />
                  {tr(page.options.arriveBy ? 'Arriver avant' : 'Départ')} ·{' '}
                  {dayLabel(today(page.options.at), now)} {clock(page.options.at)}
                </button>
                <Loading state={result} />
                {result.value && !result.value.journeys.length && (
                  <p className="be-notice">
                    {tr('Aucun trajet trouvé. Essaie une autre heure ou élargis les réseaux.')}
                  </p>
                )}
                {result.value?.journeys.map((j, i) => (
                  <Proposal
                    key={i}
                    trip={j}
                    selected={choice === i}
                    open={openTrip}
                    from={form.from!}
                    to={form.to!}
                    now={now}
                    walk={viewWalk}
                    footStatus={foot && <p role="status">{foot}</p>}
                    choose={() => {
                      if (choice === i) goToMap()
                      else {
                        choose(i)
                        footStatus('')
                      }
                    }}
                  />
                ))}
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
              if (isHome && phone && mode === 'arrive' && at) plan()
            }
          }}
        />
      )}
    </>
  )
}
