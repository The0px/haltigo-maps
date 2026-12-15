import type { Map as GlMap, ErrorEvent as MapError } from 'maplibre-gl'
import { tr } from '../../shared/i18n'
import { stationEntrances } from '../../shared/stationAccess'
import { metroDirectory } from '../metroDirectory'
import { readStored } from '../data'
import { googleEnabled } from '../preferences'
import { cameraTools, loadLocal, loadStandard, startStandard } from '../map/standard'
import { cityStyle, vectorView } from '../map/style'
import { pinLayout, placeBounds } from './viewport'

export async function openMap(
  host: HTMLElement,
  stationId: string,
  signal: AbortSignal,
  fail: () => void,
  select: (i: number) => void,
) {
  const stations = metroDirectory().stations
  if (!Object.hasOwn(stations, stationId)) throw Error('Station')
  const station = stations[stationId]
  const entries = stationEntrances(stationId)
  const points = [station.coord, ...entries]
  const google = googleEnabled(readStored('preferences', {})) && (await loadStandard())
  signal.throwIfAborted()
  const options = {
    center: station.coord,
    zoom: 16.5,
    pitch: 0,
    bearing: 0,
    locale: { 'Map.Title': tr('Accès à la station') },
  }
  function setup(map: GlMap, provider: boolean) {
    return new Promise<GlMap>((resolve, reject) => {
      let finished = false
      const end = () => {
        if (finished) return
        finished = true
        clearTimeout(deadline)
        signal.removeEventListener('abort', cancel)
        map.off('error', error)
        map.off('idle', loaded)
      }
      const cancel = () => {
        end()
        map.remove()
        reject(Error('Plan'))
      }
      const error = (ev: MapError) => {
        if (provider || [401, 403, 429].includes((ev.error as Error & { status: number }).status))
          cancel()
      }
      const loaded = () => {
        if (!map.areTilesLoaded()) return
        end()
        resolve(map)
      }
      const deadline = window.setTimeout(cancel, provider ? 7700 : 6000)
      signal.addEventListener('abort', cancel, { once: true })
      map.on('error', error)
      map.on('idle', loaded)
    })
  }
  async function create() {
    const scene = document.createElement('div')
    scene.className = 'access-scene'
    host.append(scene)
    if (google) {
      try {
        return await setup(startStandard(google, scene, options), true)
      } catch {
        signal.throwIfAborted()
        scene.replaceChildren()
        scene.className = 'access-scene'
      }
    }
    const sdk = await loadLocal()
    signal.throwIfAborted()
    return setup(
      new sdk.Map({
        ...options,
        container: scene,
        style: cityStyle(),
        ...vectorView(window.devicePixelRatio),
        attributionControl: { compact: true },
      }),
      false,
    )
  }
  const map = await create()
  if (signal.aborted) {
    map.remove()
    signal.throwIfAborted()
  }
  const { Marker } = cameraTools(map)
  const pins = points.map((point, index) => {
    const el = document.createElement(index ? 'button' : 'span')
    el.className = 'gate-pin'
    el.dataset.number = index ? String(index) : 'M'
    el.setAttribute('aria-label', index ? tr('Entrée') + ' ' + index : station.name)
    if (index) {
      el.addEventListener(
        'click',
        () => {
          highlight(index - 1)
          select(index - 1)
        },
        { signal },
      )
      el.toggleAttribute('data-current', index === 1)
    } else el.style.setProperty('--pin', '#202739')
    const marker = new Marker({ element: el, anchor: 'bottom' }).setLngLat(point).addTo(map)
    return { el, marker }
  })
  function align() {
    const shifts = pinLayout(
      points.map((p) => map.project(p)),
      0,
      host.clientWidth,
    )
    for (const [i, { dx, dy }] of shifts.entries()) {
      const style = pins[i].el.style
      style.setProperty('--shift', dx + 'px')
      style.setProperty('--lift', dy + 'px')
      style.setProperty('--angle', Math.atan2(dx, 25 - dy) + 'rad')
      style.setProperty('--length', Math.hypot(dx, 25 - dy) + 'px')
    }
  }
  function fit() {
    const bounds = placeBounds(points, host.clientWidth, host.clientHeight)
    if (!bounds || signal.aborted) return
    map.resize()
    const { lon, lat, dx, dy } = bounds
    map.fitBounds([lon - dx / 2, lat - dy / 2, lon + dx / 2, lat + dy / 2], { duration: 0, maxZoom: 18 })
    align()
  }
  const observer = new ResizeObserver(fit)
  observer.observe(host)
  map.on('moveend', align)
  map.on('webglcontextlost', fail)
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect()
      map.off('moveend', align)
      pins.forEach((p) => p.marker.remove())
      map.remove()
    },
    { once: true },
  )
  fit()
  function highlight(i: number) {
    if (signal.aborted || !entries[i]) return
    pins.forEach(({ el }, j) => el.toggleAttribute('data-current', i === j - 1))
    map.easeTo({
      center: entries[i],
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 280,
    })
  }
  return { station, entries, highlight }
}
export type PlansMap = Awaited<ReturnType<typeof openMap>>
