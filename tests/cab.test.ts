import { describe, expect, test } from 'bun:test'
import { scenery as data } from './scenery'
import {
  advance,
  cameraView,
  elevation,
  frame,
  interpolate,
  location,
  point,
  sightDistance,
} from '../client/cab/path'
import { hallFrame } from '../client/cab/hall'
import { stationPlans } from '../client/cab/stations'
import { makeSection, sectionLength } from '../client/cab/track'
import { indexScene, neighborhood } from '../client/cab/scenery'
import { buildRails, underground, railOffset, rideDisplay } from '../client/map/railNetwork'
import { rideProgress } from '../shared/tracking'
import { turnAngle } from '../shared/geo'
import { morning, network, ride, tt, visit } from './network'
import { Timetable } from '../shared/metro'

const { tracks } = buildRails(tt)
const route = tracks[ride.run.trip.pattern]
const stop = (name: string) => route.offsets[visit(name).index]

describe('Tronçons en souterrain', () => {
  test('les entrées et sorties sont alignées sur les courbes des 12 parcours', () => {
    for (const rail of tracks) {
      for (const spans of [rail.tunnels, rail.bridges]) {
        expect(spans).toBeDefined()
        let last = 0
        for (const [a, b] of spans ?? []) {
          expect(a).toBeGreaterThanOrEqual(last)
          expect(b).toBeGreaterThan(a)
          expect(b).toBeLessThanOrEqual(rail.path.total)
          last = b
        }
      }
      for (const [a, b] of rail.tunnels ?? []) {
        expect(underground(rail, (a + b) * 0.5)).toBe(true)
        if (a > 0) expect(underground(rail, a - 0.001)).toBe(false)
        if (b < rail.path.total) expect(underground(rail, b + 0.001)).toBe(false)
      }
    }
  })
  test('le M2 sort après Palais et entre dans le tunnel de Fontaine après Paradis dans les deux sens', () => {
    for (const [i, t] of tracks.entries()) {
      if (t.line !== 'M2') continue
      const names = network.patterns[i].stops.map(
        (s) => network.stations[network.platforms[s].station].name,
      )
      for (const name of ['Waterloo', 'Palais', 'Dampremy', 'De Cartier', 'Fontaine']) {
        expect(underground(t, t.offsets[names.indexOf(name)])).toBe(true)
      }
      for (const name of ['Piges', 'Leernes', 'Paradis', 'Pétria']) {
        expect(underground(t, t.offsets[names.indexOf(name)])).toBe(false)
      }
    }
  })
  test('une ligne inconnue peut se lire sans déduire des tunnels de la proximité d’une autre ligne', () => {
    const data = { ...network, patterns: [{ ...ride.run.pattern, line: 'X' }] }
    const [alternate] = buildRails(new Timetable(data, undefined, morning)).tracks
    expect(alternate.tunnels).toEqual([])
    expect(alternate.bridges).toEqual([])
    expect(underground(alternate, alternate.offsets[ride.from.index])).toBe(false)
  })
})

