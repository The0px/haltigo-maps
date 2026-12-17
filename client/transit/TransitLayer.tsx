import { FleetMotion } from '../map/vehicleCorrection'
import { followVehicle } from '../map/followVehicle'
import type { GeoJSONSource, Map as GlMap, MapMouseEvent } from 'maplibre-gl'
import type { FeatureCollection, LineString } from 'geojson'
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tr } from '../../shared/i18n'
import { distance } from '../../shared/geo'
import type { Coord } from '../../shared/types'
import { cameraTools, guiding, standardOf } from '../map/standard'
import { canFrame } from '../map/viewport'
import { fleetFor, fleetZoom, footprint } from '../../shared/fleet'
import type { FleetLayer } from '../map/fleetLayer'
import { intersects, markerObstacles } from '../map/markers'
import {
  pinName,
  movingAt,
  type AreaTrack,
  type MovingService,
  type RunInfo,
  type TransitStop,
} from '../../shared/transit'
import type { TunnelPath } from '../../shared/tunnelProfile'
import type { Area } from './coverage'
import { LineBadge, operatorLabel, stopIcon } from './common'
import { ChevronRight, Signpost } from 'lucide-react'
import { Modal, useModal } from '../components/Modal'
import { clock } from '../../shared/time'
import { positionLabel } from './live'

export interface Segment extends AreaTrack {
  dashed?: boolean
}

export interface TransitDisplay {
  tunnel?: TunnelPath
  stops: TransitStop[]
  anchors?: Coord[]
  vehicles: MovingService[]
  segments: Segment[]
  tracks?: AreaTrack[]
  at?: number
  selected?: string
  following?: string
  locate: () => void
  reset: () => void
  choose: (stop: TransitStop) => void
  select: (run: RunInfo) => void
  move: (area: Area) => void
  pan: () => void
}
const source = 'haltigo-network'
const groundWays = source + '-ways'

