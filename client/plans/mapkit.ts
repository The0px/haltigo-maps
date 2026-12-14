import type { Annotation, SearchAutocompleteResult } from 'apple-mapkit'
import { pinLayout, placeBounds } from './viewport'
import { suggestions } from './suggestions'
import { inBelgium } from '../../shared/geo'
import { locale, tr } from '../../shared/i18n'
import { load } from '@apple/mapkit-loader'
import type { AppleSession } from '../../shared/plans'
import { stationEntrances } from '../../shared/stationAccess'
import type { Coord } from '../../shared/types'
import { api } from '../api'

async function mapKit<T extends { token: string }>(
  session: () => Promise<T>,
  signal: AbortSignal,
  fail: () => void,
  search = false,
) {
  const firstSession = await session()
  const { token } = firstSession
  signal.throwIfAborted()
  const kit = await load({ version: '6', language: locale() })
  signal.throwIfAborted()
  kit.addEventListener('error', fail, { signal })
  let first = true
  const ready = new Promise<void>((resolve) => {
    kit.addEventListener('configuration-change', () => resolve(), { once: true, signal })
  })
  kit.init({
    language: locale(),
    authorizationCallback(done) {
      if (first) {
        first = false
        done(token)
      } else
        void session()
          .then((s) => done(s.token))
          .catch(fail)
    },
  })
  if (!kit.load) throw Error(tr('MapKit JS indisponible'))
  const modules = ['map', 'annotations']
  if (search) modules.push('services')
  await Promise.all([kit.load(modules), ready])
  signal.throwIfAborted()
  return { kit, firstSession }
}

export async function openMap(
  host: HTMLElement,
  stationId: string,
  signal: AbortSignal,
  fail: () => void,
  select: (index: number) => void,
) {
  const {
    kit,
    firstSession: { station },
  } = await mapKit(() => api<AppleSession>('plans', { station: stationId }, signal), signal, fail)
  function point([lon, lat]: Coord) {
    return new kit.Coordinate(lat, lon)
  }
  const center = point(station.coord)
  const entries = stationEntrances(station.id)
  const region = new kit.CoordinateRegion(center, new kit.CoordinateSpan(0.0025, 0.0032))
  const map = new kit.Map(host, {
    region,
    showsZoomControl: true,
    showsMapTypeControl: false,
    showsUserLocationControl: false,
    showsPointsOfInterest: false,
    isRotationEnabled: true,
  })
  signal.addEventListener('abort', () => map.destroy(), { once: true })
  const stop = new kit.MarkerAnnotation(center, {
    title: station.name,
    titleVisibility: entries.length > 1 ? kit.FeatureVisibility.Hidden : kit.FeatureVisibility.Adaptive,
    subtitle: station.lines.join(' · '),
    color: '#1d2637',
    glyphColor: '#ffcf30',
    glyphText: 'M',
    displayPriority: kit.AnnotationDisplayPriority.Required,
  })
  const labels = entries.map((_, i) => {
    const el = document.createElement('span')
    el.className = 'gate-pin'
    el.dataset.number = String(i + 1)
    el.toggleAttribute('data-current', i === 0 && entries.length > 1)
    return el
  })
  const markers = entries.map(
    (coord, i) =>
      new kit.Annotation(point(coord), () => labels[i], {
        title: entries.length === 1 ? tr('Entrée') : tr('Entrée') + ' ' + (i + 1),
        calloutEnabled: false,
        animates: false,
        displayPriority: kit.AnnotationDisplayPriority.Required,
      }),
  )
  // Keep the tip on the real door. Only separate the number discs of a
  // close pair, and recompute after a gesture rather than on every frame.
  function align() {
    if (signal.aborted || markers.length < 2) return
    const points = markers.map((m) => map.convertCoordinateToPointOnPage(m.coordinate))
    for (const [i, p] of points.entries()) {
      const j = points.findIndex((q, k) => i !== k && Math.hypot(p.x - q.x, p.y - q.y) < 33)
      const peer = points[j]
      const left = peer && (p.x === peer.x ? i < j : p.x < peer.x)
      labels[i].dataset.side = peer ? (left ? 'left' : 'right') : ''
    }
  }
  for (const name of ['region-change-end', 'rotation-end', 'zoom-end'])
    map.addEventListener(name, align, { signal })
  const all = [stop, ...markers]
  map.addAnnotations(all)
  function fit() {
    if (!signal.aborted && markers.length)
      map.showItems(all, { animate: false, padding: new kit.Padding(60, 40, 64, 40) })
    align()
  }
  fit()
  const observer = new ResizeObserver(fit)
  observer.observe(host)
  signal.addEventListener('abort', () => observer.disconnect(), { once: true })
  map.addEventListener(
    'select',
    () => {
      const index = markers.findIndex((p) => p === map.selectedAnnotation)
      if (index >= 0) {
        labels.forEach((label, i) =>
          label.toggleAttribute('data-current', i === index && entries.length > 1),
        )
        select(index)
      }
    },
    { signal },
  )
  return {
    station,
    entries,
    highlight(i: number) {
      const pin = markers[i]
      if (!pin || signal.aborted) return
      map.selectedAnnotation = pin
      map.setCenterAnimated(
        pin.coordinate,
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      )
    },
  }
}
export type PlansMap = Awaited<ReturnType<typeof openMap>>

