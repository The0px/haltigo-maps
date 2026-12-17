import { describe, expect, test } from 'bun:test'
import { InstancedMesh, Matrix4, Texture } from 'three'
import { bearing, distance, mix, move, projectVehicle, track, turnAngle } from '../shared/geo'
import { linePath } from '../shared/journey'
import { Timetable, type Train } from '../shared/metro'
import type { Coord } from '../shared/types'
import {
  articulation,
  bogieArm,
  maxBend,
  livePose,
  poseAt,
  previewCurves,
  sample,
  sampleAt,
  sampleMotion,
  targetPose,
  type Pose,
} from '../client/map/motion'
import { buildRails, railOffset, type Rail } from '../client/map/railNetwork'
import { bellows, jointGeometry, setBend, TramModels } from '../client/map/tramModel'
import { tt, ride, station, network, morning, vehicle } from './network'

test('deux voies proches sont départagées par le quai confirmé, sans forcer une rame éloignée', () => {
  const a: Coord = [4.44, 50.41],
    b = move(a, 90, 400)
  const point = move(a, 90, 200)
  for (const gap of [6, 40]) {
    const path = track([a, b, move(b, 0, gap), move(a, 0, gap)])
    const raw = path.project(point)
    expect(projectVehicle(path, path.lengths, point)).toEqual(raw)
    expect(projectVehicle(path, path.lengths, point, 40)).toEqual(raw)
    const selected = projectVehicle(path, path.lengths, point, 3)
    expect(selected.offset).toBeCloseTo(gap === 6 ? 600 + gap : 200, 1)
    expect(selected.distance).toBeCloseTo(gap === 6 ? gap : 0, 1)
  }
})

const rails = buildRails(tt)
const route = rails.tracks[ride.run.trip.pattern]
function atOffset(rail: Rail, offset: number): Pose {
  return { rail, offset, coord: rail.path.at(offset), bearing: rail.path.bearingAt(offset) }
}
function testRail(points: Coord[]): Rail {
  const path = track(points)
  return { path, line: 'M2', offsets: [0, path.total], schedule: [0, path.total], lanes: [0] }
}
function tram(seconds: number): Train {
  return {
    ...tt.estimate(ride.run, ride.from.departure + seconds),
    run: ride.run,
    key: ride.run.key,
    line: ride.run.line,
  }
}