// At street scale distinguish the two station entrances, a bus lane
// and the individual tracks. All of them use the same camera as the fleet.
function drawWays(map: GlMap, routes: AreaTrack[]) {
  const data: FeatureCollection<LineString> = {
    type: 'FeatureCollection',
    features: routes
      .filter((t) => t.kind && t.path.length > 1)
      .map((t) => ({
        type: 'Feature',
        properties: { kind: t.kind },
        geometry: { type: 'LineString', coordinates: t.path },
      })),
  }
  const layer = map.getSource(groundWays) as GeoJSONSource | undefined
  if (layer) {
    layer.setData(data)
    return
  }
  map.addSource(groundWays, { type: 'geojson', data })
  const layers = [
    ['lane', '#a8b8c8', 12, 0.75],
    ['lane', '#d2dde8', 10, 0.98],
    ['lane', '#ffffff', 1, 0.75],
    ['rail', '#728398', 3.2, 0.86],
    ['rail', '#e7eaef', 1.4, 1],
  ] as const
  for (const [index, [kind, color, width, opacity]] of layers.entries())
    map.addLayer({
      id: groundWays + '-' + index,
      source: groundWays,
      type: 'line',
      minzoom: kind === 'lane' ? 16 : 16.5,
      filter: ['==', ['get', 'kind'], kind],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': color,
        'line-width': width,
        'line-opacity': opacity,
        ...(index === 2 ? { 'line-dasharray': [4, 6] } : {}),
      },
    })
}
function drawSource(map: GlMap, segments: Segment[], background = false) {
  const data: FeatureCollection<LineString> = {
    type: 'FeatureCollection',
    features: segments
      .filter((v) => v.path.length > 1)
      .map((s) => ({
        type: 'Feature',
        properties: { color: s.color, dashed: !!s.dashed, offset: s.offset ?? 0, background },
        geometry: { type: 'LineString', coordinates: s.path },
      })),
  }
  const layer = map.getSource(source) as GeoJSONSource | undefined
  if (layer) {
    layer.setData(data)
    return
  }
  map.addSource(source, { type: 'geojson', data })
  for (const k of ['border', 'line', 'dotted']) {
    const border = k === 'border'
    const dotted = k === 'dotted'
    map.addLayer({
      id: source + '-' + k,
      source,
      type: 'line',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      ...(!border
        ? { filter: ['==', ['get', 'dashed'], dotted] as ['==', ['get', string], boolean] }
        : {}),
      paint: {
        'line-color': border ? '#ffffff' : ['get', 'color'],
        'line-width': ['case', ['get', 'background'], border ? 7 : 4, border ? 9 : 5],
        'line-opacity': ['case', ['get', 'background'], border ? 0.76 : 0.87, border ? 0.86 : 1],
        'line-offset': ['get', 'offset'],
        ...(dotted ? { 'line-dasharray': [1.6, 1.7] } : {}),
      },
    })
  }
}
function terminalLabel(v: MovingService) {
  return v.terminal
    ? [
        tr(
          v.terminal.event === 'pending'
            ? 'Départ à confirmer'
            : v.terminal.event === 'departure'
              ? 'Départ prévu'
              : 'Arrivée prévue',
        ),
        clock(v.when),
        tr('Voie {0}', v.terminal.platform),
      ].join(' · ')
    : undefined
}
function vehicleLabel(v: MovingService) {
  return [
    v.line.name,
    v.number,
    v.destination,
    terminalLabel(v),
    positionLabel(v.source, !!v.trace?.coast),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function TransitLayer({
  map,
  view,
  labels,
  reduced,
  suspended,
}: {
  map: GlMap
  view: TransitDisplay
  labels: boolean
  reduced?: boolean
  suspended?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const current = useRef(view)
  const [motion] = useState(() => new FleetMotion())
  const fleet = useRef<FleetLayer | undefined>(undefined)
  const prepareLayer = useRef<() => void>(() => {})
  const redraw = useRef<() => void>(() => {})
  const [choices, setChoices] = useState<MovingService[]>()
  const modal = useModal(() => setChoices(undefined))
  const shared = useRef(new Map<MovingService, MovingService[]>())
  const visible = !!view.vehicles.length
  const paused = useRef(suspended)
  paused.current = suspended
  useLayoutEffect(() => {
    let closed = false
    let layer: FleetLayer | undefined
    let loading = false
    async function prepare() {
      if (
        loading ||
        layer ||
        !current.current.vehicles.length ||
        map.getZoom() < fleetZoom ||
        paused.current
      )
        return
      loading = true
      try {
        const { FleetLayer } = await import('../map/fleetLayer')
        if (closed) return
        layer = new FleetLayer(cameraTools(map).MercatorCoordinate, () => redraw.current(), motion)
        map.addLayer(layer)
        fleet.current = layer
        map.once('render', () => {
          if (!closed) redraw.current()
        })
        map.triggerRepaint()
      } catch {
        if (!closed) redraw.current()
      }
    }
    const show = () => {
      void prepare()
    }
    const attach = () => {
      void prepare()
      redraw.current()
    }
    map.on('zoomend', show)
    map.on('movestart', show)
    map.on('idle', attach)
    prepareLayer.current = show
    void prepare()
    return () => {
      closed = true
      map.off('zoomend', show)
      map.off('movestart', show)
      map.off('idle', attach)
      prepareLayer.current = () => {}
      fleet.current = undefined
      if (layer)
        try {
          if (map.getLayer(layer.id)) map.removeLayer(layer.id)
        } catch {
          /* Map already detached. */
        }
    }
  }, [map, motion])
  useLayoutEffect(() => {
    fleet.current?.setSuspended(!!suspended)
    if (visible && !suspended && !fleet.current) prepareLayer.current()
  }, [visible, map, suspended])

  current.current = view
  useLayoutEffect(() => {
    motion.update(view.vehicles, view.at ?? Date.now() / 1000, !reduced && !view.at && !suspended)
  }, [motion, view.vehicles, view.at, reduced, suspended])
  useLayoutEffect(() => {
    const host = ref.current
    if (!host || !view.following || suspended || !standardOf(map)) return
    // Google handles gestures in a separate frame. A drag or pinch starting
    // on a stop must reach it too. Hit-test only a confirmed single tap,
    // leaving the buttons and their keyboard handlers in the accessible DOM.
    host.dataset.following = ''
    const tap = (event: MapMouseEvent) => {
      if (guiding(map) || host.closest('.picking')) return
      const point = map.project(event.lngLat)
      const origin = host.getBoundingClientRect()
      const x = point.x + origin.left,
        y = point.y + origin.top
      for (const button of host.querySelectorAll<HTMLButtonElement>(':scope > button:not([hidden])')) {
        const rect = button.getBoundingClientRect()
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          button.click()
          return
        }
      }
    }
    map.on('click', tap)
    return () => {
      delete host.dataset.following
      map.off('click', tap)
    }
  }, [map, view.following, suspended])
  useLayoutEffect(() => {
    if (!view.following || suspended) return
    return followVehicle(
      map,
      (time) => {
        const state = current.current
        const run = state.vehicles[0]
        if (!run || !state.following || paused.current) return
        const when = state.at ?? time
        return motion.position(run, when)
      },
      !!reduced,
    )
  }, [map, view.following, suspended, reduced, motion])
  useLayoutEffect(() => {
    const changed = () => {
      if (paused.current || guiding(map) || current.current.following) return
      const c = map.getCenter()
      const zoom = map.getZoom()
      const container = map.getContainer()
      if (!canFrame(container)) return
      const { clientWidth: w, clientHeight: h } = container
      const center = c.toArray()
      const reach = (x: number, y: number) => distance(center, map.unproject([x, y]).toArray())
      const sides = reach(w, h / 2)
      const meters = Math.max(sides, reach(w, h), Math.min(reach(w, h * 0.16), sides * 2.35))
      const radius = Math.min(15000, Math.max(520, Math.ceil(meters / 100) * 100))
      // The local phone location is never sent as a precise map query.
      current.current.move({
        center: [Math.round(c.lng * 1000) / 1000, Math.round(c.lat * 1000) / 1000],
        radius,
        zoom: Math.round(zoom),
      })
    }
    if (suspended) return
    map.on('moveend', changed)
    // A settings change may have recentered the map while a dialog was open.
    if (!map.isMoving()) changed()
    return () => {
      map.off('moveend', changed)
    }
  }, [map, suspended])
  useLayoutEffect(() => {
    drawWays(map, view.tracks ?? [])
  }, [map, view.tracks])
  useLayoutEffect(() => {
    const routes = view.segments.length ? view.segments : (view.tracks ?? []).filter((t) => !t.kind)
    if (routes.length || map.getSource(source)) drawSource(map, routes, !view.segments.length)
  }, [map, view.segments, view.tracks])
  useLayoutEffect(
    () => () => {
      try {
        if (map.getSource(groundWays)) drawWays(map, [])
        if (map.getSource(source)) drawSource(map, [])
      } catch {
        /* GL context was released */
      }
    },
    [map],
  )
  useLayoutEffect(() => {
    const host = ref.current
    if (!host) return
    const container = map.getContainer()
    const controls = Array.from(
      container
        .closest('.app')
        ?.querySelectorAll(
          '.sidebar,.top-controls>*,.data-link,.map-tools,.credits,.maplibregl-ctrl-attrib',
        ) ?? [],
    )
    const elements = Array.from(host.children as HTMLCollectionOf<HTMLElement>)
    for (const el of elements) {
      el.hidden = false
      el.removeAttribute('data-dot')
    }
    const marks = elements
      .map((el) => ({
        el,
        coord: [+el.dataset.x!, +el.dataset.y!] as Coord,
        v: el.dataset.vehicle != null ? view.vehicles[+el.dataset.vehicle] : undefined,
        priority: el.hasAttribute('data-vehicle')
          ? 2
          : el.hasAttribute('data-selected')
            ? 1.5
            : el.hasAttribute('data-central')
              ? 1.2
              : el.hasAttribute('data-rail')
                ? 1
                : 0,
        w: el.offsetWidth,
        h: el.offsetHeight,
      }))
      .sort((a, b) => b.priority - a.priority)
    const hasMotion = marks.some((m) => m.v)
    let w = 0,
      h = 0,
      blocked: ReturnType<typeof markerObstacles> = []
    const layout = (tick = false) => {
      if (document.hidden || paused.current || guiding(map)) return
      const occupied = blocked.slice()
      const layer = fleet.current
      const model = !!layer?.usable()
      const shown = new Map<MovingService, Coord>()
      const platforms: { x: number; y: number }[] = []
      const focus = !!view.segments.length
      const detail = map.getZoom()
      const phone = w < 760
      const time = view.at ?? Date.now() / 1000
      const move = tick && !reduced && !map.isMoving()
      shared.current.clear()
      const grouped = new Set<MovingService>()
      if (model && layer) {
        for (const { run, pose, others } of layer.group(view.vehicles, focus, time)) {
          shown.set(run, pose.coord)
          if (others.length) {
            shared.current.set(run, [run, ...others])
            for (const other of others) grouped.add(other)
          }
        }
      }
      for (const { el, coord, v, priority, w: width, h: height } of marks) {
        if (v && grouped.has(v)) {
          if (!el.hidden) el.hidden = true
          continue
        }
        const shape = v ? shown.get(v) : undefined
        const options = v && shared.current.get(v)
        if (v) {
          const label = options ? tr('{0} véhicules au même endroit', options.length) : vehicleLabel(v)
          if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label)
          const count = el.lastElementChild!
          const text = options ? '+' + (options.length - 1) : ''
          if (count.textContent !== text) count.textContent = text
        }
        const point = v ? (shape ?? motion.position(v, time)) : coord
        const p = point && map.project(point)
        const box = { x: p?.x ?? 0, y: p?.y ?? 0, w: width + 6, h: height + 5 }
        const lift =
          shape && v
            ? Math.round(21 + Math.min(18, footprint(fleetFor(v.line), detail, phone, focus) * 0.095))
            : 0
        if (options) box.w += 33
        if (lift) {
          box.y -= lift * 0.45
          box.h += lift
          box.w = Math.max(box.w, Math.min(92, footprint(fleetFor(v!.line), detail, phone, focus) * 0.8))
        }
        const atTrain =
          !v && priority < 2 && platforms.find((c) => Math.hypot(box.x - c.x, box.y - c.y) < 26)
        if (atTrain) box.y = Math.max(box.y, atTrain.y + 40)
        else if (
          priority === 1.5 &&
          occupied.length > blocked.length &&
          intersects(box, occupied[blocked.length])
        )
          box.y += 31
        const overlaps = () =>
          box.x < box.w / 2 ||
          box.y < box.h / 2 ||
          box.x > w - box.w / 2 ||
          box.y > h - box.h / 2 ||
          occupied.some((o) => intersects(box, o))
        // Keep a small tap target if the label would overlap a neighbouring stop.
        const compact = !!point && ((!v && width > 35) || (!!v && !options)) && overlaps()
        if (compact) {
          if (v) {
            box.w = 25
            box.h = 25
            box.y = (p?.y ?? 0) - lift
          } else box.w = 36
        }
        const hidden = !point || overlaps()
        if (el.hidden !== hidden) el.hidden = hidden
        if (hidden) continue
        occupied.push({ ...box })
        if (el.hasAttribute('data-dot') !== compact) el.toggleAttribute('data-dot', compact)
        if (v) {
          if (p && (v.line.mode !== 'bus' || view.selected)) platforms.push(p)
          if (el.hasAttribute('data-mesh') !== !!shape) el.toggleAttribute('data-mesh', !!shape)
          if (lift && !compact) box.y -= lift * 0.55
          const projected = !!v.trace?.coast && time > v.time
          if (el.hasAttribute('data-projected') !== projected)
            el.toggleAttribute('data-projected', projected)
          const animate = !shape && move && motion.until <= time && movingAt(v, time)
          if (el.hasAttribute('data-moving') !== animate) el.toggleAttribute('data-moving', animate)
        }
        const transform =
          'translate3d(' + box.x.toFixed(1) + 'px,' + box.y.toFixed(1) + 'px,0) translate(-50%,-50%)'
        if (el.style.transform !== transform) el.style.transform = transform
      }
      layer?.update([...shown.keys()], !!reduced || !!view.at, focus, time)
    }
    redraw.current = layout
    function measure() {
      if (!canFrame(container)) return
      blocked = markerObstacles(container, controls)
      w = container.clientWidth
      h = container.clientHeight
      layout()
    }
    function drag() {
      layout()
    }
    const observer = new ResizeObserver(measure)
    for (const node of [container, ...controls]) observer.observe(node)
    map.on('move', drag)
    document.addEventListener('visibilitychange', drag)
    let timer: number | undefined
    const tick = () => {
      if (!document.hidden && !paused.current && !map.isMoving()) layout(true)
      const now = Date.now() / 1000
      const moving =
        !reduced &&
        !document.hidden &&
        fleet.current?.usable() &&
        view.vehicles.some((v) => movingAt(v, now))
      const correcting = !document.hidden && !paused.current && motion.until > now
      timer = window.setTimeout(tick, reduced ? 5000 : correcting ? 50 : moving ? 180 : 1000)
    }
    if (hasMotion && !view.at)
      timer = window.setTimeout(tick, motion.until > Date.now() / 1000 ? 50 : 250)
    measure()
    return () => {
      map.off('move', drag)
      redraw.current = () => {}
      observer.disconnect()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', drag)
    }
  }, [
    map,
    motion,
    view.vehicles,
    view.stops,
    view.anchors,
    view.at,
    view.selected,
    view.segments.length,
    suspended,
    labels,
    reduced,
  ])
  const stops = view.selected
    ? [...view.stops].sort((a, b) => Number(b.id === view.selected) - Number(a.id === view.selected))
    : view.stops
  return createPortal(
    <div ref={ref} className="be-layer">
      {view.vehicles.map((v, i) => (
        <button
          data-vehicle={i}
          key={v.line.operator + v.ref + v.day}
          className="be-vehicle"
          data-source={v.source}
          data-x={v.coord[0]}
          data-y={v.coord[1]}
          onClick={() => {
            const group = shared.current.get(v)
            if (group) setChoices(group)
            else view.select(v)
          }}
          title={terminalLabel(v)}
          aria-label={vehicleLabel(v)}
        >
          <LineBadge line={v.line} />
          <small className="be-count" aria-hidden="true" />
        </button>
      ))}
      {stops.map((s, i) => {
        const Icon = stopIcon(s)
        const point = view.anchors?.[i] ?? s.coord
        return (
          <button
            key={s.id + '-' + i}
            className={'be-pin ' + s.operator}
            data-x={point[0]}
            data-y={point[1]}
            data-central={(!view.selected && !view.segments.length && i === 0) || undefined}
            data-rail={s.modes.some((m) => m !== 'bus') || undefined}
            data-selected={s.id === view.selected || undefined}
            aria-label={s.name}
            onClick={() => view.choose(s)}
          >
            <Icon size={16} />
            {(labels || s.id === view.selected) && <span>{pinName(s)}</span>}
          </button>
        )
      })}
      {choices && (
        <Modal title={tr('Quel véhicule veux-tu suivre ?')} icon={Signpost} control={modal}>
          {choices.map((v) => (
            <button
              type="button"
              className="be-row be-run-choice"
              key={v.line.operator + v.day + v.ref}
              onClick={() => void modal.finish(() => view.select(v))}
            >
              <LineBadge line={v.line} number={v.number} />
              <span className="be-copy">
                <strong>{v.destination}</strong>
                <small>
                  {operatorLabel(v.line.operator)} · {v.next} · {terminalLabel(v) ?? clock(v.when)}
                </small>
              </span>
              <ChevronRight size={18} />
            </button>
          ))}
        </Modal>
      )}
    </div>,
    map.getCanvasContainer(),
  )
}
