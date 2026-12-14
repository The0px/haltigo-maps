import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Clock3,
  CornerUpRight,
  Crosshair,
  Info,
  MapPin,
  MapPinned,
  Search,
  Settings,
  Star,
  TrainFrontTunnel,
  X,
} from 'lucide-react'
import { language, locale, tr } from '../../shared/i18n'
import { clock, dayLabel, nowSeconds, plusDay, today } from '../../shared/time'
import { distance, inBelgium } from '../../shared/geo'
import { paceAdjustment } from '../../shared/walking'
import {
  modes,
  operatorModes,
  operators,
  movingService,
  serviceProgress,
  type LineInfo,
  type Mode,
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
import type { Coord, Place } from '../../shared/types'
import { asPlace, locate } from '../location'
import { useDestinations } from '../useDestinations'
import { useStored } from '../data'
import { placeDetail } from '../components/Planner'
import { Favorite, Header } from '../components/Common'
import { Grip } from '../components/MobileSheet'
import { JourneyTime, TimeMenu, type TimeMode } from '../components/JourneyTime'
import { ChoiceField } from '../components/ChoiceField'
import { footRequest } from '../footRequest'
import { requestMapService } from '../map/standard'
import type { WalkPlan } from '../walk/course'
import type { Focus } from '../map/MetroMap'
import {
  Alerts,
  Loading,
  modesUI,
  operatorLabel,
  modeLabel,
  TransportStop,
  LineBadge,
  TransportTime,
  useTransit,
} from './common'
import { saveStop, savedDepartures, type SavedStop } from './favorites'
import { Departures, JourneyStops, LineSummary, Proposal, type WalkClick } from './Details'
import type { TransitDisplay, Area, Segment } from './TransitLayer'

type Side = 'from' | 'to'
type Location = TransitStop | Place
type Form = Partial<Record<Side, Location>>
type Page =
  | { type: 'home' }
  | { type: 'search'; side?: Side }
  | { type: 'about' }
  | { type: 'saved' }
  | { type: 'board'; stop: TransitStop; at?: number; line?: LineInfo }
  | { type: 'line'; line: LineInfo; at?: number; variant?: number }
  | {
      type: 'trip'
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
const localMap = (f: TransitFilter): Coord =>
  f.operator === 'tec' && f.mode === 'tram'
    ? [5.567, 50.625]
    : f.operator
      ? centers[f.operator]
      : f.mode === 'train'
        ? centers.sncb
        : f.mode === 'tram'
          ? centers.stib
          : initial.center
type Props = {
  now: number
  phone: boolean
  loadingLocal: boolean
  preferences: Preferences
  updating: boolean
  suspended: boolean
  metro: () => void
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
export function NetworkShortcut({ open }: { open: () => void }) {
  return (
    <button type="button" className="be-shortcut" onClick={open}>
      <MapPinned size={20} />
      <span>
        <strong>{tr('Réseau belge')}</strong>
        <small>{operators.map(operatorLabel).join(' · ')}</small>
      </span>
      <ChevronRight size={17} />
    </button>
  )
}
function Filters({ filter, change }: { filter: TransitFilter; change: (f: TransitFilter) => void }) {
  function setOperator(v: Operator) {
    const operator = v === filter.operator ? undefined : v
    const mode =
      operator && filter.mode && !operatorModes[operator].includes(filter.mode) ? undefined : filter.mode
    change({ operator, mode })
  }
  function setMode(v: Mode) {
    const mode = filter.mode === v ? undefined : v
    const operator =
      mode && filter.operator && !operatorModes[filter.operator].includes(mode)
        ? undefined
        : filter.operator
    change({ operator, mode })
  }
  return (
    <div className="be-filters">
      <div role="group" aria-label={tr('Réseaux')} className="be-operators">
        {operators.map((o) => (
          <button
            type="button"
            key={o}
            onClick={() => setOperator(o)}
            aria-pressed={filter.operator === o}
            className={o}
          >
            <i />
            {operatorLabel(o)}
          </button>
        ))}
      </div>
      <div role="group" aria-label={tr('Modes de transport')} className="be-modes">
        {modes.map((m) => {
          const Icon = modesUI[m]
          return (
            <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={m === filter.mode}>
              <Icon size={19} />
              {modeLabel(m)}
            </button>
          )
        })}
      </div>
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
  settings,
  focus,
  publish,
  walk,
  feedback,
}: Props) {
  const { pace, margin } = preferences
  const tracked = useAndroid()?.trip
  const ongoing = tracked?.ride
  const [trail, setTrail] = useState<Page[]>([home])
  const page = trail.at(-1)!
  const [query, write] = useState('')
  const [filter, setFilter] = useState<TransitFilter>({ operator: preferences.homeOperator })
  const previousHome = useRef(preferences.homeOperator)
  useEffect(() => {
    if (preferences.homeOperator || previousHome.current)
      changeFilter({ operator: preferences.homeOperator })
    previousHome.current = preferences.homeOperator
  }, [preferences.homeOperator])
  const [savedStops, save, saveError] = useStored<SavedStop[]>('transit-favourites', [])
  const favourites = useMemo(
    () => savedStops.map((stop) => ({ ...stop, name: stop.names?.[language()] || stop.name })),
    [savedStops, language()],
  )
  useEffect(() => {
    if (saveError) feedback(tr('Impossible d’enregistrer ce favori sur cet appareil.'))
  }, [saveError])
  useEffect(() => {
    if (!savedStops.some((s) => s.saved && now - s.saved.at > 86400)) return
    save((list) =>
      list.map((stop) =>
        stop.saved && now - stop.saved.at > 86400 ? { ...stop, saved: undefined } : stop,
      ),
    )
  }, [savedStops, Math.floor(now / 60)])
  const [location, locateAt] = useState<Coord>()
  const [where, setWhere] = useState(initial)
  const [compact, shrink] = useState(false)
  const [follow, followRun] = useState(false)
  const [form, setForm] = useState<Form>({})
  const [choice, choose] = useState(0)
  const [limit, limitLine] = useState<LineInfo>()
  const [date, setDate] = useState<{ at?: number; mode?: TimeMode }>({})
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
  const area = useTransit(
    'area',
    visible && (isHome || (searching && !text) || page.type === 'board')
      ? {
          ...filter,
          ...(selected ? { operator: selected.operator, mode: undefined } : {}),
          center: near,
          radius: where.radius,
        }
      : null,
    30000,
    225,
  )
  const boardOptions =
    page.type === 'board'
      ? {
          stop: page.stop.id,
          mode: !page.line && page.stop.modes.includes(filter.mode!) ? filter.mode : undefined,
          line: page.line?.id,
          at: page.at ?? 0,
        }
      : null
  const board = useTransit(
    'board',
    boardOptions,
    visible && page.type === 'board' && !page.at ? 30000 : 0,
  )
  const regularBoard = boardOptions && !boardOptions.line && !boardOptions.mode && !boardOptions.at
  const stored = selected && savedStops.find((s) => s.id === selected.id)
  const snapshot =
    regularBoard && (board.error || !board.value) ? savedDepartures(stored, now) : undefined
  useEffect(() => {
    if (!regularBoard || !stored || !board.value || board.error) return
    const refreshed = saveStop(stored, board.value, nowSeconds())
    save((list) => list.map((stop) => (stop.id === refreshed.id ? refreshed : stop)))
  }, [regularBoard, board.value, board.error, stored?.id])
  const line = useTransit('line', page.type === 'line' ? { line: page.line.id, at: page.at ?? 0 } : null)
  const detail = useTransit(
    'trip',
    page.type === 'trip'
      ? { operator: page.run.line.operator, ref: page.run.ref, day: page.run.day }
      : null,
    visible ? 20000 : 0,
  )
  const result = useTransit('plan', page.type === 'results' ? page.options : null)
  const trip = detail.value
  const journey = result.value?.journeys[choice]
  const variant = line.value?.variants[page.type === 'line' ? (page.variant ?? 0) : 0]
  const progress = trip ? serviceProgress(trip, now) : undefined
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
    go({ type: 'board', stop, line })
  }
  function openTrip(run: RunInfo) {
    if (page.type === 'trip') {
      shrink(false)
      followRun(true)
      return
    }
    go({ type: 'trip', run })
  }
  function openSearch(side?: Side) {
    write('')
    go({ type: 'search', side })
  }
  function changeFilter(v: TransitFilter) {
    setFilter(v)
    limitLine(undefined)
    if (isHome) {
      const target = localMap(v)
      if (v.operator || v.mode === 'train' || v.mode === 'tram')
        focus({ points: [target], zoom: v.mode === 'train' ? 11.8 : 14.1 })
    }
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
        back()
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
    setForm(endpoint ? { [side]: endpoint } : {})
    setDate({})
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
  }, [page])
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
  function overview() {
    if (segments.length) focus({ points: segments.flatMap((s) => s.path), maxZoom: 15.5 })
    else if (selected) focus({ points: [selected.coord], zoom: 15.7 })
    else focus({ points: [localMap(filter)], zoom: 14.1 })
  }
  useEffect(() => {
    if (selected || segments.length) overview()
  }, [selected, variant, journey, trip?.ref, trip?.day])
  useEffect(() => {
    if (follow && progress && !progress.done)
      focus({ points: [progress.coord], tracking: true, zoom: 15.4 })
  }, [follow, progress?.index, trip, Math.floor(now / 5)])
  const actions = useRef({ position, overview, openTrip, openBoard, pick, input })
  actions.current = { position, overview, openTrip, openBoard, pick, input }
  const vehicles = useMemo(() => {
    if (!trip) return area.value?.vehicles ?? emptyVehicles
    const vehicle = movingService(trip, now, progress)
    return vehicle ? [vehicle] : emptyVehicles
  }, [area.value, trip, trip && Math.floor(now / 5)])
  useLayoutEffect(() => {
    publish({
      segments,
      stops: markers,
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
      select: (v) => actions.current.openTrip(v),
    })
  }, [vehicles, segments, markers, location, selected, trip, tracked, publish])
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
        <LineSummary key={l.id} line={l} open={() => go({ type: 'line', line: l })} />
      ))}
    </>
  )
  const shortcuts = (
    <>
      <button className="be-search" onClick={() => openSearch()}>
        <Search size={20} />
        {tr('Gare, arrêt ou ligne')}
      </button>
      <button className="primary be-plan" onClick={() => plan()}>
        <CornerUpRight size={20} />
        {tr('Itinéraire')}
      </button>
    </>
  )
  const goToMap = () => {
    overview()
    if (phone) shrink(true)
  }
  const canFold = !searching && page.type !== 'planner'
  const headerActions = (
    <>
      {selected && (
        <Favorite
          active={routeStatus(selected)}
          onClick={() =>
            save((prev) =>
              routeStatus(selected)
                ? prev.filter((s) => s.id !== selected.id)
                : [saveStop(selected, regularBoard ? board.value : undefined, now), ...prev].slice(
                    0,
                    40,
                  ),
            )
          }
        />
      )}
      {phone && canFold && (
        <button className="icon-btn" onClick={() => shrink(true)} aria-label={tr('Réduire le panneau')}>
          <ChevronDown size={20} />
        </button>
      )}
    </>
  )

  return (
    <>
      <div className="be-top" data-map-surface="">
        <button className="be-metro" type="button" disabled={loadingLocal} onClick={metro}>
          <TrainFrontTunnel size={17} />
          {tr(loadingLocal ? 'Chargement…' : 'Métro de Charleroi')}
          <ChevronRight size={15} />
        </button>
        <button
          className="isolate"
          aria-label={tr('Informations et sources')}
          onClick={() => go({ type: 'about' })}
        >
          <Info size={19} />
        </button>
      </div>
      <aside
        className="sidebar be-side"
        data-be-page={page.type}
        data-mini={(phone && compact) || undefined}
      >
        {phone && (
          <Grip
            raise={compact ? () => shrink(false) : isHome ? () => openSearch() : undefined}
            lower={!compact ? (canFold ? () => shrink(true) : back) : undefined}
          />
        )}
        {phone && compact ? (
          <button className="be-compact" onClick={() => shrink(false)}>
            <span>{label}</span>
            <ChevronDown size={20} />
          </button>
        ) : (
          <section className="card be-card" ref={card}>
            {isHome ? (
              <div className="identity">
                <button
                  className="wordmark"
                  onClick={() => {
                    setFilter({})
                    focus({ points: [initial.center], zoom: 14 })
                  }}
                  title={tr('Réinitialiser la carte')}
                >
                  <img src="/haltigo.svg" alt="" width="38" />
                  <strong>
                    Haltigo <span>Maps</span>
                  </strong>
                </button>
                <button
                  className="icon-btn saved"
                  aria-label={tr('Mes favoris')}
                  onClick={() => go({ type: 'saved' })}
                >
                  <Star fill={favourites.length ? 'var(--yellow)' : 'none'} size={21} />
                </button>
                <button
                  className="icon-btn settings-trigger"
                  aria-label={updating ? tr('Paramètres, mise à jour disponible') : tr('Paramètres')}
                  onClick={settings}
                >
                  <Settings size={20} />
                  {updating && <i />}
                </button>
              </div>
            ) : (
              <Header title={label} onBack={back} actions={headerActions} />
            )}
            {isHome && (
              <>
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
                <div className="be-entry">{shortcuts}</div>
                <Filters filter={filter} change={changeFilter} />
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
                {!phone && (
                  <>
                    <div className="be-heading">
                      <h3>{tr('Arrêts à proximité')}</h3>
                      {active && (
                        <button className="be-link" onClick={() => changeFilter({})}>
                          {tr('Effacer les filtres')}
                        </button>
                      )}
                    </div>
                    <Loading state={area} />
                    {stops(available, openBoard)}
                    {area.value && !available.length && (
                      <p className="be-notice">{tr('Aucun arrêt pour ce filtre.')}</p>
                    )}
                  </>
                )}
              </>
            )}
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
                  {operatorLabel(page.stop.operator)} · {page.stop.modes.map(modeLabel).join(' · ')}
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

            {page.type === 'planner' && (
              <>
                <div className="be-fields">
                  {(['from', 'to'] as const).map((side) => (
                    <button
                      type="button"
                      className="be-field"
                      key={side}
                      onClick={() => openSearch(side)}
                      aria-label={
                        tr(side === 'from' ? 'Point de départ' : 'Destination') +
                        (form[side] ? ' · ' + form[side].name : '')
                      }
                    >
                      <i />
                      <span className="be-copy">
                        <small>{tr(side === 'from' ? 'Point de départ' : 'Destination')}</small>
                        <strong>{form[side]?.name ?? tr('Gare, arrêt ou adresse')}</strong>
                      </span>
                    </button>
                  ))}
                  <button
                    className="icon-btn be-exchange"
                    aria-label={tr('Inverser le trajet')}
                    onClick={() => setForm((f) => ({ from: f.to, to: f.from }))}
                  >
                    <ArrowUpDown size={18} />
                  </button>
                </div>
                <JourneyTime choice={options} />
                <div className="be-heading">
                  <h3>{tr('Réseaux')}</h3>
                  {active && (
                    <button className="be-link" onClick={() => changeFilter({})}>
                      {tr('Effacer les filtres')}
                    </button>
                  )}
                </div>
                {limit ? (
                  <button className="be-quiet" onClick={() => limitLine(undefined)}>
                    {tr('Cette ligne uniquement')} · {limit.name} <X size={16} />
                  </button>
                ) : (
                  <Filters filter={filter} change={changeFilter} />
                )}
                <button className="primary be-full" onClick={find} disabled={!form.from || !form.to}>
                  <Search size={18} />
                  {tr('Chercher un trajet')}
                </button>
              </>
            )}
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
            } else setDate({ mode, at: at ?? undefined })
          }}
        />
      )}
    </>
  )
}
