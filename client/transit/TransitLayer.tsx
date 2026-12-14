import type { GeoJSONSource, Map as GlMap } from 'maplibre-gl'
import type { FeatureCollection, LineString } from 'geojson'
import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { tr } from '../../shared/i18n'
import { distance } from '../../shared/geo'
import type { Coord } from '../../shared/types'
import { intersects, markerObstacles } from '../map/markers'
import { displayedCoord, type MovingService, type RunInfo, type TransitStop } from '../../shared/transit'
import { LineBadge, stopIcon } from './common'
export interface Segment {
  path: Coord[]
  color: string
  dashed?: boolean
}
export type Area = { center: Coord; radius: number; zoom: number }
export interface TransitDisplay {
  stops: TransitStop[]
  vehicles: MovingService[]
  segments: Segment[]
  selected?: string
  you?: Coord
  locate: () => void
  reset: () => void
  choose: (stop: TransitStop) => void
  select: (run: RunInfo) => void
  move: (area: Area) => void
  pan: () => void
}
const source = 'haltigo-network'
function drawSource(map: GlMap, segments: Segment[]) {
  const data: FeatureCollection<LineString> = {
    type: 'FeatureCollection',
    features: segments
      .filter((v) => v.path.length > 1)
      .map((s) => ({
        type: 'Feature',
        properties: { color: s.color, dashed: !!s.dashed },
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
        'line-width': border ? 9 : 5,
        'line-opacity': border ? 0.86 : 1,
        ...(dotted ? { 'line-dasharray': [1.6, 1.7] } : {}),
      },
    })
  }
}
function pinName(stop: TransitStop) {
  if (stop.operator !== 'tec') return stop.name
  // LETEC prefixes local stops with the municipality in uppercase.
  return stop.name.replace(/^(?:[\p{Lu}.'’()-]{2,}\s+)+(?=\p{Lu}\p{Ll})/u, '')
}
export function TransitLayer({
  map,
  view,
  labels,
  reduced,
}: {
  map: GlMap
  view: TransitDisplay
  labels: boolean
  reduced?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const current = useRef(view)
  current.current = view
  useLayoutEffect(() => {
    const changed = () => {
      const c = map.getCenter()
      const zoom = map.getZoom()
      const meters = distance(
        c.toArray(),
        map.unproject([map.getContainer().clientWidth / 2, map.getContainer().clientHeight]).toArray(),
      )
      const radius = Math.min(15000, Math.max(400, Math.ceil((meters * 1.6) / 200) * 200))
      // The local phone location is never sent as a precise map query.
      current.current.move({
        center: [Math.round(c.lng * 1000) / 1000, Math.round(c.lat * 1000) / 1000],
        radius,
        zoom: Math.round(zoom),
      })
    }
    map.on('moveend', changed)
    changed()
    return () => {
      map.off('moveend', changed)
    }
  }, [map])
  useLayoutEffect(() => {
    if (view.segments.length || map.getSource(source)) drawSource(map, view.segments)
  }, [map, view.segments])
  useLayoutEffect(
    () => () => {
      try {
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
          '.be-side,.be-top>button,.map-tools,.credits,.mapboxgl-ctrl-logo,.maplibregl-ctrl-attrib',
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
        priority: el.hasAttribute('data-force')
          ? 3
          : el.hasAttribute('data-selected')
            ? 2
            : el.hasAttribute('data-central')
              ? 1.5
              : el.hasAttribute('data-vehicle')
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
      if (document.hidden) return
      const occupied = blocked.slice()
      const time = Date.now() / 1000
      const move = tick && !reduced && !map.isMoving()
      for (const { el, coord, v, priority, w: width, h: height } of marks) {
        const point = v ? displayedCoord(v, time) : coord
        const p = point && map.project(point)
        const box = { x: p?.x ?? 0, y: p?.y ?? 0, w: width + 6, h: height + 5 }
        if (
          priority === 2 &&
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
        const compact = !!point && !v && width > 35 && overlaps()
        if (compact) box.w = 36
        const hidden = !point || overlaps()
        if (el.hidden !== hidden) el.hidden = hidden
        if (hidden) continue
        occupied.push(box)
        if (el.hasAttribute('data-dot') !== compact) el.toggleAttribute('data-dot', compact)
        if (v) {
          const animate = move && !!v.samples?.length
          if (el.hasAttribute('data-moving') !== animate) el.toggleAttribute('data-moving', animate)
        }
        const transform =
          'translate3d(' + box.x.toFixed(1) + 'px,' + box.y.toFixed(1) + 'px,0) translate(-50%,-50%)'
        if (el.style.transform !== transform) el.style.transform = transform
      }
    }
    function measure() {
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
    const timer = hasMotion ? window.setInterval(() => layout(true), reduced ? 5000 : 1000) : undefined
    measure()
    return () => {
      map.off('move', drag)
      observer.disconnect()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', drag)
    }
  }, [map, view.vehicles, view.stops, view.selected, view.you, view.segments.length, labels, reduced])
  const stops = view.selected
    ? [...view.stops].sort((a, b) => Number(b.id === view.selected) - Number(a.id === view.selected))
    : view.stops
  return createPortal(
    <div ref={ref} className="be-layer">
      {view.you && <span className="be-you" data-force="" data-x={view.you[0]} data-y={view.you[1]} />}
      {view.vehicles.map((v, i) => (
        <button
          data-vehicle={i}
          key={v.line.operator + v.ref + v.day}
          className="be-vehicle"
          data-source={v.source}
          data-x={v.coord[0]}
          data-y={v.coord[1]}
          onClick={() => view.select(v)}
          aria-label={
            v.line.name +
            ' · ' +
            v.destination +
            ' · ' +
            (v.source === 'gps'
              ? tr('Position transmise')
              : v.source === 'network'
                ? tr('Position du réseau')
                : tr('Position estimée'))
          }
        >
          <LineBadge line={v.line} />
        </button>
      ))}
      {stops.map((s, i) => {
        const Icon = stopIcon(s)
        return (
          <button
            key={s.id + '-' + i}
            className={'be-pin ' + s.operator}
            data-x={s.coord[0]}
            data-y={s.coord[1]}
            data-central={(!view.selected && !view.segments.length && i === 0) || undefined}
            data-selected={s.id === view.selected || undefined}
            aria-label={s.name}
            onClick={() => view.choose(s)}
          >
            <Icon size={16} />
            {(labels || s.id === view.selected) && <span>{pinName(s)}</span>}
          </button>
        )
      })}
    </div>,
    map.getCanvasContainer(),
  )
}