describe('Voie commune à la carte, à l’itinéraire et à la rame', () => {
  test('les voies locales couvrent les 12 parcours publiés dans les deux sens', () => {
    expect(rails.sections.every((s) => s.surveyed)).toBe(true)
    expect(rails.tracks).toHaveLength(network.patterns.length)
    for (const [index, rail] of rails.tracks.entries()) {
      const stops = network.patterns[index].stops
      expect(rail.offsets.every((o, i) => !i || o > rail.offsets[i - 1])).toBe(true)
      expect(
        rail.schedule.every((s, i) => {
          const stop = network.stations[network.platforms[stops[i]].station]
          const position = rail.path.at(railOffset(rail, s))
          return distance(position, rails.station(stop)) < 0.001 && distance(position, stop.coord) < 115
        }),
      ).toBe(true)
      // No jump or 180° flip at a branch or when an opposing track is reversed.
      const { coords } = rail.path
      const angles = coords
        .slice(1, -1)
        .map((b, i) => Math.abs(turnAngle(bearing(coords[i], b), bearing(b, coords[i + 2]))))
      expect(Math.max(...angles)).toBeLessThan(9)
    }
  })
  test('la géométrie GTFS reste disponible pour un service qui change de parcours', () => {
    const data = { ...network, patterns: [{ ...ride.run.pattern, line: 'X' }] }
    const other = buildRails(new Timetable(data, undefined, morning))
    expect(other.sections.every((s) => !s.surveyed)).toBe(true)
    expect(other.tracks[0].path.total).toBeGreaterThan(15000)
  })
  test('sur Waterloo–Fontaine le pivot et le tracé sélectionné coïncident à chaque relevé', () => {
    const line = track(linePath(rails, ride).coords)
    let worst = 0
    for (let s = 0; s < ride.to.arrival - ride.from.departure; s += 7) {
      const fix = targetPose(tram(s), rails)
      worst = Math.max(worst, line.project(fix.coord).distance)
    }
    expect(worst).toBeLessThan(0.01)
    expect(distance(line.at(0), rails.station(station('Waterloo')))).toBeLessThan(0.01)
    expect(distance(line.at(line.total), rails.station(station('Fontaine')))).toBeLessThan(0.01)
  })
  test('le point intermédiaire suit la courbe au lieu de couper entre deux relevés', () => {
    const from = targetPose(tram(0), rails),
      to = targetPose(tram(23), rails)
    const motion = { from, to, time: 1000, duration: 1900 }
    const halfway = poseAt(motion, 1950)
    const middle = route.path.at((from.offset + to.offset) / 2)
    expect(distance(halfway.coord, middle)).toBeLessThan(0.01)
    expect(distance(halfway.coord, mix(from.coord, to.coord, 0.5))).toBeGreaterThan(8)
    expect(poseAt({ ...motion, duration: 0 }, 1200)).toEqual(to)
    expect(poseAt({ ...motion, from: atOffset(rails.tracks[0], 90) }, 1200)).toBe(to)
  })
  test('à 60 images par seconde, les poses interpolées restent sur le M2 dans les virages de Waterloo', () => {
    let drift = 0,
      rotation = 0,
      solutions = 0
    const points = Array.from({ length: 61 }, (_, s) => targetPose(tram(s), rails))
    for (const [scale, lane] of [
      [1, 0],
      [2.4, 0.6],
      [4.1, 1.025],
      [10, 2.5],
      [26, 6.5],
    ]) {
      for (let second = 1; second < points.length; second++) {
        const motion = { from: points[second - 1], to: points[second], time: 1000, duration: 1000 }
        const cache = sampleMotion(motion, scale, lane)
        solutions += cache.frames.length
        for (let i = 0; i < 60; i++) {
          const time = motion.time + (i * 1000) / 60
          const exact = articulation(poseAt(motion, time), scale, lane)
          const rendered = sampleAt(cache, time)
          drift = Math.max(drift, distance(exact.coord, rendered.coord))
          rotation = Math.max(
            rotation,
            Math.abs(turnAngle(exact.front, rendered.front)),
            Math.abs(turnAngle(exact.rear, rendered.rear)),
          )
        }
      }
    }
    expect(drift).toBeLessThan(0.06)
    expect(rotation).toBeLessThan(0.15)
    expect(solutions).toBeLessThan(60 * 5 * 10)
  })
  test('les poses en cache passent par le plus petit angle et se figent exactement au quai', () => {
    const from = targetPose(tram(10), rails),
      to = targetPose(tram(12), rails)
    const motion = { from, to, time: 300, duration: 1000 }
    const cache = sampleMotion(motion, 1, 0)
    expect(sampleAt(cache, 299)).toBe(cache.frames[0])
    expect(sampleAt(cache, 1300)).toEqual(articulation(to, 1))
    expect(sampleAt(cache, 1400)).toBe(sampleAt(cache, 1300))
    const reverse = sampleMotion({ ...motion, from: to, to: from }, 1, 0)
    expect(reverse.frames.length).toBeGreaterThan(1)
    expect(sampleAt(reverse, 300)).toEqual(articulation(to, 1))
    expect(sampleAt(reverse, 1300)).toEqual(articulation(from, 1))
    const stopped = sampleMotion({ ...motion, duration: 0 }, 1, 0)
    expect(stopped.frames).toHaveLength(1)
    expect(sampleAt(stopped, 300)).toEqual(articulation(to, 1))
    const frames = [179, -179].map((heading) => ({
      ...cache.frames[0],
      heading,
      bend: 0,
      frontAxle: heading,
    }))
    const halfway = sampleAt({ ...cache, frames }, 800)
    expect(halfway.front).toBeCloseTo(180, 5)
    expect(halfway.frontAxle).toBeCloseTo(180, 5)
  })
  test('une rame en mouvement progresse sur la courbe entre deux relevés, sans déplacer la mesure', () => {
    const train = tram(18)
    const base = targetPose(train, rails)
    const { coord } = base
    const fix = { ...vehicle(ride.from), coord, status: 0, speed: 9, bearing: base.bearing }
    const observed = { ...train, observation: fix }
    const frame = (seconds: number) => livePose(observed, base, fix.time + seconds)
    expect(frame(5).offset - base.offset).toBeCloseTo(45, 2)
    expect(frame(12).offset).toBeGreaterThan(frame(5).offset)
    expect(route.path.project(frame(12).coord).distance).toBeLessThan(0.01)
    expect(frame(46)).toEqual(frame(95))
    expect(observed.observation.coord).toEqual(coord)
    expect(frame(36).offset - base.offset).toBeLessThanOrEqual(300)
    const next = route.offsets[train.next!.index]
    const near = atOffset(route, next - 30)
    expect(
      livePose({ ...observed, observation: { ...fix, bearing: near.bearing } }, near, fix.time + 60)
        .offset,
    ).toBeLessThanOrEqual(next)
  })
  test('immobile, à quai, hors de la voie ou de sens incertain, le tram reste sur la mesure', () => {
    const train = tram(19)
    const base = targetPose(train, rails)
    const fix = { ...vehicle(ride.from), coord: base.coord, status: 0, speed: 10 }
    const observed = { ...train, observation: fix }
    for (const t of [
      train,
      { ...observed, inconsistent: true },
      { ...observed, next: undefined },
      ...[{ speed: 0 }, { speed: undefined }, { status: 1 }, { bearing: base.bearing + 180 }].map(
        (patch) => ({ ...observed, observation: { ...fix, ...patch } }),
      ),
    ])
      expect(livePose(t, base, fix.time + 20)).toBe(base)
    expect(livePose(observed, base, fix.time - 1)).toBe(base)
  })
  test('les relevés proches suivent la voie sans déplacer le GPS original ni forcer les écarts', () => {
    const real = targetPose(tram(16), rails)
    const position = move(real.coord, real.bearing + 90, 6)
    const observed = { ...tram(16), position, observation: { ...vehicle(ride.from), coord: position } }
    const fixed = targetPose(observed, rails)
    expect(distance(fixed.coord, real.coord)).toBeLessThan(2)
    expect(distance(observed.position, real.coord)).toBeCloseTo(6, 2)
    expect(targetPose({ ...observed, inconsistent: true }, rails).rail).toBeUndefined()
    const far: Coord = [4.465, 50.46]
    expect(targetPose({ ...observed, position: far }, rails).coord).toEqual(far)
    expect(targetPose({ ...observed, run: undefined }, rails).rail?.line).toBe('M2')
  })
})

