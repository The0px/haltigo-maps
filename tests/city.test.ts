import { describe, expect, test } from 'bun:test'
import type { BufferGeometry } from 'three'
import { featureFilter } from '@maplibre/maplibre-gl-style-spec'
import { MercatorCoordinate } from 'maplibre-gl'
import { walls, architecture, partyWalls } from '../client/city/architecture'
import { Batch, columns, tiles } from '../client/city/batch'
import { roofTop, townHouse } from '../client/city/blocks'
import { building } from '../client/cab/facades'
import { landmarks, replacedBuilding } from '../client/city/landmarks'
import { checkProjection, dimensions, seedAt, type Feature } from '../client/city/plan'
import { coordinates, location } from '../client/city/space'
import { blockGeometry, cityBlocks } from '../client/map/cityLayer'
import { sun } from '../client/city/sun'
import { shadowMaterial } from '../client/map/shadows'
import { centreline, outsideCity, ownsBuilding } from '../client/map/coverage'
import { scenery } from './scenery'

function validFeature(f: Feature) {
  const [kind, height, path, profile, frontage] = f
  if (!Number.isFinite(height) || path.length % 2 || !path.every(Number.isFinite)) return false
  if (kind !== 'building' && kind !== 'factory') return f.length === 3
  if (f.length !== 5 || frontage?.length !== 2 || path.length < 6) return false
  if (
    profile !== null &&
    (!profile || ![1, 3, 4, 5].includes(profile.length) || !profile.every(Number.isInteger))
  )
    return false
  if (profile?.[4] != null && (profile[3] !== 1 || profile[4] < 10 || profile[4] > 50)) return false
  const [index, use] = frontage
  return (
    Number.isInteger(index) &&
    index >= -1 &&
    index * 2 < path.length &&
    /^(house|plain|hall|shop|office|apartments)$/.test(use)
  )
}

// Sum the horizontal projection of the roof triangles, including neither
// the vertical gables nor an artificial fill across a courtyard.
function coveredArea(g: BufferGeometry) {
  const pos = g.attributes.position
  const ids = g.index!.array
  let sum = 0
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i],
      b = ids[i + 1],
      c = ids[i + 2]
    sum +=
      Math.abs(
        (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a)) -
          (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a)),
      ) / 2
  }
  return sum
}
const home: Feature = ['building', 0, [0, 0, 10, 0, 10, 4, 4, 4, 4, 8, 0, 8], [66, 31, 35], [0, 'house']]

