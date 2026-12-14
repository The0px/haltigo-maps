import { locale, tr } from '../../shared/i18n'
import { load } from '@apple/mapkit-loader'
import type { AppleSession } from '../../shared/plans'
import { stationEntrances } from '../../shared/stationAccess'
import type { Coord } from '../../shared/types'
import { api } from '../api'

export async function openMap(
  host: HTMLElement,
  stationId: string,
  signal: AbortSignal,
  fail: () => void,
  select: (index: number) => void,
) {
  function session() {
    return api<AppleSession>('plans', { station: stationId }, signal)
  }
  const { station, token } = await session()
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
  await Promise.all([kit.load(['map', 'annotations']), ready])
  signal.throwIfAborted()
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
