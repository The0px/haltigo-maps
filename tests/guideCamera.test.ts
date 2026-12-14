import { describe, expect, test } from 'bun:test'
import type { Map as GlMap } from 'maplibre-gl'
import { borrowMap } from '../client/map/guideCamera'
import { guiding } from '../client/map/standard'

function scene() {
  const start = {
    pitch: 31,
    zoom: 13.6,
    bearing: 27,
    center: [4.355, 50.84],
    padding: { left: 321, right: 22, top: 61, bottom: 29 },
  }
  const state = { ...start, maxPitch: 70, maxZoom: 21.3, stops: 0, resizes: 0, tag: false }
  const visibility = new Map([
    ['journey', 'visible'],
    ['rails', 'none'],
    ['buildings', 'none'],
    ['water', 'visible'],
    ['labels', 'visible'],
  ])
  const host = {
    isConnected: true,
    append() {
      container.parentElement = host
    },
  }
  const stage = {
    isConnected: true,
    append() {
      container.parentElement = stage
    },
  }
  const container = {
    parentElement: host,
    hasAttribute: () => state.tag,
    setAttribute() {
      state.tag = true
    },
    removeAttribute() {
      state.tag = false
    },
  }
  const api = {
    getContainer: () => container,
    getCanvas: () => ({ isConnected: true }),
    getLayer: (id: string) => visibility.has(id),
    getStyle: () => ({
      layers: [
        { id: 'water', type: 'fill' },
        { id: 'labels', type: 'symbol' },
      ],
    }),
    getLayoutProperty: (id: string) => visibility.get(id),
    setLayoutProperty: (id: string, _key: string, value: string) => visibility.set(id, value),
    getZoom: () => state.zoom,
    getPitch: () => state.pitch,
    getCenter: () => state.center,
    getBearing: () => state.bearing,
    getPadding: () => state.padding,
    getMaxPitch: () => state.maxPitch,
    getMaxZoom: () => state.maxZoom,
    setMaxPitch: (v: number) => (state.maxPitch = v),
    setMaxZoom: (v: number) => (state.maxZoom = v),
    setPadding: (v: typeof start.padding) => (state.padding = v),
    stop: () => state.stops++,
    resize: () => state.resizes++,
    calculateCameraOptionsFromCameraLngLatAltRotation: (
      center: number[],
      _altitude: number,
      bearing: number,
      pitch: number,
    ) => ({ center, bearing, pitch, zoom: 23 }),
    jumpTo: (v: object) => Object.assign(state, v),
  }
  const map = api as unknown as GlMap
  return { state, host, stage: stage as unknown as HTMLElement, container, map, start, visibility, api }
}
describe('passage de la carte au guidage et retour', () => {
  test('une seule carte, mêmes calques, cadrage et marges après plusieurs passages', () => {
    const { map, state, visibility, host, stage, start, container } = scene()
    const layers = [...visibility]
    for (let i = 0; i < 3; i++) {
      const view = borrowMap(map, stage)
      expect(guiding(map)).toBe(true)
      expect(visibility.get('buildings')).toBe('visible')
      expect(visibility.get('journey')).toBe('none')
      expect(visibility.get('labels')).toBe('none')
      expect(visibility.get('water')).toBe('visible')
      expect(state.padding.left).toBe(0)
      expect(() => borrowMap(map, stage)).toThrow()
      view.aim({ point: [4.42, 50.41], altitude: 2.1, heading: 260, pitch: 81 })
      expect(state.bearing).toBe(260)
      expect(container.parentElement as unknown).toBe(stage)
      view.restore()
      view.restore()
      expect(guiding(map)).toBe(false)
      expect(container.parentElement).toBe(host)
      expect([...visibility]).toEqual(layers)
      expect(state).toMatchObject({ ...start, maxPitch: 70, maxZoom: 21.3, resizes: i + 1 })
    }
  })
  test('une initialisation interrompue rend la carte et les calques immédiatement', () => {
    const { api, map, stage, state, start, host, container, visibility } = scene()
    const layers = [...visibility]
    api.getStyle = () => {
      throw Error('style reset')
    }
    expect(() => borrowMap(map, stage)).toThrow()
    expect(guiding(map)).toBe(false)
    expect(container.parentElement).toBe(host)
    expect([...visibility]).toEqual(layers)
    expect(state).toMatchObject(start)
  })
})
