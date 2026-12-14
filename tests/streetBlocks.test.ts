import { describe, expect, test } from 'bun:test'
import type { Map as GlMap } from 'maplibre-gl'
import { MeshBasicMaterial, Scene, Mesh } from 'three'
import { coordinates, origin } from '../shared/space'
import { streetPlan, streetBlocks } from '../client/cab/streetBlocks'
import type { ServiceCourse } from '../client/cab/serviceCourse'
import { move } from '../shared/geo'
import { seedAt } from '../client/city/plan'
import { architecture } from '../client/city/architecture'
type Outline = Parameters<typeof streetPlan>[0][number]
const point = (x: number, z: number) => coordinates({ x, z })
function square(x: number, z: number, width: number, level = 0): Outline {
  const ring = [
    point(x, z),
    point(x, z + width),
    point(x + width, z + width),
    point(x + width, z),
    point(x, z),
  ]
  return {
    layer: { id: 'flat-buildings' },
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: { render_height: 9.5, render_min_height: level },
  }
}
function run(features: Outline[]) {
  const generator = streetPlan(
    features,
    origin,
    [
      [0, 0],
      [0, 4],
      [0, 8],
    ],
    3.3,
  )
  for (;;) {
    const value = generator.next()
    if (value.done) return value.value
  }
}
describe('décor de rue issu du plan vectoriel libre', () => {
  test('conserve les contours en mètres et les hauteurs, sans double façade sur une limite de tuile', () => {
    const plot = square(-15.125, 7.375, 8)
    const { homes } = run([plot, structuredClone(plot), square(36, 120, 7), square(252, 12, 8)])
    expect(homes).toHaveLength(2)
    const { home, detail } = homes[0]
    expect(home[1]).toBe(9.5)
    expect(home[2]).toEqual([-15.125, 7.375, -15.125, 15.375, -7.125, 15.375, -7.125, 7.375])
    expect(architecture(home, seedAt(home[2][0], home[2][1]), false).wall).toMatch(/^#[a-f0-9]{6}$/)
    expect(detail).toBeTrue()
    expect(homes[1].detail).toBeFalse()
  })
  test('ne met ni façade sur la voie, ni étage suspendu, ni route souterraine au sol', () => {
    const road: Outline = {
      layer: { id: 'main' },
      properties: {},
      geometry: { type: 'LineString', coordinates: [point(0, 0), point(0, 12)] },
    }
    const park = { ...square(42, 22, 18), layer: { id: 'park' } }
    const { homes, land } = run([
      square(-10, -10, 20),
      square(2, 5, 8),
      square(18, 2, 6, 9),
      park,
      road,
      { ...road, properties: { brunnel: 'tunnel' } },
    ])
    expect(homes).toHaveLength(0)
    expect(land.map((f) => f[0])).toEqual(['green', 'avenue'])
  })
  test('garde le faisceau des voies et le sol de la gare distincts des routes et des parcs', () => {
    const rail: Outline = {
      layer: { id: 'rail' },
      properties: { class: 'rail' },
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [point(5, 20), point(5, 142)],
          [point(10, 20), point(10, 142)],
        ],
      },
    }
    const yard = { ...square(-66, -165, 120), layer: { id: 'factories' } }
    const town = { ...square(30, 10, 90), layer: { id: 'city' } }
    const { land } = run([
      rail,
      structuredClone(rail),
      yard,
      town,
      { ...rail, properties: { brunnel: 'tunnel' } },
    ])
    expect(land.map(([kind]) => kind)).toEqual(['rail', 'rail', 'yard', 'plaza'])
  })
  test('un seul relevé par quartier et restitution des ressources à la fermeture', () => {
    const scene = new Scene()
    let paint: (() => void) | undefined
    let queries = 0,
      moves = 0,
      requests = 0
    const map = {
      getContainer: () => ({ clientWidth: 375, clientHeight: 720 }),
      on: (_key: string, f: () => void) => {
        paint = f
      },
      off: () => {
        paint = undefined
      },
      isMoving: () => false,
      areTilesLoaded: () => true,
      jumpTo: () => {
        moves++
      },
      triggerRepaint: () => paint?.(),
      queryRenderedFeatures: () => {
        queries++
        return [square(9, 8, 7), square(-23, 32, 8)]
      },
    } as unknown as GlMap
    const course = {
      centerline: (s: number) => move(origin, 0, s),
      vehicle: { kind: 'tram' },
    } as unknown as ServiceCourse
    const material = new MeshBasicMaterial()
    const town = streetBlocks(map, scene, course, material, () => {
      requests++
    })
    function frame(s: number, hidden = false) {
      town.move(course.centerline(s), s, 375, 720, hidden)
    }
    for (let i = 0; i < 42; i++) frame(i)
    expect(moves).toBe(1)
    expect(queries).toBe(1)
    expect(requests).toBeGreaterThan(0)
    expect(scene.children).toHaveLength(1)
    let freed = 0
    scene.traverse((child) => {
      if (child instanceof Mesh) {
        expect(child.geometry.boundingSphere.radius).toBeGreaterThan(0)
        child.geometry.addEventListener('dispose', () => {
          freed++
        })
      }
    })
    frame(211, true)
    expect(moves).toBe(1)
    expect(scene.children[0].visible).toBe(false)
    frame(211)
    expect(queries).toBe(2)
    town.dispose()
    expect(freed).toBeGreaterThan(0)
    expect(paint).toBeUndefined()
    expect(scene.children).toHaveLength(0)
    material.dispose()
  })
})
