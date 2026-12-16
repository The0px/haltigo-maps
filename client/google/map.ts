import './surface.css'
import type { Map as GlMap } from 'maplibre-gl'
import type { FeatureCollection, LineString } from 'geojson'
import type { Language } from '../../shared/i18n'
import { inBelgium, turnAngle } from '../../shared/geo'
import type { Coord } from '../../shared/types'
import {
  minTransitZoom,
  Extent,
  Ground,
  MercatorPoint,
  fit,
  lens,
  lngLat,
  padOffset,
  target,
  zeroEdges,
  type Edges,
  type Camera,
  type Center,
  type Change,
  type Lens,
} from './camera'
import { Lines } from './routes'
import { linkFrame, type Update } from './channel'

type Custom = {
  id: string
  type: 'custom'
  onAdd: (map: GlMap) => void
  onRemove: () => void
  render: (_gl: unknown, view: ArrayLike<number>) => void
}
type DrawLayer = Parameters<Lines['layers']['set']>[1]
type Listener = (e: unknown) => void
export type Display = { key: string; android: boolean; language: Language }

class Pin {
  private host?: GlMap
  private point: Coord = [0, 0]
  private element: HTMLElement
  private move = () => {
    if (!this.host) return
    const { x, y } = this.host.project(this.point)
    this.element.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-100%)'
  }
  constructor({ element }: { element: HTMLElement }) {
    this.element = element
    Object.assign(element.style, { position: 'absolute', top: '0', left: '0' })
  }
  setLngLat(point: Coord) {
    this.point = point
    this.move()
    return this
  }
  addTo(map: GlMap) {
    this.host = map
    map.getCanvasContainer().append(this.element)
    map.on('move', this.move)
    this.move()
    return this
  }
  remove() {
    this.host?.off('move', this.move)
    this.host = undefined
    this.element.remove()
  }
}
export const cameraTools = { MercatorCoordinate: MercatorPoint, Marker: Pin, LngLatBounds: Extent }