describe('Vue du conducteur', () => {
  test('la cabine masque le décor derrière le tunnel et prépare la ville avant la sortie', () => {
    const tunnel = sightDistance(620)
    const near = sightDistance(205)
    const portal = sightDistance(105)
    const outside = sightDistance(undefined)
    expect(tunnel.prepareTown).toBe(false)
    expect(tunnel.enclosed).toBe(true)
    expect(tunnel.prepareTrack).toBeGreaterThan(tunnel.far)
    expect(tunnel.far).toBeGreaterThan(114)
    expect(near.enclosed).toBe(true)
    expect(near.prepareTown).toBe(true)
    expect(near.prepareTrack).toBeGreaterThan(tunnel.prepareTrack)
    expect(near.prepareTrack).toBeLessThan(portal.prepareTrack)
    expect(portal.enclosed).toBe(false)
    expect(portal).toEqual(outside)
    expect(outside.prepareTrack).toBeGreaterThan(320)
    expect(outside.far).toBeGreaterThan(outside.prepareTrack)
  })
  test('la caméra reste sur la voie, regarde vers l’avant et passe les ouvrages sans saut', () => {
    for (const t of tracks) {
      let worstSlope = 0,
        angle = 0,
        minLook = Infinity
      for (let d = 0; d <= t.path.total; d += 7) {
        const { camera, target } = cameraView(t, d)
        const [x, z] = location(t.path.at(d))
        const f = frame(t, d)
        if (Math.hypot(camera[0] - x, camera[2] - z) > 0.001) throw Error('Caméra décalée')
        const dx = target[0] - x,
          dz = target[2] - z
        minLook = Math.min(minLook, dx * f.sin - dz * f.cos)
        const right = point(f, 1, 0)
        if (Math.abs(Math.hypot(right[0] - x, right[2] - z) - 1) > 0.001)
          throw Error('Axe latéral incorrect')
        angle = Math.max(
          angle,
          Math.abs(turnAngle(t.path.bearingAt(d, 3), (Math.atan2(dx, -dz) * 180) / Math.PI)),
        )
        worstSlope = Math.max(worstSlope, Math.abs(elevation(t, d) - elevation(t, d - 1)))
      }
      expect(minLook).toBeGreaterThan(5)
      expect(angle).toBeLessThan(29)
      expect(worstSlope).toBeLessThan(0.065)
    }
  })
  test('la lecture progresse sur les rails et un saut, une pause ou la réduction des animations repositionne directement', () => {
    const start = advance(undefined, stop('Waterloo'), 10, 500, true)
    const next = advance(start, start.to + 50, 30, 500, true)
    expect(interpolate(next, 280)).toBeCloseTo(start.to + 25)
    expect(advance(next, start.to + 35, 280, 500, true).from).toBeCloseTo(start.to + 25)
    expect(interpolate(next, 610)).toBeCloseTo(start.to + 50)
    for (const target of [stop('Fontaine'), start.to - 15])
      expect(advance(next, target, 120, 500, true).duration).toBe(0)
    expect(advance(next, start.to + 30, 260, 0, true).duration).toBe(0)
    expect(advance(start, start.to + 245, 260, 1000, false).duration).toBe(6000)
    expect(advance(start, start.to + 800, 260, 1000, false).duration).toBe(0)
  })
  test('le panneau et la cabine partagent la distance jusqu’au même quai sans modifier les mesures', () => {
    const at = visit('Palais').departure + 21
    const p = rideProgress(tt, ride, at, undefined, undefined, undefined, true)
    const original = p.toNext
    const s = railOffset(route, p.offset)
    const reading = rideDisplay(route, p, s)
    expect(reading.station.name).toBe('Piges')
    expect(reading.distance).toBeCloseTo(stop('Piges') - s)
    expect(p.toNext).toBe(original)
    expect(rideDisplay(route, { ...p, source: 'lost' }, s).distance).toBeUndefined()
    const platform = rideProgress(
      tt,
      ride,
      visit('Leernes').departure,
      undefined,
      undefined,
      undefined,
      true,
    )
    expect(rideDisplay(route, platform, stop('Leernes'))).toMatchObject({
      station: { name: 'Leernes' },
      distance: 0,
    })
  })
  test('les panneaux des quais sont sur le bon tronçon et le maillage reste fini à chaque transition', () => {
    const samples = new Set(
      [0, ...route.offsets, ...route.tunnels!.flat(), ...route.bridges!.flat()].map((s) =>
        Math.floor(s / sectionLength),
      ),
    )
    const signs = new Set<number>()
    for (const s of route.offsets) samples.add(Math.floor((s + 12) / sectionLength))
    for (const i of samples) {
      const { mesh, boards } = makeSection(route, i)
      expect(mesh.geometry.attributes.position.array.every(Number.isFinite)).toBe(true)
      expect(mesh.geometry.attributes.position.count).toBe(mesh.geometry.attributes.color.count)
      expect(mesh.geometry.attributes.position.count).toBeLessThan(40000)
      for (const b of boards) {
        if (!b.turn) signs.add(b.index)
        if (b.face !== undefined) {
          const c = stationPlans(route)[b.index]
          expect(c.hall).toBeDefined()
          expect(i).toBe(Math.floor(c.s / sectionLength))
          const f = hallFrame(frame(route, c.s), c.hall!.gap)
          const u = b.at.x - f.x,
            v = b.at.z - f.z
          expect(Math.abs(u * f.cos + v * f.sin)).toBeLessThan(0.01)
          expect(Math.abs(u * f.sin - v * f.cos)).toBeLessThanOrEqual(c.half + 0.01)
          expect(Math.abs(b.x)).toBeLessThan(16)
          continue
        }
        const s = route.offsets[b.index]
        const d = Math.min(
          ...[s - 20, s + 12].map((m) => {
            const f = frame(route, m)
            return Math.hypot(f.x - b.at.x, f.z - b.at.z)
          }),
        )
        expect(d).toBeLessThan(0.01)
      }
      mesh.geometry.dispose()
    }
    expect(signs.size).toBe(route.offsets.length)
  })
  test('le décor proche de la cabine reste borné des quais aux quartiers denses', () => {
    expect(() => indexScene({ ...data, scale: [1, 1] })).toThrow()
    indexScene(data)
    const city = neighborhood(route)
    for (const s of [stop('Piges'), stop('Leernes'), stop('Gare Centrale'), stop('Parc') - 250]) {
      const { x, z } = frame(route, s)
      const tiles = city.nearby(x, z)
      expect(tiles.size).toBeGreaterThan(0)
      let total = 0
      for (const [id, detail] of tiles) {
        const { geometry: g } = city.build(id, detail)
        total += g.attributes.position.count
        if (!g.attributes.position.array.every(Number.isFinite)) throw Error('Décor invalide')
        g.dispose()
      }
      expect(total).toBeGreaterThan(1000)
      expect(total).toBeLessThan(350000)
    }
  })
})
