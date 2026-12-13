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
import { Batch } from '../city/batch'
import { cabLayout, driverDesk, passengerCar } from './interior'

export type Readout = { line: Line; label: string; station: string; range: string }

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
export function tramInterior(renderer: WebGLRenderer, surfaces: MeshBasicMaterial) {
  const root = new Group()
  const finish = new MeshBasicMaterial({
    map: surfaces.map,
    side: DoubleSide,
    vertexColors: true,
    fog: false,
  })
  const carriage = new Batch()
  passengerCar(carriage)
  const saloon = carriage.finish(finish)
  const { mirror, redraw } = reflection(renderer, saloon)
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 256
  const ctx = canvas.getContext('2d', { alpha: false })!
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  const glowing = new MeshBasicMaterial({ map: texture, fog: false })
  const lcd = new Mesh(new PlaneGeometry(1, 1), glowing)
  const passengerSign = new Mesh(lcd.geometry, glowing)
  passengerSign.position.set(0, 0.465, 3.55)
  passengerSign.rotation.y = Math.PI
  passengerSign.scale.set(0.868, 0.261, 1)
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
    driverDesk(front, layout)
    desk = front.finish(finish)
    root.add(desk)
    const { screenW, screenH, centerY, distance } = layout
    lcd.scale.set(screenW, screenH, 1)
    lcd.position.set(0, centerY, -distance + 0.082)
    mirror.position.set(0, layout.mirrorY, -distance + 0.001)
    mirror.scale.set(-layout.mirrorW, layout.mirrorH, 1)
    aspect = screenW / screenH
    previous = undefined
  }
  function show(readout: Readout, cover: number, yaw: number, tilt: number) {
    finish.color.setRGB(1 - 0.48 * cover, 1 - 0.48 * cover, 1 - 0.37 * cover)
    mirror.material.color.copy(finish.color)
    // Keep the carriage, LED sign and the desk in the same scene, but skip
    // them entirely when the driver is looking the other way.
    passengerSign.visible = saloon.visible = Math.abs(yaw) > 0.18 || Math.abs(tilt) > 0.12
    if (desk) desk.visible = Math.abs(yaw) < 2.97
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
    ctx.fillStyle = color(line)
    ctx.beginPath()
    ctx.roundRect(19, 15, 126, 69, 11)
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.fillStyle = line === 'M3' ? '#161c29' : 'white'
    ctx.font = '800 52px Inter, sans-serif'
    ctx.fillText(line, 82, 69, 109)
    ctx.textAlign = 'left'
    ctx.font = '600 43px Inter, sans-serif'
    ctx.fillStyle = '#d3e6fb'
    ctx.fillText(label, 168, 65, w * 0.46 - 91)
    ctx.textAlign = 'right'
    ctx.font = '700 47px Inter, sans-serif'
    ctx.fillStyle = range === 'En station' ? '#a1fbd3' : '#e4f6ff'
    ctx.fillText(range, w - 23, 65, w * 0.54 - 118)
    ctx.textAlign = 'left'
    const size = clampSize(w)
    ctx.font = '760 ' + size + 'px Inter, sans-serif'
    ctx.fillStyle = '#ffe49c'
    ctx.fillText(station, 22, 171 + size * 0.38, w - 44)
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
