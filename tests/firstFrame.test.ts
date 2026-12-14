import { describe, expect, test } from 'bun:test'
import type { Map as GlMap } from 'maplibre-gl'
import { firstFrame } from '../client/map/firstFrame'

function stage() {
  const document = Object.assign(new EventTarget(), { hidden: false })
  const listeners = new Set<() => void>()
  const frames = new Map<number, FrameRequestCallback>()
  let count = 0
  const scene = {
    paints: 0,
    opened: 0,
    moving: false,
    tiles: false,
    overlays: false,
    sources: new Set<string>(),
    loaded: new Set<string>(),
  }
  const map = {
    on: (_: string, fn: () => void) => listeners.add(fn),
    off: (_: string, fn: () => void) => listeners.delete(fn),
    getSource: (id: string) => scene.sources.has(id),
    isSourceLoaded: (id: string) => {
      if (!scene.sources.has(id)) throw Error('Missing source')
      return scene.loaded.has(id)
    },
    areTilesLoaded: () => scene.tiles,
    isMoving: () => scene.moving,
    triggerRepaint: () => scene.paints++,
  } as unknown as GlMap
  const stop = firstFrame(
    map,
    () => scene.overlays,
    () => scene.opened++,
    {
      document: document as unknown as Document,
      requestAnimationFrame: (fn) => {
        frames.set(++count, fn)
        return count
      },
      cancelAnimationFrame: (id) => frames.delete(id),
    },
  )
  const idle = () => listeners.forEach((fn) => fn())
  const paint = () => {
    const pending = [...frames.values()]
    frames.clear()
    for (const fn of pending) fn(0)
  }
  const visibility = (hidden: boolean) => {
    document.hidden = hidden
    document.dispatchEvent(new Event('visibilitychange'))
  }
  function ready() {
    scene.sources.add('base').add('rails')
    scene.loaded.add('base').add('rails')
    scene.tiles = scene.overlays = true
  }
  return { scene, frames, listeners, idle, paint, visibility, ready, stop }
}

describe('Première image de la carte', () => {
  test('le style, le réseau ou une seule tuile ne suffisent pas', () => {
    const { scene, frames, listeners, idle, paint } = stage()
    expect(scene.paints).toBe(1)
    for (const step of [
      () => scene.sources.add('base').add('rails'),
      () => scene.loaded.add('base'),
      () => scene.loaded.add('rails'),
      () => (scene.tiles = true),
    ]) {
      idle()
      paint()
      step()
      expect(scene.opened).toBe(0)
    }
    idle()
    paint()
    expect(scene.opened).toBe(0)
    scene.overlays = true
    idle()
    idle()
    expect(frames.size).toBe(1)
    expect(scene.opened).toBe(0)
    paint()
    idle()
    paint()
    expect(scene.opened).toBe(1)
    expect(listeners.size).toBe(0)
  })

  test('revérifie les ressources et la visibilité au moment de composer les calques', () => {
    const { scene, ready, idle, paint, visibility } = stage()
    ready()
    idle()
    scene.moving = true
    paint()
    scene.moving = false
    idle()
    scene.sources.delete('rails')
    paint()
    ready()
    idle()
    visibility(true)
    paint()
    idle()
    paint()
    expect(scene.opened).toBe(0)
    visibility(false)
    expect(scene.paints).toBe(2)
    idle()
    paint()
    expect(scene.opened).toBe(1)
  })
  test('un départ anticipé annule les rappels même avec un rendu en attente', () => {
    const { scene, ready, idle, paint, visibility, stop, frames, listeners } = stage()
    ready()
    idle()
    stop()
    expect(frames.size + listeners.size).toBe(0)
    visibility(false)
    idle()
    paint()
    expect(scene.paints).toBe(1)
    expect(scene.opened).toBe(0)
  })
})
