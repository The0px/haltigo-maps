import { describe, expect, test } from 'bun:test'
import { PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { orientCamera } from '../client/cab/world'
import { cabLayout, driverDesk, passengerCar } from '../client/cab/interior'
import { altitude, landscape } from '../client/cab/landscape'
import { cabLook, easeGaze, forward, look } from '../client/cab/look'
import { frame } from '../client/cab/path'
import {
  design,
  islandSpacing,
  laneEdge,
  platform,
  platformCenters,
  regularSpacing,
  spacing,
  stationPlans,
  trackGap,
} from '../client/cab/stations'
import { cabRoute, trackLimit } from '../client/cab/alignment'
import { makeSection, sectionLength } from '../client/cab/track'
import { Batch } from '../client/city/batch'
import { coordinates, place } from '../client/city/space'
import { buildRails, railOffset, underground } from '../client/map/railNetwork'
import { tt, ride } from './network'

const tracks = buildRails(tt).tracks
const stops = stationPlans(tracks[ride.run.trip.pattern])
const station = (name: string) => stops.find((stop) => stop.name === name)!

describe('Cabine panoramique', () => {
  test('le miroir et le pupitre encadrent la vue dans les deux orientations du téléphone', () => {
    for (const [w, h, fov] of [
      [320, 640, 78],
      [390, 844, 79],
      [844, 390, 52],
      [1280, 720, 52],
    ]) {
      const size = cabLayout(w, h, fov)
      expect(size.screenW / 2).toBeLessThan(size.w)
      expect(size.centerY - size.screenH / 2).toBeGreaterThan(-size.h)
      expect(size.top).toBeLessThan(-0.2 * size.h)
      expect(size.mirrorY + size.mirrorH / 2).toBeLessThan(size.h)
      const g = new Batch()
      driverDesk(g, size)
      passengerCar(g)
      const { geometry } = g.finish()
      geometry.computeBoundingBox()
      expect(geometry.boundingBox!.min.z).toBeLessThan(-0.5)
      expect(geometry.boundingBox!.max.z).toBeGreaterThan(5)
      expect(geometry.attributes.position.array.every(Number.isFinite)).toBe(true)
      expect(geometry.attributes.position.count).toBeLessThan(32000)
      geometry.dispose()
    }
  })
  test('les vitres sont ouvertes sur les quais et la coque reste fermée quand on tourne la tête', () => {
    for (const [w, h, fov] of [
      [390, 844, 79],
      [844, 390, 52],
    ]) {
      const body = new Batch()
      driverDesk(body, cabLayout(w, h, fov))
      passengerCar(body)
      const mesh = body.finish()
      try {
        const ray = new Raycaster(new Vector3(0, 0, 0), new Vector3(), 0.08, 3.8)
        for (let angle = 1; angle < 360; angle += 11) {
          const yaw = (angle * Math.PI) / 180
          for (const pitch of [-1.04, 1.04]) {
            ray.ray.direction.set(
              Math.sin(yaw) * Math.cos(pitch),
              Math.sin(pitch),
              -Math.cos(yaw) * Math.cos(pitch),
            )
            expect(ray.intersectObject(mesh, false).length).toBeGreaterThan(0)
          }
        }
        for (const x of [-1, 1]) {
          ray.ray.direction.set(x, 0, 0)
          expect(ray.intersectObject(mesh, false).length).toBe(0)
        }
      } finally {
        mesh.geometry.dispose()
      }
    }
  })
  test('l’horizon reste droit des deux côtés même à la sortie d’une rampe', () => {
    const camera = new PerspectiveCamera()
    for (const slope of [-0.15, 0, 0.15])
      for (const direction of [0, 0.9, 1.57, 2.1, 3.14, -1.57]) {
        camera.lookAt(0, slope, -1)
        orientCamera(camera, direction, 0.12)
        const across = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
        expect(across.y).toBeCloseTo(0, 7)
      }
  })
  test('on peut faire le tour sans renverser la vue ni repartir par le côté opposé', () => {
    const spin = look(forward, (400 * Math.PI * 2) / 2.34, 0, 400, 700)
    expect(spin.yaw).toBeCloseTo(0)
    expect(look(spin, 0, 9999, 400, 700).tilt).toBeLessThan(Math.PI / 2)
    expect(look(spin, 0, -9999, 400, 700).tilt).toBeGreaterThan(-Math.PI / 2)
    const mid = easeGaze({ yaw: 3, tilt: 0.4 }, { yaw: -3, tilt: -0.4 }, 0.5)
    expect(Math.abs(mid.yaw)).toBeCloseTo(Math.PI)
    expect(mid.tilt).toBeCloseTo(0)
  })
  test('un seul doigt oriente la vue, la réduction des animations et le démontage sont respectés', () => {
    const turns: boolean[] = []
    let frames = 0
    const canvas = new EventTarget() as HTMLCanvasElement
    Object.assign(canvas, { clientWidth: 320, clientHeight: 640, setPointerCapture: () => {} })
    const send = (type: string, data: object = {}) =>
      canvas.dispatchEvent(Object.assign(new Event(type), data))
    const gaze = cabLook(
      canvas,
      () => frames++,
      (v) => turns.push(v),
      true,
    )
    send('pointerdown', { isPrimary: true, button: 0, pointerId: 1, clientX: 0, clientY: 0 })
    send('pointermove', { pointerId: 2, clientX: 120, clientY: 0 })
    expect(frames).toBe(0)
    send('pointermove', { pointerId: 1, clientX: 110, clientY: 10 })
    expect(gaze.sample(0).yaw).toBeGreaterThan(0)
    send('lostpointercapture', { pointerId: 1 })
    send('pointermove', { pointerId: 1, clientX: 0, clientY: 0 })
    expect(frames).toBe(1)
    send('dblclick')
    expect(gaze.sample(0)).toEqual({ ...forward, returning: false })
    send('keydown', { key: 'End' })
    expect(gaze.sample(0).yaw).toBeCloseTo(Math.PI)
    send('keydown', { key: 'Home' })
    expect(turns).toEqual([true, false, true, false])
    gaze.dispose()
    send('keydown', { key: 'End' })
    send('dblclick')
    expect(frames).toBe(4)
    const smooth = cabLook(
      canvas,
      () => frames++,
      (v) => turns.push(v),
      false,
    )
    smooth.rear()
    expect(smooth.sample(performance.now()).returning).toBe(true)
    expect(smooth.sample(performance.now() + 1000).returning).toBe(false)
    smooth.center()
    expect(smooth.sample(performance.now() + 1000)).toEqual({ ...forward, returning: false })
    smooth.dispose()
  })
  test('le fond suit les hauteurs de la vallée et ne se reconstruit pas à chaque image', () => {
    expect(altitude(-420, 780)).toBeLessThan(altitude(0, 0))
    expect(altitude(0, 0)).toBeLessThan(altitude(-12260, 695))
    const terrain = landscape()
    terrain.move(0, 0)
    const first = terrain.mesh.geometry
    terrain.move(2, 1)
    expect(terrain.mesh.geometry).toBe(first)
    terrain.move(-12260, 695)
    const second = terrain.mesh.geometry
    expect(second).not.toBe(first)
    expect(second.attributes.position.count).toBeLessThan(15000)
    expect(second.attributes.shade.count).toBe(second.attributes.position.count)
    expect(second.attributes.position.array.every(Number.isFinite)).toBe(true)
    second.dispose()
    terrain.mesh.material.dispose()
  })
})

describe('Quais et voies', () => {
  test('le M2 et le M3 passent au-dessus du ring, le M4 sous le pont de Soleilmont', () => {
    const directions = new Set<string>()
    for (const route of tracks) {
      const cab = cabRoute(route),
        under = cab.line === 'M4'
      const crossing = under ? { x: 3715, z: -1937 } : { x: -380, z: -350 }
      const projected = cab.path.project(coordinates(crossing))
      if (projected.distance > 15) continue
      directions.add(cab.line + Math.sign(frame(cab, projected.offset).sin))
      for (let d = -9; d <= 9; d++) {
        const { y } = frame(cab, projected.offset + d)
        if (under) expect(y).toBeLessThan(0.12)
        else expect(y).toBeGreaterThan(12.5)
      }
    }
    expect(directions.size).toBe(6)
  })
  test('le nez de quai, la bande jaune et les pavés n’ont jamais deux surfaces superposées', () => {
    const stop = station('Leernes')
    const section = new Batch()
    platform(section, place(0, 0), place(0, -2), stop, stop.s, false, 1, 1)
    const mesh = section.finish()
    try {
      const ray = new Raycaster(new Vector3(0, 0.68, -0.813), new Vector3(-1, 0, 0), 0, 1.8)
      const edge = ray.intersectObject(mesh, false)
      expect(edge).toHaveLength(1)
      expect(edge[0].distance).toBeCloseTo(1.48)
      ray.ray.direction.set(0, -1, 0)
      for (const x of [-1.54, -1.77, -1.88, -2.14, -4.71, -6.72, -7.03]) {
        ray.ray.origin.set(x, 1.27, -0.813)
        const hits = ray.intersectObject(mesh, false)
        expect(hits).toHaveLength(1)
        expect(hits[0].point.y).toBeCloseTo(0.78, 4)
      }
    } finally {
      mesh.geometry.dispose()
    }
  })
  test('les aiguillages respectent la voie unique et la circulation à gauche sur l’antenne de Gilly', () => {
    for (const route of tracks) {
      const cab = cabRoute(route)
      const stations = stationPlans(cab)
      for (const stop of stations) {
        const gap = trackGap(cab, stations, stop.s)
        if (['Gilly', 'Gazomètre', 'Samaritaine'].includes(stop.name))
          expect(gap).toBeCloseTo(-islandSpacing)
        if (['Piges', 'Leernes'].includes(stop.name)) expect(gap).toBeCloseTo(islandSpacing)
        if (['Coron du Berger', 'Route de Thuin', 'Léopold', 'City Nord'].includes(stop.name))
          expect(gap).toBe(0)
      }
      for (const [a, b] of cab.cab!.single) {
        expect(trackGap(cab, stations, (a + b) / 2)).toBe(0)
        expect(Math.abs(trackGap(cab, stations, a - 0.01))).toBeLessThan(0.001)
        expect(Math.abs(trackGap(cab, stations, b + 0.01))).toBeLessThan(0.001)
      }
    }
  })
  test('les stations du M2 ont leur propre architecture et les quais laissent la voie libre', () => {
    expect(station('Waterloo').hall?.tracks).toBe(2)
    expect(station('Waterloo').island).toBe(true)
    expect(station('Palais').hall?.tracks).toBe(4)
    expect(station('Piges').canopy).toBe('arch')
    expect(station('Leernes').canopy).toBe('truss')
    expect(station('Fontaine').accent).not.toBe(station('Leernes').accent)
    expect(design('Carrosse', 'M3').canopy).toBe('street')
    for (const t of tracks)
      for (const stop of stationPlans(t)) {
        const gap = spacing([stop], stop.s)
        const centers = platformCenters(stop)
        expect(centers.length).toBe(stop.island ? 1 : 2)
        expect(gap).toBeCloseTo(stop.hall?.gap ?? (stop.island ? islandSpacing : regularSpacing))
        for (const x of centers) expect(Math.min(Math.abs(x), Math.abs(x + gap))).toBeGreaterThan(2.5)
      }
  })
  test('la seconde voie et les trottoirs se décalent progressivement de part et d’autre du quai', () => {
    for (const stop of [station('Palais'), station('Tirou')]) {
      const offset = stop.island ? spacing : laneEdge
      const peak = offset([stop], stop.s)
      const base = offset([stop], stop.s + stop.half + 100)
      expect(peak).toBeGreaterThan(base + 2)
      let previous = peak
      for (let d = 0; d <= 100; d++) {
        const right = offset([stop], stop.s + stop.half + d)
        const left = offset([stop], stop.s - stop.half - d)
        expect(right).toBeCloseTo(left, 4)
        expect(previous - right).toBeLessThan(0.18)
        expect(right).toBeLessThanOrEqual(previous)
        previous = right
      }
    }
  })
  test('les deux sens du M2 passent de part et d’autre du vrai quai de Leernes', () => {
    const seen = new Set<number>()
    for (const route of tracks.filter((t) => t.names!.includes('Leernes'))) {
      const cab = cabRoute(route)
      const i = route.names!.indexOf('Leernes')
      const s = railOffset(cab, route.offsets[i])
      const { x, z, sin } = frame(cab, s)
      expect(Math.hypot(x + 6940, z - 1146)).toBeLessThan(8)
      expect(underground(cab, s)).toBe(false)
      expect(sin * (z - 1146)).toBeGreaterThan(1)
      seen.add(Math.sign(sin))
      const p = route.names!.indexOf('Providence')
      const elevated = frame(cab, cab.offsets[p])
      expect(Math.hypot(elevated.x + 2637, elevated.z + 92)).toBeLessThan(11)
      expect(elevated.y).toBeGreaterThan(4)
    }
    expect(seen.size).toBe(2)
  })
  test('chaque fin de parcours cartographiée rejoint ses rails sans prolonger le trajet', () => {
    const ends = new Set<string>()
    for (const t of tracks) {
      const end = t.path.total
      const cab = cabRoute(t)
      expect(cab).not.toBe(t)
      expect(cabRoute(cab)).toBe(cab)
      expect(cabRoute(t)).toBe(cab)
      for (const [i, s] of t.offsets.entries()) {
        expect(railOffset(cab, s)).toBeCloseTo(cab.offsets[i])
        if (i) expect(cab.offsets[i]).toBeGreaterThan(cab.offsets[i - 1])
      }
      ends.add(t.names!.at(-1)!)
      expect(trackLimit(cab)).toBeGreaterThan(cab.offsets.at(-1)! + 30)
      expect(t.path.total).toBe(end)
      const { mesh } = makeSection(cab, Math.ceil(trackLimit(cab) / sectionLength))
      expect(mesh.geometry.attributes.position.count).toBe(0)
      mesh.geometry.dispose()
    }
    expect(ends.size).toBe(7)
    const custom = { ...tracks[0], survey: undefined }
    expect(cabRoute(custom)).toBe(custom)
    const changed = { ...tracks[0], offsets: [0, 28] }
    expect(cabRoute(changed)).toBe(changed)
  })
})
