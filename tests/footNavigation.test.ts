import { describe, expect, test } from 'bun:test'
import { type Mesh, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { bearing, distance, move, track, turnAngle } from '../shared/geo'
import { walkCourse, walkProgress, walkReading } from '../shared/walking'
import type { Coord, Walk } from '../shared/types'
import { footPoint, palaisAccess, stationReference } from '../client/city/access'
import { indexScene, neighborhood } from '../client/cab/scenery'
import { scenery } from './scenery'
import { access } from '../client/routing'
import { coordinates, location } from '../client/city/space'
import {
  nextStep,
  playWalk,
  sampleMotion,
  stopped,
  followFix,
  stableOffset,
  streetCourse,
  streets,
  walkCue,
  walkHeading,
  walkView,
  stepHeading,
} from '../client/walk/course'
import { approachStreets, footClearance, ribbonGeometry } from '../client/walk/geometry'
import { positionWalker } from '../client/walk/world'
import { localWalk } from '../server/foot'
import { morning, station, tt } from './network'

const a: Coord = [4.444609, 50.411324]
const b = move(a, 0, 100),
  c = move(b, 90, 100)
const walk: Walk = {
  path: [a, b, c],
  distance: 200,
  duration: 180,
  steps: [
    { type: 'depart', coord: a, name: 'Rue du Parc', distance: 100 },
    { type: 'turn', modifier: 'right', name: 'Rue des Jardins', coord: b, distance: 100 },
    { type: 'arrive', name: '', coord: c, distance: 0 },
  ],
}
const course = walkCourse(walk)
const fix = (coord: Coord, accuracy = 4) => ({ coord, accuracy, time: morning })

describe('Navigation piétonne à hauteur des yeux', () => {
  test('tourner le téléphone ou incliner la vue ne place jamais la caméra sous la route', () => {
    const view = { ...course, door: undefined }
    const eye = new PerspectiveCamera(88, 390 / 844, 0.28, 400)
    const direction = new Vector3()
    for (const [width, height, fov] of [
      [390, 844, 88],
      [844, 390, 57],
      [320, 568, 84],
    ]) {
      eye.aspect = width / height
      eye.fov = fov
      eye.updateProjectionMatrix()
      for (const offset of [2, 99, 101, 187]) {
        const [x, z] = location(view.path.at(offset))
        for (const heading of [-360, 0, 90, 180, 270, 359, 1082]) {
          for (const tilt of [-0.96, 0, 0.68]) {
            positionWalker(eye, view, offset, 0, tilt, heading)
            expect(eye.position.toArray()).toEqual([x, 1.46, z])
            eye.getWorldDirection(direction)
            const facing = (Math.atan2(direction.x, -direction.z) * 180) / Math.PI
            expect(turnAngle(heading, facing)).toBeCloseTo(0, 5)
            const lowerEdge = new Vector3(0, -1, 0).unproject(eye).sub(eye.position)
            expect(lowerEdge.x * direction.x + lowerEdge.z * direction.z).toBeGreaterThan(0)
          }
        }
      }
    }
  })

  test('la consigne, la voix, les mètres et la caméra utilisent le même virage', () => {
    const reading = walkCue(course, 70, 'Destination')
    expect(reading.spoken).toBe('Dans 30 mètres, Tourne à droite sur Rue des Jardins')
    expect(stepHeading(reading.next)).toBe('right')
    expect(reading.current).toBe('Rue du Parc')
    expect(reading.remaining).toBeCloseTo(130)
    const corner = nextStep(course, 70)
    expect(corner).toBeCloseTo(100)
    expect(walkCue(course, corner - 1, 'Destination').manoeuvre).toBe('Tourne à droite')
    expect(walkCue(course, corner, 'Destination').street).toBe('Destination')
    expect(nextStep(course, corner, true)).toBe(0)
    expect(walkCue(course, course.path.total, 'Destination').done).toBe(true)
    expect(walkReading(course, course.path.total + 1).duration).toBe(0)
  })

  test('un virage est anticipé sans sortir du champ sur un écran vertical', () => {
    expect(walkHeading(course.path, 90)).toBeCloseTo(0)
    expect(walkHeading(course.path, 98)).toBeGreaterThan(30)
    expect(walkHeading(course.path, 100)).toBeGreaterThan(76)
    expect(walkHeading(course.path, 102)).toBeCloseTo(90, 0)
    const s = move(a, 179, 45)
    const south = track([a, s, move(s, -178, 45)])
    expect(Math.abs(walkHeading(south, 43))).toBeGreaterThan(175)
  })

  test('le trajet GPS n’avance jamais au-delà du dernier relevé et se fige en cas de perte', () => {
    const from = stopped(14)
    const live = followFix(from, 18, 500, false)
    expect(sampleMotion(live, 500)).toBe(14)
    expect(sampleMotion(live, 850)).toBeGreaterThan(14)
    expect(sampleMotion(live, 90_000)).toBe(18)
    const pause = followFix(live, undefined, 850, false)
    expect(sampleMotion(pause, 90_000)).toBe(sampleMotion(live, 850))
    expect(followFix(live, 190, 850, false)).toEqual(stopped(190))
    expect(followFix(live, 19, 850, true)).toEqual(stopped(19))
  })

  test('le bruit GPS à un carrefour ne fait pas répéter le virage, un vrai retour reste possible', () => {
    expect(stableOffset(102, 98, 6)).toBe(102)
    expect(stableOffset(102, 102.2, 6)).toBe(102)
    expect(stableOffset(102, 89, 6)).toBe(89)
    expect(stableOffset(102, undefined, 6)).toBeUndefined()
    expect(stableOffset(undefined, 98, 6)).toBe(98)
  })
  test('la vitesse de lecture ne modifie ni les distances ni les horaires', () => {
    const normal = playWalk(course, 0, 1, 123)
    const fast = playWalk(course, 0, 3, 123)
    expect(sampleMotion(normal, 90_123)).toBeCloseTo(100)
    expect(sampleMotion(fast, 30_123)).toBeCloseTo(100)
    const restarted = playWalk(course, course.path.total, 8, 900)
    expect(restarted.from).toBe(0)
    expect(sampleMotion(restarted, 30_000)).toBe(course.path.total)
    expect(walk.duration).toBe(180)
  })

  test('un point à côté de la fin de la rue ne valide pas la destination', () => {
    const beside = move(c, 90, 24)
    expect(walkProgress(walk, morning, fix(beside), c, true).source).toBe('off-route')
    const actual = walkProgress(walk, morning, fix(c), c, true)
    expect(actual.source).toBe('gps')
    expect(actual.message).toContain('destination')
    expect(actual.message).not.toContain('quai')
    expect(walkProgress(walk, morning, fix(c, 120), c, true).source).toBe('poor')
  })

  test('les lacunes du réseau sont signalées sans inventer de liaison ou de nouvelle position', () => {
    const incomplete = { ...walk, startGap: 55, endGap: 58 }
    const start = walkProgress(incomplete, morning, fix(move(a, 180, 55)))
    expect(start.source).toBe('approach')
    expect(start.message).toContain('55 m')
    expect(walkCue(walkCourse(incomplete), course.path.total, 'Adresse').spoken).toContain(
      'Fin du chemin',
    )
  })

  test('les doublons et demi-tours restent finis, sans trou dans les indices du ruban', () => {
    for (const shape of [
      [a, b, c],
      [a, a, b, b, a],
      [a, a],
      [a, move(a, 31, 0.008), b],
    ]) {
      const path = track(shape)
      const geometry = ribbonGeometry(path)
      const vertices = geometry.getAttribute('position'),
        uv = geometry.getAttribute('uv')
      expect(vertices.array.every(Number.isFinite)).toBe(true)
      expect(uv.array.every(Number.isFinite)).toBe(true)
      expect(geometry.index!.array.every((v) => v < vertices.count)).toBe(true)
      expect(vertices.count).toBe(uv.count)
      expect(Number.isFinite(walkHeading(path, path.total))).toBe(true)
      for (let i = 2; i < uv.count; i += 2) expect(uv.getY(i)).toBeGreaterThanOrEqual(uv.getY(i - 2))
      geometry.dispose()
    }
    const blocked = footClearance(course.path)
    expect(blocked(...location(b))).toBe(true)
    expect(blocked(...location(move(b, 270, 5)))).toBe(false)
  })

  test('un recalcul sur une autre entrée de Waterloo valide l’arrivée sans trajet fictif', async () => {
    const stop = station('Waterloo')
    const other = footPoint(stop, move(stop.coord, 0, 300))
    expect(distance(other, footPoint(stop, a))).toBeGreaterThan(35)
    for (const coord of [other, stop.coord]) {
      const place = { name: 'Ma position', coord, source: 'gps' as const, detail: '' }
      const result = await access(tt, place, 'from', 'M2', AbortSignal.abort(), stop.id)
      expect(result).toEqual([{ station: stop, duration: 0, distance: 0 }])
      expect(walkProgress(undefined, morning, fix(coord), stationReference(stop, coord))).toMatchObject({
        source: 'gps',
        atStation: true,
        remaining: 0,
      })
    }
  })

  test('le parvis de Palais et son mobilier laissent le tracé visible en direction de Waterloo', async () => {
    const from = station('Palais'),
      to = station('Waterloo')
    const walk = await localWalk({
      mode: 'route',
      origin: footPoint(from, to.coord),
      points: [footPoint(to, from.coord)],
    })
    if (!walk || Array.isArray(walk)) throw new Error('Chemin local attendu')
    indexScene(scenery)
    const path = track(walk.path)
    const city = neighborhood(footClearance(path))
    const square = city.build(city.key(palaisAccess.x, palaisAccess.z), true)
    const ribbon = ribbonGeometry(path)
    const y = ribbon.getAttribute('position').getY(0)
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 1.46 - y)
    try {
      for (let d = 0; d < 15; d += 0.5) {
        const [x, z] = location(path.at(d))
        ray.ray.origin.set(x, 1.46, z)
        expect(ray.intersectObject(square, false).length).toBe(0)
      }
    } finally {
      square.geometry.dispose()
      ribbon.dispose()
    }
  })

  test('la ligne Palais vers Waterloo suit les trottoirs relevés des deux côtés de la voirie', async () => {
    const from = station('Palais'),
      to = station('Waterloo')
    const walk = await localWalk({
      mode: 'route',
      origin: footPoint(from, to.coord),
      points: [footPoint(to, from.coord)],
    })
    if (!walk || Array.isArray(walk)) throw new Error('Chemin local attendu')
    indexScene(scenery)
    const path = track(walk.path)
    const city = neighborhood(footClearance(path))
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 2.1)
    // At Janson the road lies on the right, at Waterloo on the left.
    for (const [distance, side, asphalt] of [
      [169, 1, -0.235],
      [239, 1, -0.235],
      [470, -1, -0.27],
    ]) {
      const coord = path.at(distance)
      const [x, z] = location(coord)
      const blocks = [...city.nearby(x, z)]
        .filter(([, near]) => near)
        .map(([id]) => city.build(id, true))
      const surface = (dx: number) => {
        const [u, v] = location(move(coord, path.bearingAt(distance, 1) + 90, dx))
        ray.ray.origin.set(u, 1.46, v)
        return ray.intersectObjects<Mesh>(blocks, false)[0]?.point.y
      }
      try {
        for (const dx of [-0.5, 0, 0.5]) expect(surface(dx)).toBeCloseTo(-0.289, 4)
        expect(surface(side * 2)).toBeCloseTo(asphalt, 4)
      } finally {
        for (const mesh of blocks) mesh.geometry.dispose()
      }
    }
  })
  test('les chaussées du boulevard Paul Janson se raccordent sans bandes ni bordure au milieu du carrefour', () => {
    indexScene(scenery)
    const city = neighborhood(() => false)
    const blocks = [-4, 4].map((x) => city.build(city.key(x, -337), true))
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 2.1)
    try {
      // The approaches in two adjacent blocks overlap in the roundabout.
      // A ray should see the same surface whichever triangle wins the depth test.
      const shades = new Set<string>()
      for (const [x, z] of [
        [7, -335.8],
        [5, -336.1],
        [6.9, -330.95],
      ]) {
        ray.ray.origin.set(x, 1.46, z)
        const hits = ray.intersectObjects<Mesh>(blocks, false)
        expect(hits[0].point.y).toBeCloseTo(-0.235, 4)
        const lanes = hits.filter((hit) => Math.abs(hit.point.y - hits[0].point.y) < 0.0001)
        expect(lanes.length).toBeGreaterThan(1)
        for (const { object, face } of lanes) {
          const color = object.geometry.getAttribute('color')
          for (const i of [face!.a, face!.b, face!.c]) {
            shades.add(new Vector3().fromBufferAttribute(color, i).toArray().join(','))
          }
        }
      }
      expect(shades.size).toBe(1)
    } finally {
      for (const block of blocks) block.geometry.dispose()
    }
  })

  test('un long parcours garde les rues aux deux extrémités et en chemin, à budget constant', async () => {
    const origin = station('Fontaine').coord
    const target = footPoint(station('Waterloo'), origin)
    const result = await localWalk({ mode: 'route', origin, points: [target] })
    if (!result || Array.isArray(result)) throw new Error('Chemin local attendu')
    const { roads, paths } = streets(result)
    const segments = [...roads, ...paths].map(([x, z, u, v]) =>
      track([coordinates({ x, z }), coordinates({ x: u, z: v })]),
    )
    expect(segments.length).toBeLessThanOrEqual(1600)
    const line = track(result.path)
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const point = line.at(fraction * line.total)
      expect(segments.some((s) => s.project(point).distance < 0.1)).toBe(true)
    }
  })

  for (const name of ['Waterloo', 'Palais'])
    test(name + ' · chemin vers l’entrée, regard et plan local', async () => {
      const stop = station(name),
        target = footPoint(stop, a)
      expect(distance(target, stop.coord)).toBeGreaterThan(16)
      const result = await localWalk({ mode: 'route', origin: a, points: [target] })
      if (!result || Array.isArray(result)) throw new Error('Chemin local attendu')
      expect(result.endGap).toBeLessThan(8)
      const view = streetCourse(result, {
        leg: 'toStation',
        live: false,
        walk: result,
        target,
        stationId: stop.id,
        start: morning,
        to: name,
      })
      const end = walkView(view, view.path.total)
      expect(view.door).toBeDefined()
      expect(Math.abs(turnAngle(end.angle, bearing(end.point, view.door!)))).toBeLessThan(0.1)
      for (const s of view.offsets.slice(0, -1)) {
        if (s + 5 > view.path.total) continue
        const { point, angle } = walkView(view, s)
        expect(Math.abs(turnAngle(angle, bearing(point, view.path.at(s + 4))))).toBeLessThan(18)
      }
      const context = streets(result)
      expect(context.roads.length).toBeGreaterThan(0)
      expect(context.paths.length).toBeGreaterThan(0)
      expect(context.paths.length + context.roads.length).toBeLessThanOrEqual(1600)
      const mesh = approachStreets(result)
      expect(mesh.geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true)
      mesh.geometry.dispose()
      const table = await localWalk({ mode: 'from', origin: a, points: [target] })
      if (!Array.isArray(table)) throw new Error('Durées attendues')
      expect(table[0]?.duration).toBe(result.duration)
      expect(table[0]).not.toHaveProperty('streets')
      const returnPath = await localWalk({ mode: 'route', origin: target, points: [a] })
      if (!returnPath || Array.isArray(returnPath)) throw new Error('Chemin retour attendu')
      expect(returnPath.startGap).toBeLessThan(8)
    })
})