describe('Plan commun à la carte et à la cabine', () => {
  test('le décor local contient des géométries, des profils et des usages sans noms ni adresses', () => {
    checkProjection(scenery)
    expect(scenery.features.every(validFeature)).toBe(true)
    const homes = scenery.features.filter((f) => f[4])
    expect(homes.length).toBeGreaterThan(20000)
    expect(homes.filter((f) => f[3]).length).toBeGreaterThan(homes.length * 0.85)
    expect(homes.filter((f) => f[3]?.[1]).length).toBeGreaterThan(9000)
    for (const [items, length] of [
      [scenery.trees, 2],
      [scenery.crossings, 4],
      [scenery.lights, 4],
      [scenery.parking, 3],
    ] as const) {
      expect(items.length).toBeGreaterThan(50)
      expect(items.every((p) => p.length === length && p.every(Number.isFinite))).toBe(true)
    }
  })
  test('les façades regardent la rue quel que soit le sens du contour', () => {
    for (const [path, index] of [
      [[0, 0, 8, 0, 8, 6, 0, 6], 0],
      [[0, 0, 0, 6, 8, 6, 8, 0], 3],
    ] as [number[], number][]) {
      let front = 0,
        ends = 0
      walls(path, index, (side) => {
        if (side.end) ends++
        if (side.front) {
          front++
          expect(side.at(0.5, 2, 0.75)).toEqual([4, 2, -0.75])
          expect(side.end).toBe(false)
        }
      })
      expect([front, ends]).toEqual([1, 2])
    }
  })
  test('deux maisons mitoyennes ne dessinent que le haut du mur visible dans les deux vues', () => {
    const left: Feature = ['building', 6, [0, 0, 10, 0, 10, 10, 0, 10], [60], [1, 'shop']]
    const right: Feature = ['building', 11, [10, 0, 10, 10, 18, 10, 18, 0], [110], [0, 'shop']]
    for (const detail of [false, true]) {
      const pair = partyWalls([left, right], detail)
      expect(pair.get(left)?.[1]).toBe(11)
      expect(pair.get(right)?.[0]).toBe(6)
      // Removing one neighbour for track clearance restores the whole facade.
      expect(partyWalls([left], detail).size).toBe(0)
      for (const map of [false, true]) {
        const batch = new Batch()
        for (const f of [left, right]) {
          if (map) townHouse(batch, f, detail, undefined, pair.get(f))
          else building(batch, f, seedAt(f[2][0], f[2][1]), detail, pair.get(f))
        }
        const { geometry } = batch.finish()
        const p = geometry.attributes.position,
          indices = geometry.index!.array
        let faces = 0
        for (let i = 0; i < indices.length; i += 3) {
          const tri = [indices[i], indices[i + 1], indices[i + 2]]
          if (!tri.every((k) => p.getX(k) === 10)) continue
          faces++
          expect(Math.min(...tri.map((k) => p.getY(k)))).toBeCloseTo(6)
          expect(Math.max(...tri.map((k) => p.getY(k)))).toBeCloseTo(11)
        }
        expect(faces).toBe(2)
        geometry.dispose()
      }
    }
  })
  test('les quatre pans respectent le contour, le faîte et le sens des murs', () => {
    const measured = scenery.features.filter((f) => f[3]?.[4])
    expect(measured.length).toBeGreaterThan(0)
    for (const [path, area] of [
      [home[2], 56],
      [[0, 0, 10, 0, 10, 20, 0, 20], 200],
      [[0, 20, 10, 20, 10, 0, 0, 0], 200],
    ] as const) {
      for (const angle of [0, 35, 90, 138]) {
        const g = new Batch()
        const shape = dimensions(['building', 0, [...path], [66, 31, angle, 1, 25]], 0)
        roofTop(g, [...path], shape, '#58758b', '#ff9545')
        const { geometry } = g.finish()
        expect(coveredArea(geometry)).toBeCloseTo(area, 3)
        geometry.computeBoundingBox()
        expect(geometry.boundingBox!.min.y).toBeCloseTo(6.6)
        if (area === 200) expect(geometry.boundingBox!.max.y).toBeCloseTo(9.7)
        geometry.dispose()
      }
    }
    for (const f of measured) {
      const path = f[2]
      const reference = new Batch(),
        fitted = new Batch()
      const shape = dimensions(f, 0)
      roofTop(reference, path, { ...shape, rise: 0 }, '#58758b', '#ff9545')
      roofTop(fitted, path, shape, '#58758b', '#ff9545')
      const flat = reference.finish().geometry,
        pitched = fitted.finish().geometry
      expect(coveredArea(pitched) / coveredArea(flat)).toBeCloseTo(1, 3)
      flat.dispose()
      pitched.dispose()
    }
  })
  test('toit plat, en pente ou à plusieurs travées, les pans couvrent le même L', () => {
    for (const angle of [0, 35, 90, 138])
      for (const bays of [1, 2]) {
        const g = new Batch()
        const shape = dimensions(['building', 0, home[2], [66, 31, angle, bays]], 0)
        roofTop(g, home[2], shape, '#58758b', '#ff9545')
        const { geometry } = g.finish()
        expect(coveredArea(geometry)).toBeCloseTo(56, 3)
        geometry.computeBoundingBox()
        expect(geometry.boundingBox!.min.y).toBeCloseTo(6.6)
        expect(geometry.boundingBox!.max.y).toBeCloseTo(9.7)
        geometry.dispose()
      }
    const flat = new Batch()
    roofTop(flat, home[2], dimensions(['building', 0, home[2], [73]], 2), '#58758b', '#ff9545')
    expect(coveredArea(flat.finish().geometry)).toBeCloseTo(56, 3)
  })
  test('la silhouette reste en place en passant de la carte au poste de conduite', () => {
    const seed = seedAt(home[2][0], home[2][1])
    expect(dimensions(['building', 14, home[2], home[3]], seed).top).toBe(14)
    expect(architecture(home, seed, false).front).toBe(architecture(home, seed, true).front)
    for (const detail of [true, false]) {
      const overhead = new Batch(),
        cab = new Batch()
      townHouse(overhead, home, detail)
      building(cab, home, seed, detail)
      for (const group of [overhead, cab]) {
        const { geometry } = group.finish()
        geometry.computeBoundingBox()
        expect(geometry.boundingBox!.max.y).toBeCloseTo(9.7)
        geometry.dispose()
      }
    }
  })
  test('les repères se retrouvent à la même adresse dans les deux projections', () => {
    expect(new Set(landmarks.map((l) => l.name)).size).toBe(landmarks.length)
    expect(landmarks.some((l) => l.name === 'Rive Gauche')).toBe(true)
    for (const { at, draw, mapOnly } of landmarks) {
      const [x, z] = location(coordinates(at))
      expect(x).toBeCloseTo(at.x, 5)
      expect(z).toBeCloseTo(at.z, 5)
      if (!mapOnly) expect(replacedBuilding(x, z)).toBe(true)
      const g = new Batch()
      draw(g, at)
      const { geometry } = g.finish()
      expect(geometry.attributes.position.count).toBeGreaterThan(100)
      expect(geometry.attributes.position.array.every(Number.isFinite)).toBe(true)
      geometry.computeBoundingBox()
      expect(geometry.boundingBox!.max.y).toBeGreaterThan(3)
      geometry.dispose()
    }
    for (const [x, z] of [
      [372.5, -559],
      [381.5, -553],
      [377, -644],
      [-72, -282],
    ])
      expect(replacedBuilding(x, z)).toBe(true)
    expect(replacedBuilding(373, -574)).toBe(false)
    // Marchienne's nave and belfry have separate OSM footprints.
    expect(replacedBuilding(-3478, 595)).toBe(true)
    expect(replacedBuilding(-3457, 591)).toBe(false)
    expect(replacedBuilding(-2737, -128.5)).toBe(true)
  })
  test('le quartier central simplifié utilise moins de sommets tout en gardant les maisons', () => {
    const blocks = cityBlocks(scenery)
    const block = blocks
      .filter((b) => Math.hypot(b.x, b.z) < 500)
      .sort((a, b) => b.homes.length - a.homes.length)[0]
    const counts = [true, false].map((detail) => {
      const { geometry } = blockGeometry(block, detail)
      expect(geometry.attributes.position.array.every(Number.isFinite)).toBe(true)
      geometry.dispose()
      return geometry.attributes.position.count
    })
    expect(counts[1]).toBeGreaterThan(block.homes.length * 8)
    expect(counts[1]).toBeLessThan(counts[0])
  })
  test('un immeuble projette son ombre selon sa hauteur et non selon l’ordre des sommets', () => {
    for (const height of [6, 17])
      for (const outline of [
        [0, 0, 9, 0, 9, 12, 0, 12],
        [0, 0, 0, 12, 9, 12, 9, 0],
      ]) {
        const shape = new Batch(),
          shade = new Batch()
        townHouse(shape, ['building', height, outline, [height * 10]], true, shade)
        const shadows = shade.finish().geometry,
          solid = shape.finish().geometry
        try {
          expect(solid.attributes.uv).toBeUndefined()
          shadows.computeBoundingBox()
          const bounds = shadows.boundingBox!
          expect(bounds.max.x).toBeCloseTo(9 + sun.dx * height, 4)
          expect(bounds.max.z).toBeCloseTo(12 + sun.dz * height, 4)
          expect(bounds.min.y).toBeCloseTo(sun.ground, 4)
          expect(bounds.max.y).toBeCloseTo(sun.ground, 4)
          expect(shadows.attributes.position.count).toBe(8)
        } finally {
          shadows.dispose()
          solid.dispose()
        }
      }
  })
  test('les ombres de proximité ne coûtent rien au niveau du réseau', () => {
    const shadow = shadowMaterial()
    const block = cityBlocks(scenery).find((b) => b.homes.length > 50)!
    for (const detail of [false, true]) {
      const root = blockGeometry(block, detail, undefined, shadow)
      expect(root.children).toHaveLength(detail ? 1 : 0)
      root.traverse((o) => {
        if ('geometry' in o) (o.geometry as BufferGeometry).dispose()
      })
    }
    shadow.dispose()
  })
  test('le masque des bâtiments conserve les virages et les deux extrémités', () => {
    const p = (x: number, z: number) => coordinates({ x, z })
    const a = p(0, 0),
      b = p(200, 0),
      c = p(200, 100)
    expect(centreline([a, p(40, 2), b, p(196, 70), c])).toEqual([a, b, c])
  })
  test('chaque immeuble est attribué au relief local ou à une extrusion vectorielle', () => {
    const { filter } = featureFilter(outsideCity(), 'buildings')
    const zoom = 14,
      n = 2 ** zoom
    // Exercise the real vector worker filter, including its tile rounding.
    for (const [x, z, local] of [
      [-840, -840, true],
      [-700, -5950, true],
      [-180, 665, true],
      [2660, -1260, true],
      [2400, 2200, false],
    ] as const) {
      const corners = [
        [x, z],
        [x + 8, z],
        [x + 8, z + 12],
        [x, z + 12],
        [x, z],
      ]
      const at = corners.map(([x, z]) => MercatorCoordinate.fromLngLat(coordinates({ x, z })))
      const tile = { z: zoom, x: Math.floor(at[0].x * n), y: Math.floor(at[0].y * n) }
      const ring = at.map((p) => ({
        x: Math.round((p.x * n - tile.x) * 8192),
        y: Math.round((p.y * n - tile.y) * 8192),
      }))
      const extruded = filter(
        { zoom },
        { type: 'Polygon', properties: {}, geometry: [ring] },
        tile as Parameters<typeof filter>[2],
      )
      expect(ownsBuilding(corners.flat())).toBe(local)
      expect(extruded).toBe(!local)
    }
  })
  test('les quartiers hors du masque restent visibles hors connexion', () => {
    const homes: Feature[] = [['building', 8, [2400, 2200, 2408, 2200, 2408, 2212, 2400, 2212], [80]]]
    const [block] = cityBlocks({ ...scenery, features: homes, trees: [], crossings: [], parking: [] })
    for (const tiled of [false, true, false]) {
      const { geometry } = blockGeometry(block, true, undefined, undefined, tiled)
      expect(geometry.attributes.position.count > 0).toBe(!tiled)
      geometry.dispose()
    }
  })
  test('chaque texture occupe sa propre case, la peinture unie reste blanche', () => {
    const g = new Batch()
    const ids = Object.values(tiles)
    expect(new Set(ids).size).toBe(columns ** 2)
    for (const id of ids) g.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], '#ffffff', 1, 1, id)
    const { geometry } = g.finish()
    const uv = geometry.attributes.uv
    expect(uv.count).toBe(ids.length * 4)
    for (const [j, id] of ids.entries())
      for (let i = 4 * j; i < 4 * j + 4; i++) {
        const u = uv.getX(i),
          v = uv.getY(i)
        expect(Math.floor(columns * u) + columns * Math.floor(columns * (1 - v))).toBe(id)
        if (!id) {
          expect(u).toBeCloseTo(0.1)
          expect(v).toBeCloseTo(0.9)
        }
      }
    geometry.dispose()
  })
})
