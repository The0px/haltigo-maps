import { describe, expect, test } from 'bun:test'
import { Box3, Raycaster, Vector3, type Mesh } from 'three'
import { point } from '../client/city/space'
import { atPigesMouth } from '../client/city/piges'
import { Timetable, headsign } from '../shared/metro'
import { clock } from '../shared/time'
import { buildRails } from '../client/map/railNetwork'
import { cabRoute } from '../client/cab/alignment'
import { hallFrame } from '../client/cab/hall'
import { frame } from '../client/cab/path'
import { boardGroups, platformInfo, platformLines, signGeometry } from '../client/cab/signs'
import { stationPlans, trackGap } from '../client/cab/stations'
import { bypassOffset, makeSection, sectionLength } from '../client/cab/track'
import { at as localTime, feeds, network, ride, tt, visit } from './network'

const tracks = buildRails(tt)
  .tracks.map(cabRoute)
  .filter((t) => t.names?.includes('Waterloo'))

// Consecutive faces of a section tend to belong to the same fixture.
// Discard only batches that cannot meet the chord's bounds, then run
// Three's exact double-sided raycast with the original vertex and index data.
function clearanceProbe(mesh: Mesh) {
  const geo = mesh.geometry
  const indices = geo.index!
  const batchSize = 3 * 48
  const batches: { start: number; count: number; bounds: Box3 }[] = []
  const vertex = new Vector3()
  for (let start = 0; start < indices.count; start += batchSize) {
    const end = Math.min(start + batchSize, indices.count)
    const bounds = new Box3()
    for (let i = start; i < end; i++)
      bounds.expandByPoint(vertex.fromBufferAttribute(geo.attributes.position, indices.getX(i)))
    batches.push({ start, count: end - start, bounds })
  }
  const span = new Box3()
  return {
    hit(ray: Raycaster, end: Vector3) {
      span.makeEmpty().expandByPoint(ray.ray.origin).expandByPoint(end).expandByScalar(1e-5)
      for (const { start, count, bounds } of batches) {
        if (!bounds.intersectsBox(span)) continue
        geo.setDrawRange(start, count)
        if (ray.intersectObject(mesh, false).length) return true
      }
      return false
    },
    dispose: () => geo.dispose(),
  }
}