// Keep the existing transport layer contract. The embedded map owns
// gestures. Only camera parameters and intentional taps cross the port.
export class GoogleSurface {
  private readonly events = new Map<string, Set<Listener>>()
  private readonly layers = new Map<string, Custom>()
  private readonly overlay = document.createElement('div')
  private readonly canvas = document.createElement('canvas')
  private readonly frame = document.createElement('iframe')
  private readonly routes = new Lines(this.canvas, () => this.triggerRepaint())
  private readonly link: ReturnType<typeof linkFrame>
  private ground: Ground
  private padding = zeroEdges
  private closing = false
  private started = false
  private loadedOnce = false
  private moving = false
  private zooming = false
  private changedTilt = false
  private raf: number | undefined
  private settle: number | undefined
  private destination?: Camera
  private lastUser = -Infinity
  private sizeChanged = false
  private requestedPitch: number
  constructor(
    private host: HTMLElement,
    display: Display,
    start: Camera,
    title: string,
  ) {
    this.requestedPitch = start.pitch
    this.host.classList.add('google-map')
    this.ground = new Ground(lens(start, host.clientWidth, host.clientHeight))
    this.frame.title = title
    this.frame.className = 'google-base'
    this.canvas.className = 'google-routes'
    this.canvas.setAttribute('aria-hidden', 'true')
    this.overlay.className = 'google-overlay'
    this.overlay.append(this.canvas)
    this.link = linkFrame(
      this.frame,
      display.android,
      { kind: 'map', key: display.key, language: display.language, camera: start },
      (data) => this.receive(data),
    )
    host.append(this.frame, this.overlay)
    document.addEventListener('visibilitychange', this.resume)
  }
  on(event: string, listener: Listener) {
    let list = this.events.get(event)
    if (!list) this.events.set(event, (list = new Set()))
    list.add(listener)
    return this
  }
  off(event: string, listener: Listener) {
    this.events.get(event)?.delete(listener)
    return this
  }
  once(event: string, listener: Listener) {
    const first: Listener = (e) => {
      this.off(event, first)
      listener(e)
    }
    return this.on(event, first)
  }
  private emit(name: string, ev: unknown = {}) {
    for (const fn of [...(this.events.get(name) ?? [])]) fn(ev)
  }
  private finish = () => {
    if (this.closing) return
    window.clearTimeout(this.settle)
    const moved = this.moving,
      zoom = this.zooming,
      pitch = this.changedTilt
    this.moving = this.zooming = this.changedTilt = false
    this.destination = undefined
    if (zoom) this.emit('zoomend')
    if (pitch) this.emit('pitchend')
    if (moved) this.emit('moveend')
    this.triggerRepaint()
    this.emit('idle')
  }
  private scheduleEnd(ms = 125) {
    window.clearTimeout(this.settle)
    this.settle = window.setTimeout(this.finish, ms)
  }
  private update(frame: Lens) {
    if (
      !frame.center.every(Number.isFinite) ||
      ![
        frame.scale,
        frame.focal,
        frame.width,
        frame.height,
        frame.pitch,
        frame.bearing,
        frame.zoom,
      ].every(Number.isFinite) ||
      frame.width <= 0 ||
      frame.height <= 0 ||
      frame.focal <= 0 ||
      frame.scale <= 0
    )
      return
    const prev = this.ground.frame
    const zoom = Math.abs(frame.zoom - prev.zoom) > 0.00001
    const rotated = Math.abs(turnAngle(prev.bearing, frame.bearing)) > 0.001
    const tilt = Math.abs(frame.pitch - prev.pitch) > 0.001
    const changed =
      zoom ||
      rotated ||
      tilt ||
      frame.center[0] !== prev.center[0] ||
      frame.center[1] !== prev.center[1] ||
      frame.width !== prev.width ||
      frame.height !== prev.height ||
      this.sizeChanged
    if (
      !changed &&
      Math.abs(prev.scale - frame.scale) < 0.00001 &&
      Math.abs(prev.focal - frame.focal) < 0.00001
    )
      return
    this.sizeChanged = false
    this.ground = new Ground(frame)
    if (changed) {
      if (!this.moving) {
        this.moving = true
        this.emit('movestart')
      }
      if (zoom && !this.zooming) {
        this.zooming = true
        this.emit('zoomstart', {
          originalEvent: performance.now() - this.lastUser < 220 && !this.destination,
        })
      }
      if (tilt) this.changedTilt = true
      if (rotated) this.emit('rotate')
      this.emit('move')
      this.scheduleEnd()
    }
    this.render()
  }
  private receive(data: Update) {
    if (this.closing) return
    switch (data.type) {
      case 'ready':
        this.started = true
        this.emit('style.load')
        if (this.destination) this.link.send({ type: 'camera', view: this.destination, duration: 0 })
        break
      case 'unavailable':
        this.emit('error', { error: { status: 403 } })
        break
      case 'tiles':
        this.loadedOnce = true
        this.emit('sourcedata', { sourceId: 'google', tile: { state: 'loaded' } })
        this.triggerRepaint()
        this.scheduleEnd()
        break
      case 'touch':
        if (data.gesture === 'drag') this.emit('dragstart')
        this.lastUser = performance.now()
        this.destination = undefined
        break
      case 'tap':
        if (inBelgium(data.point)) this.emit('click', { lngLat: lngLat(data.point) })
        break
      case 'frame':
        this.update(data.frame)
        break
      case 'idle':
        this.scheduleEnd(55)
        break
    }
  }
  getContainer() {
    return this.host
  }
  getCanvasContainer() {
    return this.overlay
  }
  getCanvas() {
    return this.canvas
  }
  getZoom() {
    return this.ground.frame.zoom
  }
  getMaxPitch() {
    return 67.5
  }
  getMaxZoom() {
    return 20.8
  }
  getBearing() {
    const a = this.ground.frame.bearing
    return a > 180 ? a - 360 : a
  }
  getPitch() {
    return this.ground.frame.pitch
  }
  getCenter() {
    const { width, height } = this.ground.frame
    const [dx, dy] = padOffset(this.padding)
    return this.unproject([width / 2 + dx, height / 2 + dy])
  }
  getPadding() {
    return { ...this.padding }
  }
  setPadding(pad: Edges) {
    return this.jumpTo({ padding: pad })
  }
  project(c: Center) {
    return this.ground.project(c)
  }
  unproject(p: Coord) {
    return lngLat(this.ground.unproject(p))
  }
  isMoving() {
    return this.moving
  }
  isZooming() {
    return this.zooming
  }
  isSourceLoaded(id: string) {
    return this.routes.sources.has(id)
  }
  areTilesLoaded() {
    return this.loadedOnce
  }
  loaded() {
    return this.started && this.loadedOnce
  }
  stop() {
    this.destination = undefined
    this.link.send({ type: 'stop' })
    this.scheduleEnd()
    return this
  }
  follow(center: Coord) {
    if (
      this.started &&
      !this.closing &&
      !this.destination &&
      !this.zooming &&
      performance.now() - this.lastUser > 210
    )
      this.link.send({ type: 'follow', center, offset: padOffset(this.padding) })
  }
  setTraffic(active: boolean) {
    if (!this.closing) this.link.send({ type: 'traffic', active })
  }
  setGuidance(active: boolean) {
    this.link.send({ type: 'guidance', active })
  }
  private resume = () => {
    if (!this.closing && !document.hidden) {
      this.resize()
      this.triggerRepaint()
      this.emit('move')
      this.scheduleEnd()
    }
  }
  private position(view: Camera, duration: number, pivot?: Coord) {
    this.requestedPitch = view.pitch
    this.destination = view
    if (this.started) {
      this.link.send({ type: 'camera', view, duration, pivot })
      this.scheduleEnd(duration + 180)
    }
    return this
  }
  easeTo(change: Change) {
    const center = change.center ?? this.getCenter()
    if (change.padding) this.padding = change.padding
    const cam = target(this.ground.frame, { ...change, center }, this.padding)
    const pivot = change.center || change.padding || change.offset ? undefined : padOffset(this.padding)
    return this.position(cam, change.duration ?? 350, pivot)
  }
  jumpTo(change: Change) {
    return this.easeTo({ ...change, duration: 0 })
  }
  fitBounds(bounds: number[] | Extent, options: Change & { maxZoom?: number } = {}) {
    const rectangle = Array.isArray(bounds)
      ? bounds
      : [bounds.west, bounds.south, bounds.east, bounds.north]
    return this.position(
      fit(this.ground.frame, rectangle, options, this.padding),
      options.duration ?? 400,
    )
  }
  private zoomBy(step: number, options: Change) {
    const from = this.destination?.zoom ?? this.getZoom()
    const to = Math.min(this.getMaxZoom(), Math.max(minTransitZoom(this.ground.frame), from + step))
    if (Math.abs(to - from) < 1e-6) return this
    return this.easeTo({ pitch: this.requestedPitch, ...options, zoom: to })
  }
  zoomIn(options: Change = {}) {
    return this.zoomBy(1, options)
  }
  zoomOut(options: Change = {}) {
    return this.zoomBy(-1, options)
  }
  resize() {
    this.sizeChanged = true
    this.link.send({ type: 'resize' })
    this.emit('resize')
    return this
  }
  getSource(id: string) {
    return this.routes.sources.get(id)
  }
  addSource(id: string, source: { data: FeatureCollection<LineString> }) {
    this.routes.add(id, source.data)
    return this
  }
  removeSource(id: string) {
    this.routes.sources.delete(id)
    this.routes.invalidate()
    return this
  }
  getLayer(id: string) {
    return this.layers.get(id) ?? this.routes.layers.get(id)
  }
  addLayer(layer: Custom | DrawLayer) {
    if ('type' in layer && layer.type === 'custom') {
      layer.onAdd(this.asMap())
      this.layers.set(layer.id, layer)
    } else if ('source' in layer) this.routes.layers.set(layer.id, layer)
    this.routes.invalidate()
    return this
  }
  removeLayer(id: string) {
    this.layers.get(id)?.onRemove()
    this.layers.delete(id)
    this.routes.layers.delete(id)
    this.routes.hidden.delete(id)
    this.routes.invalidate()
    return this
  }
  getLayoutProperty(id: string) {
    return this.routes.hidden.has(id) ? 'none' : 'visible'
  }
  setLayoutProperty(id: string, key: string, value: string) {
    if (key === 'visibility') {
      if (value === 'none') this.routes.hidden.add(id)
      else this.routes.hidden.delete(id)
      this.routes.invalidate()
    }
    return this
  }
  private render = () => {
    if (this.raf != null) cancelAnimationFrame(this.raf)
    this.raf = undefined
    if (this.closing || !this.started || document.hidden) return
    this.routes.draw(this.ground)
    for (const layer of this.layers.values()) layer.render(undefined, this.ground.matrix)
    this.emit('render')
  }
  triggerRepaint() {
    if (!this.closing && this.raf == null) this.raf = requestAnimationFrame(this.render)
  }
  remove() {
    if (this.closing) return
    this.closing = true
    document.removeEventListener('visibilitychange', this.resume)
    this.link.close()
    if (this.raf != null) cancelAnimationFrame(this.raf)
    window.clearTimeout(this.settle)
    for (const layer of this.layers.values()) layer.onRemove()
    this.layers.clear()
    this.emit('remove')
    this.events.clear()
    this.overlay.remove()
    this.frame.remove()
  }
  // Restrict the renderer boundary to the surface used by the shared GL
  // layers. Native style functions remain confined to the offline engine.
  asMap() {
    return this as unknown as GlMap
  }
}
