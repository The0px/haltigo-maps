import { describe, expect, test } from 'bun:test'
import { Matrix4, Vector3 } from 'three'
import { distance, move, turnAngle } from '../shared/geo'
import { settleFocus } from '../client/map/followVehicle'
import {
  interpolateView,
  fit,
  Ground,
  lens,
  MercatorPoint,
  minTransitZoom,
  target,
  zeroEdges,
  type Camera,
  type Lens,
} from '../client/google/camera'
import type { Coord } from '../shared/types'
import { clipCamera, fitDepth } from '../client/map/surface'
import { safeArea } from '../client/map/viewport'

const central: Coord = [4.438, 50.404]
const city: Camera = { center: central, pitch: 51, bearing: -18, zoom: 16.55 }
const panel = safeArea({ clientWidth: 1465, clientHeight: 816 }, { screen: 'desktop', onboard: false })
function measure(rendered: Lens, reported: Camera = city) {
  const scene = new Ground(rendered)
  return lens(reported, rendered.width, rendered.height, (x, y) => scene.unproject([x, y]))
}

describe('Alignement de la carte, des lignes et de la flotte', () => {
  test('un dézoom de Charleroi au pays garde les arrêts au sol, même si la caméra annoncée a une image de retard', () => {
    for (const [w, h] of [
      [1465, 816],
      [390, 714],
      [800, 342],
    ]) {
      for (const pitch of [0, 30, 51, 67.5]) {
        for (const zoom of [9, 11.67, 14.4, 16.9, 19.5]) {
          const frame = {
            ...lens({ ...city, bearing: zoom * 16 - 161, pitch, zoom, center: [4.45, 50.41] }, w, h),
            focal: h * 1.76,
          }
          const actual = measure(frame)
          expect(actual.zoom).toBeCloseTo(zoom, 5)
          expect(actual.pitch).toBeCloseTo(pitch, 3)
          expect(turnAngle(actual.bearing, frame.bearing)).toBeCloseTo(0, 5)
          const draw = new Ground(actual)
          for (const [x, y] of [
            [w / 2, h / 2],
            [w * 0.84, h * 0.26],
            [w * 0.1, h * 0.87],
          ]) {
            const coord = new Ground(frame).unproject([x, y])
            const pixel = draw.project(coord)
            expect(Math.hypot(pixel.x - x, pixel.y - y)).toBeLessThan(0.02)
            expect(distance(draw.unproject([x, y]), coord)).toBeLessThan(0.2)
          }
        }
      }
    }
  })
  test('les deux extrémités du train S61 restent sur le même tracé avec rognage, rotation et inclinaison', () => {
    const width = 1465,
      height = 816
    const crop = { x: 550, y: 250, width: 365, height: 314 }
    for (const bearing of [-160, -18, 0, 45, 95, 170]) {
      for (const pitch of [0, 50, 67.5]) {
        const ground = new Ground(measure(lens({ ...city, pitch, bearing }, width, height)))
        const full = new Matrix4().fromArray(ground.matrix)
        const projection = clipCamera(new Matrix4(), full, width, height, crop)
        fitDepth(projection, { left: 0, right: 0, top: 0, bottom: 0, near: -0.2, far: 0.4 })
        for (const point of [move(central, 53, -35), central, move(central, 53, 35)]) {
          const c = MercatorPoint.fromLngLat(point)
          const v = new Vector3(c.x, c.y, 0).applyMatrix4(projection)
          const p = ground.project(point)
          expect(((v.x + 1) * crop.width) / 2 + crop.x).toBeCloseTo(p.x, 4)
          expect(((1 - v.y) * crop.height) / 2 + crop.y).toBeCloseTo(p.y, 4)
        }
      }
    }
  })
  test('le dézoom maximum ne fait pas glisser le point sous le volet latéral', () => {
    let frame = lens(city, 1465, 816)
    expect(minTransitZoom(frame)).toBe(9)
    const anchor: [number, number] = [frame.width / 2 + (panel.left - panel.right) / 2, frame.height / 2]
    const before = new Ground(frame).unproject(anchor)
    for (let i = 0; i < 30; i++) {
      const next = target(
        frame,
        { center: new Ground(frame).unproject(anchor), zoom: frame.zoom - 1 },
        panel,
      )
      frame = lens(next, frame.width, frame.height)
      expect(distance(new Ground(frame).unproject(anchor), before)).toBeLessThan(0.01)
    }
    expect(frame.zoom).toBe(9)
    expect(minTransitZoom({ width: 390, height: 720 })).toBe(8)
  })
  test('aucun détour même pendant les images intermédiaires d’un zoom rapide', () => {
    for (const [w, h, dx, dy] of [
      [1465, 816, 194, 0],
      [390, 715, 0, -18],
    ]) {
      const current = lens(city, w, h)
      const focus = new Ground(current).unproject([w / 2 + dx, h / 2 + dy])
      const end = target(current, { center: focus, offset: [dx, dy], zoom: 13 }, zeroEdges)
      for (let i = 0; i <= 24; i++) {
        const step = interpolateView(current, end, i / 24, [dx, dy])
        const p = new Ground(lens(step, w, h)).project(focus)
        expect(p.x).toBeCloseTo(w / 2 + dx, 4)
        expect(p.y).toBeCloseTo(h / 2 + dy, 4)
      }
    }
    const next = move(central, 90, 120)
    expect(settleFocus(central, next, -1)).toEqual(central)
    expect(distance(central, settleFocus(central, next, 16))).toBeLessThan(1)
    expect(distance(central, settleFocus(central, next, 210))).toBeCloseTo(60)
    expect(distance(next, settleFocus(central, next, 420))).toBeLessThan(0.001)
  })
  test('le suivi garde le centre du véhicule dans la partie visible de la carte', () => {
    for (const pitch of [0, 51, 67]) {
      const frame = lens({ ...city, pitch }, 1465, 816)
      const center = move(central, 110, 220)
      const view = target(frame, { center }, panel)
      const p = new Ground({ ...frame, ...view }).project(center)
      expect(p.x).toBeCloseTo(frame.width / 2 + (panel.left - panel.right) / 2, 4)
      expect(p.y).toBeCloseTo(frame.height / 2, 4)
    }
  })
  test('le cadrage montre les extrémités d’un trajet, même après rotation et recul', () => {
    const f = lens(city, 1465, 816)
    const ends: Coord[] = [
      [4.435, 50.404],
      [4.46, 50.42],
    ]
    const options = { bearing: 0, padding: { left: 21, top: 30, bottom: 10, right: 10 } }
    const view = fit(f, [...ends[0], ...ends[1]], options, panel)
    const scene = new Ground(lens(view, f.width, f.height))
    for (const c of ends) {
      const p = scene.project(c)
      expect(p.x).toBeGreaterThan(panel.left)
      expect(p.y).toBeGreaterThan(panel.top)
      expect(p.x).toBeLessThan(f.width - panel.right)
      expect(p.y).toBeLessThan(f.height - panel.bottom)
    }
    expect(target(f, { zoom: 34 }, zeroEdges).zoom).toBe(20.8)
  })
  test('un capteur de projection incomplet conserve une projection finie', () => {
    const fallback = lens(city, 400, 480)
    for (const ray of [() => undefined, () => central, () => [Infinity, NaN] as Coord]) {
      expect(lens(city, 400, 480, ray)).toEqual(fallback)
    }
  })
})
