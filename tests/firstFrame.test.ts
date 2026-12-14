import { describe, expect, test } from 'bun:test'
import type { Map as GlMap } from 'maplibre-gl'
import { firstFrame, watchBasemap } from '../client/map/firstFrame'

function deadlines(kind: Parameters<typeof watchBasemap>[0]) {
  const timers = new Map<number, () => void>()
  const delays: number[] = []
  let failures = 0
  const control = watchBasemap(kind, () => failures++, {
    setTimeout(fn, delay) {
      if (typeof fn !== 'function') throw Error('Expected callback')
      const id = delays.push(delay ?? 0)
      timers.set(id, () => fn())
      return id
    },
    clearTimeout(id) {
      if (id !== undefined) timers.delete(id)
    },
  })
  return {
    ...control,
    delays,
    expire() {
      for (const fn of timers.values()) fn()
      timers.clear()
      return failures
    },
  }
}

describe('Délai du fond de carte', () => {
  test('un chargement lent progresse sans relancer indéfiniment le délai de secours', () => {
    const map = deadlines('standard')
    map.progress('style')
    map.progress('style')
    map.progress('tile')
    map.progress('style')
    map.progress('tile')
    expect(map.delays).toEqual([10000, 12000, 16000])
    expect(map.expire()).toBe(1)
    map.progress('tile')
    expect(map.expire()).toBe(1)
  })

  test('une carte masquée ne bascule pas au plan de secours pendant le choix du trajet', () => {
    const map = deadlines('standard')
    map.pause(true)
    map.progress('tile')
    expect(map.expire()).toBe(0)
    map.pause(false)
    expect(map.delays).toEqual([10000, 16000])
    expect(map.expire()).toBe(1)
    map.pause(true)
    map.pause(false)
    expect(map.expire()).toBe(1)
    const ready = deadlines('open')
    ready.pause(true)
    ready.stop()
    ready.pause(false)
    expect(ready.expire()).toBe(0)
  })

  test('une carte prête ou arrêtée ne peut plus basculer au plan de secours', () => {
    const map = deadlines('standard')
    map.progress('style')
    map.stop()
    map.progress('tile')
    expect(map.expire()).toBe(0)
    expect(deadlines('standard').expire()).toBe(1)
  })

  test('un démarrage Android lent reste borné à chaque étape', () => {
    const map = deadlines('slow')
    map.progress('style')
    map.progress('tile')
    map.progress('tile')
    expect(map.delays).toEqual([30000, 36000, 48000])
    expect(map.expire()).toBe(1)
  })

  test('le plan local conserve ses délais et fonctionne complètement hors connexion', () => {
    const open = deadlines('open')
    open.progress('style')
    expect(open.delays).toEqual([5500])
    expect(open.expire()).toBe(1)
    const saved = deadlines('saved')
    saved.progress('tile')
    expect(saved.expire()).toBe(0)
  })
})

function stage() {
  const document = Object.assign(new EventTarget(), { hidden: false })
  const listeners = new Map<string, () => void>()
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
    on: (event: string, fn: () => void) => listeners.set(event, fn),
    off: (event: string) => listeners.delete(event),
    loaded: () => scene.tiles,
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
  const idle = () => listeners.get('idle')?.()
  const render = () => listeners.get('render')?.()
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
  return { scene, frames, listeners, idle, render, paint, visibility, ready, stop }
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
  test('un téléphone peut terminer le rendu local sans émettre idle', () => {
    const { scene, ready, render, paint, listeners } = stage()
    ready()
    scene.overlays = false
    render()
    paint()
    scene.overlays = true
    scene.tiles = false
    render()
    paint()
    expect(scene.opened).toBe(0)
    ready()
    render()
    expect(scene.opened).toBe(0)
    paint()
    expect(scene.opened).toBe(1)
    expect(listeners.size).toBe(0)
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