describe('Waterloo et Palais', () => {
  test('les deux voies desservent les mêmes quais fixes dans les six sens de circulation', () => {
    const seen = new Set<string>()
    for (const rail of tracks) {
      const stops = stationPlans(rail)
      const halls = stops.filter((c) => c.hall)
      expect(halls.map((s) => s.name).sort()).toEqual(['Palais', 'Waterloo'])
      for (const stop of halls) {
        const { s, half, hall } = stop
        const f = frame(rail, s)
        const west = f.sin < 0
        seen.add(rail.line + west)
        const origin = hallFrame(f, hall!.gap)
        const waterloo = stop.name === 'Waterloo'
        const [x, z, gap] = waterloo ? [402.3, -575.7, 5.76] : [-139, -313.35, 13.04]
        expect(origin.sin).toBeLessThan(0)
        expect(Math.hypot(origin.x - x, origin.z - z)).toBeLessThan(0.25)
        for (const d of [-half, 0, half]) {
          expect(trackGap(rail, stops, s + d)).toBeCloseTo(gap, 2)
          expect(frame(rail, s + d).y).toBeCloseTo(origin.y, 2)
        }
        const { mesh, boards } = makeSection(rail, Math.floor(s / sectionLength))
        const vertices = mesh.geometry.attributes.position
        expect(vertices.array.every(Number.isFinite)).toBe(true)
        expect(vertices.count).toBeLessThan(40000)
        mesh.geometry.dispose()
        const leds = boards.filter((b) => b.face === 'led')
        for (const opposite of [false, true]) {
          const pair = leds.filter((b) => b.opposite === opposite)
          expect(pair.map((b) => b.turn)).toEqual([0, Math.PI])
          expect(Math.sign(pair[0].x)).toBe(west !== opposite ? 1 : -1)
        }
        if (waterloo) {
          expect(boards.find((b) => b.face === 'ivory')?.x).toBeGreaterThan(10)
          expect(boards.find((b) => b.face === 'colour')?.x).toBeLessThan(-5)
        } else {
          const exit = boards.find((b) => b.face === 'exit')
          expect(exit!.at.x).toBeGreaterThan(origin.x + 25)
          for (const k of [-1, 1]) {
            const spread = (d: number) => bypassOffset(stop, s + k * (half + d))
            expect(spread(0)).toBeCloseTo(3.26)
            expect(spread(22)).toBeCloseTo(1.63)
            expect(spread(42)).toBe(0)
          }
        }
      }
    }
    expect(seen.size).toBe(6)
  })
  test('une seule géométrie par texture conserve les dimensions et la face lisible de chaque panneau', () => {
    const rail = tracks[0]
    for (const stop of stationPlans(rail).filter((c) => c.hall)) {
      const { mesh, boards } = makeSection(rail, Math.floor(stop.s / sectionLength))
      const groups = boardGroups(boards)
      expect(groups.length).toBeLessThanOrEqual(7)
      expect(groups.flat().length).toBe(boards.length)
      expect(groups.filter((b) => b[0].face === 'led')).toHaveLength(2)
      expect(groups.filter((b) => b[0].face === 'name')).toHaveLength(1)
      for (const group of groups) {
        const geo = signGeometry(group)
        const p = geo.attributes.position
        expect(p.count).toBe(group.length * 4)
        expect(p.array.every(Number.isFinite)).toBe(true)
        expect(geo.index!.count).toBe(group.length * 6)
        geo.computeVertexNormals()
        for (const [i, b] of group.entries()) {
          const j = i * 4
          const a = b.turn - Math.atan2(b.at.sin, b.at.cos)
          expect(Math.hypot(p.getX(j + 1) - p.getX(j), p.getZ(j + 1) - p.getZ(j))).toBeCloseTo(
            b.width,
            3,
          )
          expect(p.getY(j + 2) - p.getY(j)).toBeCloseTo(b.height!, 3)
          expect(geo.attributes.normal.getX(j)).toBeCloseTo(Math.sin(a), 3)
          expect(geo.attributes.normal.getZ(j)).toBeCloseTo(Math.cos(a), 3)
        }
        geo.dispose()
      }
      mesh.geometry.dispose()
    }
  })
  test('les contrôles par lots détectent les mêmes obstacles que le lancer de rayons complet', () => {
    const rail = tracks[0]
    for (const stop of stationPlans(rail).filter((s) => s.hall)) {
      const { mesh } = makeSection(rail, Math.floor(stop.s / sectionLength))
      const probe = clearanceProbe(mesh)
      const f = frame(rail, stop.s)
      const origin = new Vector3(...point(f, 0, 2.38))
      let hits = 0
      for (const [x, y, d] of [
        [0, 12, 0],
        [0, -1, 0],
        [22, 2.38, 0],
        [-22, 2.38, 0],
        [0, 2.38, -2],
        [0, 2.38, 2],
      ]) {
        const end = new Vector3(...point(f, x, y, d))
        const ray = new Raycaster(origin, end.clone().sub(origin).normalize(), 0, end.distanceTo(origin))
        mesh.geometry.setDrawRange(0, Infinity)
        const hit = ray.intersectObject(mesh, false).length > 0
        if (hit) hits++
        expect(probe.hit(ray, end)).toBe(hit)
      }
      expect(hits).toBeGreaterThanOrEqual(2)
      expect(hits).toBeLessThan(6)
      probe.dispose()
    }
  })
  test('la cabine et les angles du tram passent sous les quais couverts et le terril des Piges', () => {
    const seen = new Set<string>()
    for (const rail of tracks) {
      const stops = stationPlans(rail)
      for (const stop of stops) {
        if (!stop.piges && !(stop.hall && rail.line === 'M2')) continue
        const dir = stop.piges?.west ?? Math.sign(-frame(rail, stop.s).sin)
        const key = rail.line + dir + stop.name
        if (seen.has(key)) continue
        seen.add(key)
        if (stop.piges && rail.line === 'M2') {
          const mouth = rail.tunnels!.flat().find((s) => atPigesMouth(frame(rail, s)))
          expect(mouth).toBeDefined()
          expect(trackGap(rail, stops, mouth!)).toBeCloseTo(8.6)
          expect(frame(rail, mouth!).y).toBeGreaterThan(13)
        }
        const start = stop.s + dir * (stop.piges ? 24 : -stop.half - 24)
        const end = stop.s + dir * (stop.piges ? 222 : stop.half + 24)
        const first = Math.floor(Math.min(start, end) / sectionLength)
        const last = Math.floor(Math.max(start, end) / sectionLength)
        const sections = []
        for (let i = first; i <= last; i++) {
          const { mesh } = makeSection(rail, i)
          expect(mesh.geometry.attributes.position.count).toBeLessThan(40000)
          sections.push(clearanceProbe(mesh))
        }
        // Short chords follow the bend through the junction and pick up
        // small obstructions that sampling the rail centre alone would miss.
        for (const [x, y] of [
          [0, 2.38],
          [-1.11, 1.12],
          [1.11, 1.12],
          [1.15, 3.66],
          [-1.15, 3.66],
        ]) {
          const at = (d: number) => new Vector3(...point(frame(rail, start + dir * d), x, y))
          let origin = at(0)
          for (let d = 4; d <= Math.abs(end - start) + 3; d += 4) {
            const target = at(d),
              delta = target.clone().sub(origin)
            const ray = new Raycaster(origin, delta.clone().normalize(), 0, delta.length())
            if (sections.some((probe) => probe.hit(ray, target)))
              throw Error(`Obstacle ${key} à ${d} m, x=${x}, y=${y}`)
            origin = target
          }
        }
        for (const probe of sections) probe.dispose()
      }
    }
    expect(seen.size).toBe(8)
  })
  test('les écrans reportent le retard, masquent un arrêt sauté et restent vides la nuit', () => {
    const { run } = ride
    const a = visit('Waterloo'),
      b = visit('Palais')
    const live = feeds(a.departure)
    live.updates!.items.push({
      trip: run.trip.id,
      date: run.date,
      cancelled: false,
      stops: [
        { stop: a.platform, delay: 60 },
        { stop: b.platform, state: 1 },
      ],
    })
    const today = new Timetable(network, live, a.departure)
    const display = (v: typeof a) => platformInfo({ tt: today, run, at: v.departure }, v.index)
    const row = { line: run.line, destination: headsign(run.pattern) }
    expect(display(a).current).toContainEqual({ ...row, time: clock(a.departure + 60) })
    expect(display(b).current).not.toContainEqual({ ...row, time: clock(b.departure + 60) })
    expect(display(b).current).not.toContainEqual({ ...row, time: clock(b.departure) })
    expect(platformInfo({ tt, run, at: localTime('01:30') }, b.index)).toEqual({
      current: [],
      opposite: [],
    })
  })
  test('les afficheurs suivent le sens du quai, l’heure simulée et les suppressions TEC', () => {
    for (const name of ['Waterloo', 'Palais']) {
      const { index, departure: at } = visit(name)
      const state = { tt, run: ride.run, at }
      const { current, opposite } = platformInfo(state, index)
      const scheduled = { line: 'M2', destination: headsign(ride.run.pattern), time: clock(at) }
      expect(current[0]).toEqual(scheduled)
      expect(opposite).not.toContainEqual(scheduled)
      expect(current).toHaveLength(2)
      expect(opposite).toHaveLength(2)
      expect(platformLines(state, index)).toContainEqual(['M2', 'Anderlues'])
      expect(platformLines(state, index, true)).toContainEqual(['M2', 'Gare Centrale'])
      const live = feeds(at)
      live.updates!.items.push({
        trip: ride.run.trip.id,
        date: ride.run.date,
        cancelled: true,
        stops: [],
      })
      const changed = platformInfo({ ...state, tt: new Timetable(network, live, at) }, index)
      expect(changed.current).not.toContainEqual(scheduled)
      expect(changed.opposite).toEqual(opposite)
      expect(platformInfo({ ...state, at: at + 22 }, index).current).not.toContainEqual(scheduled)
    }
  })
})
