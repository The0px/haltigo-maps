import { describe, expect, test } from 'bun:test'
import { Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { bounds, clipCamera, fitDepth, includeTram, tramRegion } from '../client/map/surface'
import { renderLoop, renderScale, RenderQuality, watchContext } from '../client/render'
import { needsRecentering, safeArea } from '../client/map/viewport'
import { mobileWalkBudget } from '../client/walk/world'
import { terrainGeometry } from '../client/cab/landscape'

function screen(refresh = 120) {
  let time = 0,
    seq = 0
  const frames = new Map<number, FrameRequestCallback>()
  const document = { hidden: false }
  const host = {
    document,
    performance: { now: () => time },
    requestAnimationFrame(fn: FrameRequestCallback) {
      frames.set(++seq, fn)
      return seq
    },
    cancelAnimationFrame(id: number) {
      frames.delete(id)
    },
  } as unknown as Parameters<typeof renderLoop>[1]
  function step(n: number, jitter = 0) {
    for (let i = 0; i < n; i++) {
      time += 1000 / refresh
      const pending = [...frames.values()]
      frames.clear()
      for (const paint of pending) paint(time + ((i % 3) - 1) * jitter)
    }
  }
  return {
    host,
    document,
    step,
    stall: (ms: number) => {
      time += ms
    },
    pending: () => frames.size,
  }
}

describe('Consommation du rendu 3D', () => {
  test('une interruption graphique suspend le rendu puis le réveille une fois sans perdre la vue', () => {
    const clock = screen(60)
    const canvas = new EventTarget()
    let frames = 0
    const changes: boolean[] = []
    const loop = renderLoop(() => {
      frames++
      return true
    }, clock.host)
    const stop = watchContext(canvas, (lost) => {
      changes.push(lost)
      if (lost) loop.cancel()
      else loop.request()
    })
    const lose = () => canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    const resume = () => canvas.dispatchEvent(new Event('webglcontextrestored'))
    loop.request()
    clock.step(2)
    expect(lose()).toBe(false)
    expect(lose()).toBe(false)
    clock.step(30)
    expect(frames).toBe(2)
    resume()
    resume()
    expect(clock.pending()).toBe(1)
    clock.step(1)
    expect(frames).toBe(3)
    lose()
    stop()
    resume()
    expect(changes).toEqual([true, false, true])
    expect(clock.pending()).toBe(0)
    expect(lose()).toBe(true)
  })
  test('carte et cabine visent 60 images par seconde sur écran 60, 90, 120 et 144 Hz', () => {
    for (const hz of [60, 90, 120, 144]) {
      const clock = screen(hz)
      let count = 0
      const loop = renderLoop(() => {
        count++
        return true
      }, clock.host)
      loop.request()
      loop.request()
      expect(clock.pending()).toBe(1)
      clock.step(hz)
      expect(count).toBe(60)
      loop.cancel()
      expect(clock.pending()).toBe(0)
      clock.step(hz)
      expect(count).toBe(60)
    }
  })
  test('une horloge irrégulière ne double pas les dessins après un blocage', () => {
    const clock = screen(120)
    const stamps: number[] = []
    const loop = renderLoop((time) => {
      stamps.push(time)
      return true
    }, clock.host)
    loop.request()
    clock.step(240, 1.3)
    expect(stamps).toHaveLength(120)
    clock.stall(650)
    clock.step(120, 1.3)
    expect(stamps).toHaveLength(180)
    expect(stamps.every((n, i) => !i || n - stamps[i - 1] > 14)).toBe(true)
    loop.flush()
    loop.request()
    expect(clock.pending()).toBe(1)
    loop.cancel()
    expect(clock.pending()).toBe(0)
  })
  test('la cadence suit une dalle à 119,88 Hz sans dérive au fil des minutes', () => {
    const clock = screen(119.88)
    let count = 0,
      last = 0,
      longest = 0
    const loop = renderLoop((time) => {
      count++
      longest = Math.max(longest, time - last)
      last = time
      return true
    }, clock.host)
    loop.request()
    clock.step(14386, 0.9)
    loop.cancel()
    expect(count).toBe(7193)
    expect(longest).toBeLessThan(19)
  })
  test('le rendu s’endort à quai et en arrière-plan, une interaction réveille un seul dessin', () => {
    const clock = screen()
    let count = 0
    const loop = renderLoop(() => {
      count++
      return count < 2
    }, clock.host)
    loop.request()
    clock.step(1)
    expect(count).toBe(1)
    clock.document.hidden = true
    clock.step(120)
    loop.request()
    loop.flush()
    expect(clock.pending()).toBe(0)
    expect(count).toBe(1)
    clock.document.hidden = false
    loop.request()
    loop.flush()
    clock.step(120)
    expect(count).toBe(2)
    expect(clock.pending()).toBe(0)
  })
  test('seul un ralentissement durable réduit la densité de la 3D qui remonte progressivement', () => {
    const budget = new RenderQuality()
    let time = 0
    const frames = (n: number, fps: number) => {
      let value = 0
      for (let i = 0; i < n; i++) value = budget.sample((time += 1000 / fps))
      return value
    }
    expect(frames(100, 1)).toBe(1)
    expect(frames(40, 30)).toBe(1)
    time += 20000
    expect(frames(65, 30)).toBe(0.875)
    expect(frames(200, 60)).toBe(0.875)
    expect(frames(700, 60)).toBe(1)
    expect(frames(410, 25)).toBe(0.5)
    expect(renderScale(390, 590, 3, 0.5)).toBe(1)
    expect(renderScale(1280, 720, 1, 0.5)).toBe(1)
  })
  test('des images à 200 ms pendant un mouvement déclenchent le réglage sans confondre une pause', () => {
    const clock = screen(5)
    let active = true
    const values: number[] = []
    const loop = renderLoop((_, quality) => {
      values.push(quality)
      return active
    }, clock.host)
    loop.request()
    clock.step(9)
    expect(values.slice(0, 4)).toEqual([1, 1, 1, 1])
    expect(values[4]).toBe(0.75)
    expect(values[8]).toBe(0.5)
    loop.cancel()
    active = false
    for (const rate of [5, 10, 30]) {
      const paused = screen(rate)
      const idle = renderLoop((_, quality) => {
        expect(quality).toBe(1)
        return active
      }, paused.host)
      for (let n = 0; n < 3 * rate; n++) {
        idle.request()
        paused.step(1)
        expect(paused.pending()).toBe(0)
      }
    }
  })

  test('le budget tactile réduit le nombre de pixels et allège seulement le relief lointain', () => {
    for (const [w, h] of [
      [390, 844],
      [900, 390],
      [430, 932],
      [1280, 920],
    ]) {
      const scale = renderScale(w, h, 3, 1, mobileWalkBudget)
      expect(scale).toBeLessThanOrEqual(1.5)
      expect(scale * scale * w * h).toBeLessThanOrEqual(780001)
      expect(renderScale(w, h, 3, 0.5, mobileWalkBudget)).toBeLessThan(scale)
    }
    const full = terrainGeometry(265, 180)
    const compact = terrainGeometry(265, 180, true)
    try {
      full.computeBoundingBox()
      compact.computeBoundingBox()
      for (const edge of ['min', 'max'] as const) {
        expect(compact.boundingBox![edge].x).toBe(full.boundingBox![edge].x)
        expect(compact.boundingBox![edge].z).toBe(full.boundingBox![edge].z)
      }
      expect(compact.index!.count).toBeLessThan(full.index!.count * 0.3)
      expect(compact.index!.array.every((n) => n < compact.attributes.position.count)).toBe(true)
    } finally {
      compact.dispose()
      full.dispose()
    }
  })

  test('la résolution du calque reste bornée sur écrans à haute densité', () => {
    expect(renderScale(390, 590, 4)).toBe(2)
    expect(renderScale(1280, 720, 1)).toBe(1)
    const w = 3840,
      h = 2160
    expect(renderScale(w, h, 3) ** 2 * w * h).toBeCloseTo(2300000, 1)
  })
  test('le recadrage 3D conserve la projection de la carte, même inclinée', () => {
    const w = 1280,
      h = 720
    const camera = new PerspectiveCamera(65, w / h, 0.1, 1000)
    camera.position.set(0, -180, 90)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const full = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse)
    const area = bounds()
    for (const x of [-55, 10]) includeTram(area, full, w, h, x, 20, 1.5)
    const region = tramRegion(w, h, area)
    expect(region.width * region.height).toBeLessThan(w * h * 0.4)
    const cropped = clipCamera(new Matrix4(), full, w, h, region)
    for (const x of [-79, -55, -31, -14, 10, 34])
      for (const y of [-4, 44])
        for (const z of [0, 9.6]) {
          const p = new Vector3(x, y, z)
          const before = p.clone().applyMatrix4(full)
          const after = p.applyMatrix4(cropped)
          expect(Math.abs(after.x)).toBeLessThanOrEqual(1)
          expect(Math.abs(after.y)).toBeLessThanOrEqual(1)
          expect(region.x + ((1 + after.x) * region.width) / 2).toBeCloseTo(((1 + before.x) * w) / 2, 6)
          expect(region.y + ((1 - after.y) * region.height) / 2).toBeCloseTo(((1 - before.y) * h) / 2, 6)
          expect(after.z).toBeCloseTo(before.z, 7)
        }
  })
  test('le calque garde ses marges sans réallocation et se vide hors champ', () => {
    const area = { left: 104, right: 201, top: 51, bottom: 130 }
    const a = tramRegion(800, 600, area)
    expect(tramRegion(800, 600, { ...area, right: 205 }, a)).toBe(a)
    expect(tramRegion(800, 600, area, { x: 0, y: 0, width: 800, height: 600 })).toEqual(a)
    expect(tramRegion(800, 600, bounds(), a).width).toBe(0)
    expect(tramRegion(800, 600, { ...area, left: 805, right: 940 }, a).height).toBe(0)
    const edge = bounds()
    const perspective = new PerspectiveCamera().projectionMatrix
    expect(includeTram(edge, perspective, 800, 600, 0, 0, 1)).toBe(false)
    perspective.multiply(new Matrix4().makeTranslation(0, 0, -2))
    expect(includeTram(edge, perspective, 800, 600, 0, 0, 1)).toBe(true)
    expect(tramRegion(800, 600, edge, a)).toEqual({ x: 0, y: 0, width: 800, height: 600 })
  })
  test('les rames hors champ ne modifient pas le calque sauf si leur trajet rejoint l’écran', () => {
    const area = bounds()
    const camera = new Matrix4().makeScale(0.01, 0.01, 0.01)
    expect(includeTram(area, camera, 800, 600, 135, 0, 1)).toBe(false)
    expect(includeTram(area, camera, 800, 600, -145, 0, 1)).toBe(false)
    expect(area).toEqual(bounds())
    expect(includeTram(area, camera, 800, 600, 135, 0, 1, 25)).toBe(true)
    const region = tramRegion(800, 600, area)
    expect(region.width).toBeGreaterThan(0)
    expect(region.x + region.width).toBe(800)
  })
  test('la caméra suit la rame sans déplacer le fond pour un changement minime', () => {
    const area = safeArea({ clientWidth: 390, clientHeight: 550 }, { screen: 'map', onboard: true })
    const center = { x: 195, y: 257 }
    const shifted = (x: number, y: number) =>
      needsRecentering({ x: center.x + x, y: center.y + y }, center, 390, 550, area)
    expect(shifted(18, 12)).toBe(false)
    expect(shifted(0, 0)).toBe(false)
    expect(shifted(-60, 20)).toBe(true)
    expect(shifted(0, -71)).toBe(true)
  })
})

test('le rendu des vitres utilise la profondeur disponible sans déplacer le toit ni les roues', () => {
  const projection = new Matrix4().makePerspective(-1.6, 1.6, 1, -1, 1, 1e6)
  const map = projection.multiply(new Matrix4().makeTranslation(0, 0, -5000))
  const visible = bounds()
  expect(includeTram(visible, map, 1200, 750, 250, 100, 6, 320, 77)).toBeTrue()
  const fleet = map.clone()
  fitDepth(fleet, visible)
  for (const height of [0, 0.02, 39, 77]) {
    const point = new Vector3(250, 100, height)
    const a = point.clone().applyMatrix4(map)
    const b = point.clone().applyMatrix4(fleet)
    expect(a.x).toBe(b.x)
    expect(a.y).toBe(b.y)
    expect(Math.abs(b.z)).toBeLessThan(1)
  }
  const span = (m: Matrix4) =>
    new Vector3(250, 100, 0).applyMatrix4(m).z - new Vector3(250, 100, 0.02).applyMatrix4(m).z
  expect(span(fleet)).toBeGreaterThan(100 * span(map))
})
