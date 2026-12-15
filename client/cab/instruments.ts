import { tr } from '../../shared/i18n'
import {
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'
import { color } from '../../shared/metro'
import type { Line } from '../../shared/types'
import type { Stock } from '../../shared/fleet'
import { Batch } from '../city/batch'
import { cabLayout, driverDesk } from './interior'
import { passengerCar, saloonSign } from './saloon'

export type Readout = {
  line: Line
  label: string
  station: string
  range: string
  livery?: { backgroundColor: string; color: string }
}

// Draw the reflection once per WebGL context. Only the tint changes in motion.
function reflection(renderer: WebGLRenderer, car: Mesh) {
  const rear = new Scene()
  rear.background = new Color('#bad0d8')
  // Share the carriage geometry without inheriting the driver's position or yaw.
  rear.add(new Mesh(car.geometry, car.material))
  const camera = new PerspectiveCamera(35, 3.3, 0.09, 18)
  camera.position.set(0, 0.27, -0.8)
  camera.lookAt(0, -0.63, 5.7)
  const target = new WebGLRenderTarget(384, 116)
  function redraw() {
    const before = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(target)
      renderer.render(rear, camera)
    } finally {
      renderer.setRenderTarget(before)
    }
  }
  redraw()
  const plane = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: target.texture, fog: false }),
  )
  plane.material.addEventListener('dispose', () => target.dispose())
  return { mirror: plane, redraw }
}
export function tramInterior(renderer: WebGLRenderer, surfaces: MeshBasicMaterial, vehicle?: Stock) {
  const root = new Group()
  const finish = new MeshBasicMaterial({
    map: surfaces.map,
    side: DoubleSide,
    vertexColors: true,
    fog: false,
  })
  const carriage = new Batch()
  passengerCar(carriage, vehicle)
  const saloon = carriage.finish(finish)
  const { mirror, redraw } = reflection(renderer, saloon)
  const canvas = document.createElement('canvas')
  canvas.width = 768
  const dashHeight = 256,
    signHeight = Math.round((canvas.width * saloonSign.h) / saloonSign.w)
  canvas.height = dashHeight + signHeight
  const ctx = canvas.getContext('2d', { alpha: false })!
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  const glowing = new MeshBasicMaterial({ map: texture, fog: false })
  // Separate UVs on one texture keep the driver display and the much wider
  // passenger sign legible without uploading a second texture every second.
  function display(top: number, height: number) {
    const panel = new PlaneGeometry(1, 1)
    const uv = panel.getAttribute('uv')
    for (let i = 0; i < uv.count; i++)
      uv.setY(i, 1 - (top + 1 + (1 - uv.getY(i)) * (height - 2)) / canvas.height)
    return new Mesh(panel, glowing)
  }
  const lcd = display(0, dashHeight)
  const passengerSign = display(dashHeight, signHeight)
  passengerSign.position.set(0, saloonSign.y, saloonSign.distance)
  passengerSign.rotation.y = Math.PI
  passengerSign.scale.set(saloonSign.w, saloonSign.h, 1)
  root.add(saloon, lcd, passengerSign, mirror)
  let desk: Mesh | undefined
  let previous: Readout | undefined
  let aspect = 3
  function resize(w: number, h: number, fov: number) {
    const layout = cabLayout(w, h, fov)
    if (desk) {
      desk.removeFromParent()
      desk.geometry.dispose()
    }
    const front = new Batch()
    driverDesk(front, layout, vehicle)
    desk = front.finish(finish)
    root.add(desk)
    const { screenW, screenH, centerY, distance } = layout
    lcd.scale.set(screenW, screenH, 1)
    lcd.position.set(0, centerY, -distance + 0.035)
    mirror.position.set(0, layout.mirrorY, -distance + 0.003)
    mirror.scale.set(-layout.mirrorW, layout.mirrorH, 1)
    aspect = screenW / screenH
    previous = undefined
  }
  function show(readout: Readout, cover: number) {
    finish.color.setRGB(1 - 0.28 * cover, 1 - 0.28 * cover, 1 - 0.2 * cover)
    mirror.material.color.copy(finish.color)
    const { line, label, station, range } = readout
    if (
      previous &&
      line === previous.line &&
      label === previous.label &&
      station === previous.station &&
      range === previous.range
    )
      return
    previous = readout
    const w = 256 * aspect
    ctx.setTransform(768 / w, 0, 0, 1, 0, 0)
    const backdrop = ctx.createLinearGradient(0, 0, 0, 256)
    backdrop.addColorStop(0, '#1c3558')
    backdrop.addColorStop(1, '#0c182b')
    ctx.fillStyle = backdrop
    ctx.fillRect(0, 0, w, 256)
    ctx.fillStyle = '#729dc5'
    ctx.fillRect(0, 98, w, 2)
    ctx.fillStyle = readout.livery?.backgroundColor ?? color(line)
    ctx.beginPath()
    ctx.roundRect(19, 15, 126, 69, 11)
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.fillStyle = readout.livery?.color ?? (line === 'M3' ? '#161c29' : 'white')
    ctx.font = '800 52px Inter, sans-serif'
    ctx.fillText(line, 82, 69, 109)
    ctx.textAlign = 'left'
    ctx.font = '600 43px Inter, sans-serif'
    ctx.fillStyle = '#d3e6fb'
    ctx.fillText(label, 168, 65, w * 0.46 - 91)
    ctx.textAlign = 'right'
    ctx.font = '700 47px Inter, sans-serif'
    ctx.fillStyle = range === tr('En station') ? '#a1fbd3' : '#e4f6ff'
    ctx.fillText(range, w - 23, 65, w * 0.54 - 118)
    ctx.textAlign = 'left'
    const size = clampSize(w)
    ctx.font = '760 ' + size + 'px Inter, sans-serif'
    ctx.fillStyle = '#ffe49c'
    ctx.fillText(station, 22, 171 + size * 0.38, w - 44)
    ctx.setTransform(1, 0, 0, 1, 0, dashHeight)
    ctx.fillStyle = '#09111b'
    ctx.fillRect(0, 0, canvas.width, signHeight)
    ctx.fillStyle = '#ffbd58'
    ctx.font = '650 54px Inter, sans-serif'
    ctx.fillText(line, 30, 70, 113)
    ctx.font = '550 47px Inter, sans-serif'
    ctx.fillText(range === tr('En station') ? tr('En station') : tr('Prochain arrêt'), 153, 69)
    ctx.fillStyle = '#ffcf7e'
    ctx.font = '700 96px Inter, sans-serif'
    ctx.fillText(station, 27, 178, canvas.width - 54)
    texture.needsUpdate = true
  }
  return {
    root,
    resize,
    show,
    restore() {
      // Render targets lose their pixels even when the canvas size stays the same.
      // The following frame applies tunnel lighting to the result once.
      finish.color.setRGB(1, 1, 1)
      redraw()
    },
  }
}
function clampSize(w: number) {
  return Math.max(70, Math.min(89, w * 0.111))
}
