import { AmbientLight, Camera, DirectionalLight, Matrix4, Scene, Vector3, WebGLRenderer } from 'three'
import type {
  MercatorCoordinate,
  Map as GlMap,
  CustomLayerInterface,
  CustomRenderMethodInput,
} from 'maplibre-gl'
import { renderLoop, renderScale, watchContext } from '../render'
import { canFrame } from './viewport'
import { clipCamera, fitDepth, tramRegion, type Region, type Bounds } from './surface'

// A transparent, cropped overlay shares the map camera. The map can stay
// idle while a vehicle moves. One WebGL context serves all visible fleets.
export abstract class VehicleCanvas implements CustomLayerInterface {
  abstract readonly id: string
  protected abstract paint(time: number, quality: number): boolean | void
  protected abstract disposeAssets(): void
  protected resetTime() {}
  readonly type = 'custom'
  readonly renderingMode = '3d'
  protected scene = new Scene()
  protected camera = new Camera()
  protected projection = new Matrix4()
  protected map!: GlMap
  protected renderer!: WebGLRenderer
  protected center: MercatorCoordinate
  protected unit: number
  protected readonly transform = new Matrix4()
  constructor(
    protected readonly coordinate: typeof MercatorCoordinate,
    private readonly floating = false,
  ) {
    this.center = coordinate.fromLngLat([4.445, 50.412])
    this.unit = this.center.meterInMercatorCoordinateUnits()
    this.align()
  }
  private align() {
    this.transform
      .makeTranslation(this.center.x, this.center.y, 0)
      .scale(new Vector3(this.unit, -this.unit, this.unit))
  }
  protected ready = false
  protected suspended = false
  protected lost = false
  protected stopWatching?: () => void
  protected dirty = false
  protected cameraMatrix = new Matrix4()
  protected region?: Region
  protected width = 0
  protected height = 0
  protected density = 0
  protected ratio = 0
  protected loop = renderLoop((time, quality) => this.paint(time, quality))

  protected get paused() {
    return this.suspended || this.lost
  }

  protected refresh = () => {
    if (this.paused || document.hidden) this.loop.cancel()
    else {
      this.dirty = true
      this.resetTime()
      this.loop.request()
    }
  }

  onAdd(map: GlMap) {
    this.map = map
    const light = new DirectionalLight('#fff8e9', 2.45)
    light.position.set(-30, -45, 60)
    this.scene.add(new AmbientLight('#f0f7ff', 1.96), light)
    const canvas = document.createElement('canvas')
    canvas.className = 'tram-canvas'
    canvas.hidden = true
    canvas.setAttribute('aria-hidden', 'true')
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
    map.getCanvas().after(canvas)
    this.stopWatching = watchContext(canvas, (lost) => {
      this.lost = lost
      if (lost) canvas.hidden = true
      this.region = undefined
      this.refresh()
    })
    document.addEventListener('visibilitychange', this.refresh)
  }

  setSuspended(value: boolean) {
    if (this.suspended === value) return
    this.suspended = value
    if (value && this.renderer) this.renderer.domElement.hidden = true
    this.refresh()
  }

  render(_gl: WebGL2RenderingContext, input: CustomRenderMethodInput | ArrayLike<number>) {
    const matrix = 'defaultProjectionData' in input ? input.defaultProjectionData.mainMatrix : input
    const container = this.map.getContainer()
    if (!canFrame(container)) return
    const { clientWidth: width, clientHeight: height } = container
    const density = window.devicePixelRatio
    if (this.width !== width || this.height !== height || this.density !== density) {
      this.width = width
      this.height = height
      this.density = density
      this.region = undefined
      this.dirty = true
    }
    if (this.ready && !this.dirty && this.projection.elements.every((n, i) => n === matrix[i])) return
    if (this.floating) {
      // Keep sub-centimetre model features near the origin of the GPU's
      // float32 matrices even in Oostende or Liège, far from Charleroi.
      const here = this.coordinate.fromLngLat(this.map.getCenter())
      if (
        Math.max(Math.abs(here.x - this.center.x), Math.abs(here.y - this.center.y)) >
        1200 * this.unit
      ) {
        this.center = here
        this.unit = here.meterInMercatorCoordinateUnits()
        this.align()
      }
    }
    this.ready = true
    this.projection.fromArray(matrix)
    this.cameraMatrix.copy(this.projection).multiply(this.transform)
    this.dirty = true
    if (!this.paused) this.loop.flush()
  }

  protected drawRegion(area: Bounds, quality: number) {
    const { width, height, cameraMatrix, renderer } = this
    const canvas = renderer.domElement
    const previous = this.region
    const moving = this.map.isMoving()
    const rect =
      moving && this.map.isZooming() && area.left < area.right
        ? { x: 0, y: 0, width, height }
        : tramRegion(width, height, area, previous)
    if (!rect.width || !rect.height) {
      canvas.hidden = true
      return
    }
    if (canvas.hidden) canvas.hidden = false
    const ratio = renderScale(
      width,
      height,
      this.density,
      quality,
      moving
        ? {
            pixels: 1500000,
            maxRatio: 1.35,
            minRatio: 0.9,
          }
        : undefined,
    )
    if (rect.width !== previous?.width || rect.height !== previous.height || ratio !== this.ratio) {
      this.ratio = ratio
      renderer.setDrawingBufferSize(rect.width, rect.height, ratio)
      canvas.style.width = rect.width + 'px'
      canvas.style.height = rect.height + 'px'
    }
    if (previous?.x !== rect.x || previous.y !== rect.y)
      canvas.style.transform = `translate3d(${rect.x}px,${rect.y}px,0)`
    this.region = rect
    clipCamera(this.camera.projectionMatrix, cameraMatrix, width, height, rect)
    fitDepth(this.camera.projectionMatrix, area)
    renderer.render(this.scene, this.camera)
  }

  onRemove() {
    this.loop.cancel()
    document.removeEventListener('visibilitychange', this.refresh)
    this.disposeAssets()
    if (this.renderer) {
      this.stopWatching?.()
      this.renderer.domElement.remove()
      this.renderer.dispose()
      this.renderer.forceContextLoss()
    }
  }
}