// Keep the search, Apple annotations and exact place coordinates in the same document.
export async function openPlaceMap(
  host: HTMLElement,
  [lon, lat]: Coord,
  city: string,
  signal: AbortSignal,
  fail: () => void,
  onPick: (index: number) => void,
) {
  const { kit } = await mapKit(
    () => api<{ token: string }>('plans', { search: true }, signal),
    signal,
    fail,
    true,
  )
  const region = new kit.CoordinateRegion(
    new kit.Coordinate(lat, lon),
    new kit.CoordinateSpan(0.044, 0.075),
  )
  const map = new kit.Map(host, {
    region,
    showsZoomControl: true,
    showsMapTypeControl: false,
    showsUserLocationControl: false,
    isRotationEnabled: false,
  })
  signal.addEventListener('abort', () => map.destroy(), { once: true })
  const search = new kit.Search({
    region,
    language: locale(),
    limitToCountries: 'BE',
    getsUserLocation: false,
    includeAddresses: true,
    includeQueries: false,
    includePointsOfInterest: true,
  })
  let pins: Annotation[] = []
  map.addEventListener(
    'select',
    () => {
      const chosen = map.selectedAnnotation
      if (!chosen) return
      const index = pins.indexOf(chosen)
      const number = Number(labels[index]?.dataset.number)
      if (number > 0) onPick(number - 1)
    },
    { signal },
  )
  const labels: HTMLElement[] = []
  function align() {
    if (signal.aborted || !pins.length) return
    const box = host.getBoundingClientRect()
    const points = pins.map((p) => map.convertCoordinateToPointOnPage(p.coordinate))
    const offsets = pinLayout(points, box.left, box.width)
    offsets.forEach(({ dx, dy }, i) => {
      const style = labels[i].style
      style.setProperty('--shift', dx + 'px')
      style.setProperty('--lift', dy + 'px')
      style.setProperty('--length', Math.hypot(dx, 22 - dy) + 'px')
      style.setProperty('--angle', Math.atan2(dx, 22 - dy) + 'rad')
    })
  }
  map.addEventListener('region-change-end', align, { signal })
  function clear() {
    if (pins.length) map.removeAnnotations(pins)
    pins = []
    labels.length = 0
  }
  function fit() {
    if (signal.aborted || !pins.length) return
    const box = placeBounds(
      pins.map(({ coordinate: p }) => [p.longitude, p.latitude]),
      host.clientWidth,
      host.clientHeight,
    )
    if (!box) return
    map.setRegionAnimated(
      new kit.CoordinateRegion(
        new kit.Coordinate(box.lat, box.lon),
        new kit.CoordinateSpan(box.dy, box.dx),
      ),
      false,
    )
    align()
  }
  let frame = 0
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(fit)
  })
  observer.observe(host)
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    },
    { once: true },
  )
  function pin(coordinate: InstanceType<typeof kit.Coordinate>, title: string, number?: number) {
    const label = document.createElement('span')
    label.className = 'gate-pin'
    label.dataset.number = number ? String(number) : '•'
    label.toggleAttribute('data-current', !number)
    labels.push(label)
    pins.push(
      new kit.Annotation(coordinate, () => label, {
        title,
        animates: false,
        calloutEnabled: false,
        displayPriority: kit.AnnotationDisplayPriority.Required,
      }),
    )
  }
  function draw() {
    if (!pins.length) return
    map.addAnnotations(pins)
    fit()
  }
  return {
    clear,
    async complete(query: string, request: AbortSignal) {
      const choices = await suggestions(query, city, request, (text) =>
        search.autocomplete(text, { signal: request }),
      )
      signal.throwIfAborted()
      clear()
      choices.forEach((s, i) => {
        if (s.coordinate) pin(s.coordinate, s.displayLines[0], i + 1)
      })
      draw()
      return choices
    },
    async locate(item: SearchAutocompleteResult, request: AbortSignal) {
      const { places } = await search.search(item, { signal: request })
      request.throwIfAborted()
      signal.throwIfAborted()
      const match = places.find(
        (p) =>
          (!p.countryCode || p.countryCode === 'BE') &&
          p.coordinate &&
          inBelgium([p.coordinate.longitude, p.coordinate.latitude]),
      )
      if (!match?.coordinate) return
      clear()
      pin(match.coordinate, match.name || item.displayLines[0])
      draw()
      return [match.coordinate.longitude, match.coordinate.latitude] as Coord
    },
    stops(stops: { coord: Coord; name: string }[]) {
      if (!pins.length) return
      labels.length = 1
      const old = pins.splice(1)
      if (old.length) map.removeAnnotations(old)
      stops.forEach(({ coord: [x, y], name }, i) => pin(new kit.Coordinate(y, x), name, i + 1))
      if (pins.length > 1) {
        map.addAnnotations(pins.slice(1))
        fit()
      }
    },
  }
}
export type PlaceMap = Awaited<ReturnType<typeof openPlaceMap>>