describe('Articulation des rames', () => {
  test('le raccourci de l’aperçu s’arrête au sommet des virages du trajet', () => {
    const times = previewCurves(tt, ride, route)
    // The first bend is reached after the dwell at Waterloo and acceleration.
    expect(times[0] - ride.from.departure).toBe(16)
    expect(times.length).toBeGreaterThan(3)
    expect(
      times.every(
        (t, i) =>
          t < ride.to.arrival &&
          (!i || t - times[i - 1] >= 22) &&
          Math.abs(articulation(targetPose(tram(t - ride.from.departure), rails), 4).bend) >= 16,
      ),
    ).toBe(true)
  })
  test('les trois bogies du M2 reposent sur la voie à plusieurs échelles dans le virage de Waterloo', () => {
    const here = targetPose(tram(16), rails)
    for (const scale of [1, 2.4, 4.1, 7]) {
      const car = articulation(here, scale)
      expect(car.bend).toBeLessThan(-10)
      expect(distance(car.coord, here.coord)).toBeLessThan(0.001)
      for (const angle of [car.front, car.rear + 180]) {
        const pivot = move(car.coord, angle, bogieArm * scale)
        expect(route.path.project(pivot).distance).toBeLessThan(0.05)
      }
    }
  })
  test('l’avant entre en courbe, puis l’arrière et la rame se redresse', () => {
    const p: Coord = [4.4, 50.4]
    const path = testRail([move(p, 180, 90), p, move(p, 40, 90)])
    const before = articulation(atOffset(path, 80), 3)
    const after = articulation(atOffset(path, 100), 3)
    expect(before.rear).toBeCloseTo(0, 3)
    expect(before.front).toBeGreaterThan(20)
    expect(after.rear).toBeGreaterThan(5)
    expect(after.front).toBeCloseTo(40, 2)
    expect(articulation(atOffset(path, 130), 3).bend).toBeCloseTo(0, 2)
    const reverse = testRail([...path.path.coords].reverse())
    expect(articulation(atOffset(reverse, 90), 3).bend).toBeCloseTo(-40, 2)
  })
  test('le décalage graphique de plusieurs lignes ne plie pas la rame à quai', () => {
    const a: Coord = [4.44, 50.41]
    const rail = testRail([a, move(a, 90, 600)])
    rail.offsets = [0, 300, rail.path.total]
    rail.names = ['A', 'B', 'C']
    rail.lanes = [-5.8, 5.8]
    for (const scale of [1, 2.4, 6]) {
      for (const delta of [-25, -4, 0, 9, 38]) {
        const pose = atOffset(rail, 300 + delta)
        const model = articulation(pose, scale, scale * 0.52)
        expect(Math.abs(model.bend)).toBeLessThan(0.01)
        expect(Math.abs(turnAngle(model.heading, 90))).toBeLessThan(0.01)
        if (!delta) expect(model.coord).toEqual(pose.coord)
      }
    }
  })
  test('les terminus, angles de ±180° et voies parallèles gardent leur orientation', () => {
    const a: Coord = [4.43, 50.41]
    const path = testRail([a, move(a, 180, 250)])
    path.lanes = [3.5]
    expect(turnAngle(178, -179)).toBe(3)
    for (const s of [0, path.path.total]) {
      const angle = articulation(atOffset(path, s), 5, 1.5)
      expect(Math.abs(angle.bend)).toBeLessThan(0.01)
      expect(Math.abs(turnAngle(angle.front, 180))).toBeLessThan(0.01)
      expect(distance(angle.coord, path.path.at(s))).toBeCloseTo(5.25, 2)
      expect(sample(path, s, 1.5)[0]).toBeLessThan(a[0])
    }
  })
  test('cinq lots suffisent pour toute la flotte, même en changeant d’échelle ou de capacité', () => {
    const fleet = new TramModels(new Texture())
    const p = articulation(targetPose(tram(16), rails), 2)
    function render(count: number, overview = false) {
      fleet.begin(count, overview)
      for (let i = 0; i < count; i++) fleet.add(5 * i, -4 * i, 2, p)
      fleet.finish()
      const batches: InstancedMesh[] = []
      fleet.group.traverse((m) => {
        if (m instanceof InstancedMesh && m.visible) batches.push(m)
      })
      expect(batches).toHaveLength(5)
      expect(batches.map((m) => m.count).sort((a, b) => a - b)).toEqual([
        count,
        count,
        count,
        2 * count,
        3 * count,
      ])
      for (const m of batches) {
        expect(m.geometry.attributes.position.array.every(Number.isFinite)).toBe(true)
        if (m.geometry.attributes.normal)
          expect(m.geometry.attributes.normal.array.every(Number.isFinite)).toBe(true)
      }
      const joint = batches.find((m) => m.morphTexture)!
      const matrix = new Matrix4()
      joint.getMatrixAt(count - 1, matrix)
      expect(matrix.elements.slice(12, 15)).toEqual([(count - 1) * 5, -4 * (count - 1), 0])
      return {
        version: joint.morphTexture!.version,
        triangles: batches.reduce((n, m) => n + (m.geometry.index!.count * m.count) / 3, 0),
      }
    }
    const detailed = render(5)
    expect(render(5)).toEqual(detailed)
    const overview = render(5, true)
    expect(overview.triangles).toBeLessThan(detailed.triangles / 2)
    expect(detailed.triangles / 5).toBeLessThan(3000)
    expect(overview.triangles / 5).toBeLessThan(900)
    expect(render(22).triangles).toBe((detailed.triangles / 5) * 22)
    expect(render(5).triangles).toBe(detailed.triangles)
    fleet.dispose()
  })
  test('les deux formes du soufflet utilisées par le GPU reproduisent le pliage à cinq millimètres près', () => {
    const { mesh, flex } = bellows()
    const joint = jointGeometry()
    const samples = joint.morphAttributes.position!
    const weights = Array<number>(samples.length)
    let worst = 0
    for (let bend = -maxBend; bend <= maxBend; bend++) {
      flex(bend)
      setBend(weights, bend)
      expect(weights.filter(Boolean).length).toBeLessThanOrEqual(2)
      expect(weights.reduce((a, b) => a + b)).toBeCloseTo(1, 8)
      const exact = mesh.getAttribute('position').array
      const diff = (i: number) => exact[i] - samples.reduce((v, s, j) => v + s.array[i] * weights[j], 0)
      for (let i = 0; i < exact.length; i += 3)
        worst = Math.max(worst, Math.hypot(diff(i), diff(i + 1), diff(i + 2)))
    }
    expect(worst).toBeLessThan(0.005)
    mesh.dispose()
    joint.dispose()
  })
  test('les soufflets restent attachés et ne se retournent pas aux deux angles limites', () => {
    const { mesh, flex } = bellows()
    const attr = mesh.getAttribute('position')
    const last = attr.count - 1
    const radius = (i: number) => Math.hypot(attr.getX(i), attr.getY(i))
    const firstRadius = radius(0),
      lastRadius = radius(last)
    for (const bend of [maxBend, -maxBend, 5, -12, 0]) {
      flex(bend)
      expect(Array.from(attr.array).every(Number.isFinite)).toBe(true)
      expect(radius(0)).toBeCloseTo(firstRadius, 4)
      expect(radius(last)).toBeCloseTo(lastRadius, 4)
      const idx = mesh.index!
      let minArea = Infinity
      for (let i = 0; i < idx.count; i += 3) {
        const a = idx.getX(i),
          b = idx.getX(i + 1),
          c = idx.getX(i + 2)
        const vec = (k: number) => [
          attr.getX(k) - attr.getX(a),
          attr.getY(k) - attr.getY(a),
          attr.getZ(k) - attr.getZ(a),
        ]
        const [x, y, z] = vec(b),
          [u, v, w] = vec(c)
        minArea = Math.min(minArea, Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u))
      }
      expect(minArea).toBeGreaterThan(0.005)
    }
    mesh.dispose()
  })
})
