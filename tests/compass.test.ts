import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { move, turnAngle } from '../shared/geo'
import { walkCourse } from '../shared/walking'
import {
  WalkBearing,
  compassMotion,
  pathAlignment,
  phoneHeading,
  watchCompass,
  type CompassReading,
} from '../client/walk/compass'
import { CompassGuide } from '../client/walk/CompassControls'
import { sampleMotion, stopped } from '../client/walk/course'
import { WalkMap } from '../client/walk/WalkMap'

const sample = (alpha: number, beta = 0, gamma = 0) => ({ absolute: true, alpha, beta, gamma })

describe('Cap de la marche à pied', () => {
  test('le nord, l’est, le sud et l’ouest restent cohérents à plat et téléphone relevé', () => {
    for (const azimuth of [0, 35, 90, 180, 270, 359]) {
      for (const pitch of [0, 20, 45, 70, 89.99, 90, 100]) {
        const heading = phoneHeading(sample((360 - azimuth) % 360, pitch), 0)!
        expect(turnAngle(heading, azimuth)).toBeCloseTo(0, 5)
      }
    }
    expect(phoneHeading(sample(90, 90, 45), 0)).toBeCloseTo(225)
    expect(phoneHeading(sample(0, -50), 0)).toBeCloseTo(0)
    expect(phoneHeading(sample(0, -90), 0)).toBeUndefined()
    expect(phoneHeading(sample(0, 178), 0)).toBeUndefined()
  })

  test('tenir le téléphone en paysage à droite ou à gauche ne décale pas la rue', () => {
    for (const azimuth of [0, 90, 117, 184, 275]) {
      for (const tilt of [0, 30, 60, 89.9]) {
        for (const side of [-1, 1]) {
          const screen = side > 0 ? 90 : 270
          const data = sample((screen - azimuth + 360) % 360, 0, -side * tilt)
          expect(turnAngle(phoneHeading(data, screen)!, azimuth)).toBeCloseTo(0, 5)
        }
      }
    }
    expect(phoneHeading(sample(180), 180)).toBeCloseTo(0)
  })

  test('un angle relatif, une valeur vide ou un cap imprécis ne peuvent pas servir de nord', () => {
    expect(phoneHeading({ ...sample(305), absolute: false }, 0)).toBeUndefined()
    for (const key of ['alpha', 'beta', 'gamma'])
      for (const value of [null, Infinity, NaN])
        expect(phoneHeading({ ...sample(0), [key]: value }, 0)).toBeUndefined()
    const ios = { ...sample(10), absolute: false, webkitCompassHeading: 294, webkitCompassAccuracy: 5 }
    expect(phoneHeading(ios, 0)).toBe(294)
    expect(phoneHeading(ios, 90)).toBe(24)
    expect(phoneHeading({ ...ios, webkitCompassHeading: 0 }, 0)).toBe(0)
    for (const value of [-1, 50, NaN])
      expect(phoneHeading({ ...ios, webkitCompassAccuracy: value }, 0)).toBeUndefined()
  })

  test('la caméra traverse le nord par le plus court chemin et ignore le tremblement', () => {
    const start = compassMotion(undefined, 359, 0, false)
    expect(compassMotion(start, 0, 5, false)).toBe(start)
    const next = compassMotion(start, 1, 50, false)
    expect(next.to).toBe(361)
    expect(sampleMotion(next, 50 + next.ms / 2)).toBeCloseTo(360)
    const back = compassMotion(next, 350, 60, false)
    expect(back.from).toBeCloseTo(sampleMotion(next, 60))
    expect(back.to).toBeCloseTo(350)
    expect(compassMotion(back, 200, 110, true).ms).toBe(0)
  })

  test('la flèche donne le sens du chemin par rapport au téléphone, sans osciller au seuil', () => {
    expect(pathAlignment(turnAngle(350, 26))).toBe('right')
    expect(pathAlignment(turnAngle(26, 350))).toBe('left')
    expect(pathAlignment(turnAngle(180, 0))).toBe('behind')
    expect(pathAlignment(turnAngle(0, 359))).toBe('ahead')
    expect(pathAlignment(19, 'ahead')).toBe('ahead')
    expect(pathAlignment(19, 'right')).toBe('right')
    expect(pathAlignment(-149, 'behind')).toBe('behind')
    expect(pathAlignment(-149, 'left')).toBe('left')
  })
})

describe('Orientation du guidage à pied', () => {
  test('la vue, le plan et les flèches partagent le cap du même dessin, même en passant le nord', () => {
    const start = stopped(359)
    const bearing = new WalkBearing(start)
    const map: number[] = [],
      arrows: number[] = []
    let frames = 0
    const detachMap = bearing.listen((angle) => map.push(angle))
    const detachArrows = bearing.listen((angle) => arrows.push(angle))
    const detachView = bearing.wake(() => frames++)
    const move = compassMotion(start, 5, 0, false)
    bearing.move(move)
    expect(map).toEqual([359])
    expect(frames).toBe(2)
    expect(bearing.advance(move.ms / 2)).toBe(true)
    expect(bearing.angle).toBeCloseTo(362)
    expect(bearing.advance(move.ms)).toBe(false)
    expect(bearing.angle).toBe(365)
    bearing.advance(200)
    expect(map).toEqual([359, 362, 365])
    expect(arrows).toEqual(map)
    detachMap()
    detachView()
    bearing.move(stopped(270))
    expect(frames).toBe(2)
    const detachPlan = bearing.wake(() => frames++)
    expect(frames).toBe(3)
    expect(bearing.advance(300)).toBe(false)
    expect(arrows.at(-1)).toBe(270)
    expect(map.at(-1)).toBe(365)
    detachPlan()
    detachArrows()
  })

  test('le plan suit le téléphone, la vue d’ensemble garde le nord et le trajet reste le même', () => {
    const start: [number, number] = [4.444609, 50.411324]
    const end = move(start, 0, 100)
    const course = walkCourse({
      path: [start, end],
      duration: 80,
      distance: 100,
      steps: [
        { type: 'depart', coord: start, name: '', distance: 100 },
        { type: 'arrive', coord: end, name: '', distance: 0 },
      ],
    })
    const map = (overview: boolean, compass?: number, following = false) =>
      renderToStaticMarkup(
        createElement(WalkMap, {
          course,
          offset: 25,
          located: true,
          overview,
          compass: compass == null ? undefined : new WalkBearing(stopped(compass)),
          following,
        }),
      )
    const route = map(false)
    expect(route).toContain('rotate(0deg)')
    expect(route).toContain('width="352" height="352"')
    expect(map(false, 90, true)).toContain('width="1364" height="1364"')
    const overview = map(true, 90)
    expect(overview).not.toContain('<canvas')
    expect(overview).not.toContain('rotate(-90deg)')
    expect(overview).toContain('walking-upright')
    for (const following of [false, true]) {
      const oriented = map(false, 90, following)
      expect(oriented).toContain('rotate(-90deg)')
      expect(oriented).toContain('walking-rotor')
      expect(oriented.match(/<polyline points="[^"]+"/g)).toEqual(
        route.match(/<polyline points="[^"]+"/g),
      )
    }
  })

  test('la consigne indique où tourner et distingue l’entrée de la vue libre', () => {
    const guide = (route: number, entrance = false, free = false) =>
      renderToStaticMarkup(
        createElement(CompassGuide, {
          compass: {
            visible: true,
            status: 'active',
            pressed: true,
            bearing: new WalkBearing(stopped(90)),
            toggle: () => undefined,
          },
          route,
          free,
          entrance,
        }),
      )
    expect(guide(0)).toContain('Chemin à gauche')
    expect(guide(180)).toContain('Chemin à droite')
    expect(guide(270)).toContain('Chemin derrière toi')
    expect(guide(90, true)).toContain('Entrée devant toi')
    expect(guide(90, true, true)).toContain('Vue libre')
  })
})

function compassPhone() {
  let time = 0
  let next = 0
  const timers = new Map<number, { callback: () => void; due: number; repeat: number }>()
  const schedule = (callback: () => void, delay: number, repeat = 0) => {
    timers.set(++next, { callback, due: time + delay, repeat })
    return next
  }
  const doc = Object.assign(new EventTarget(), { hidden: false })
  const orientation = Object.assign(new EventTarget(), { angle: 0 })
  const host = Object.assign(new EventTarget(), {
    document: doc,
    screen: { orientation },
    setTimeout: schedule,
    setInterval: (cb: () => void, delay: number) => schedule(cb, delay, delay),
    clearTimeout: (id: number) => timers.delete(id),
    clearInterval: (id: number) => timers.delete(id),
  })
  const log: CompassReading[] = []
  const close = watchCompass(
    (r) => log.push(r),
    false,
    host as unknown as Parameters<typeof watchCompass>[2],
    () => time,
  )
  return {
    close,
    log,
    timers,
    last: () => log.at(-1)!,
    event(values: object, type = 'deviceorientationabsolute') {
      host.dispatchEvent(Object.assign(new Event(type), values))
    },
    rotate(angle: number) {
      orientation.angle = angle
      orientation.dispatchEvent(new Event('change'))
    },
    hide(hidden: boolean) {
      doc.hidden = hidden
      doc.dispatchEvent(new Event('visibilitychange'))
    },
    advance(ms: number) {
      const end = time + ms
      for (;;) {
        const pending = [...timers.entries()].sort((a, b) => a[1].due - b[1].due)[0]
        if (!pending || pending[1].due > end) break
        const [id, timer] = pending
        time = timer.due
        if (timer.repeat) timer.due += timer.repeat
        else timers.delete(id)
        timer.callback()
      }
      time = end
    },
  }
}

describe('Cycle de vie de la boussole', () => {
  test('le dernier cap est conservé sans rafraîchir la carte pour chaque mesure', () => {
    const phone = compassPhone()
    phone.event(sample(90))
    expect(phone.last().motion?.to).toBe(270)
    for (let i = 0; i < 100; i++) {
      phone.advance(1)
      phone.event(sample(90 + 2 * i))
    }
    phone.advance(70)
    expect(phone.log.length).toBeLessThanOrEqual(5)
    expect(phone.last().motion?.to).toBeCloseTo(72)
    const count = phone.log.length
    for (let i = 0; i < 100; i++) {
      phone.advance(20)
      phone.event(sample(288 + Math.sin(i)))
    }
    expect(phone.log.length).toBe(count)
    phone.rotate(90)
    expect(phone.last().motion?.to).toBeCloseTo(162 - Math.sin(99))
    phone.close()
  })

  test('un cap relatif concurrent est ignoré et un cap perdu ne reste pas figé à l’écran', () => {
    const phone = compassPhone()
    phone.event(sample(270))
    phone.event({ ...sample(65), absolute: false }, 'deviceorientation')
    phone.advance(1000)
    expect(phone.last().motion?.to).toBe(90)
    phone.advance(7100)
    expect(phone.last()).toEqual({ status: 'unavailable' })
    phone.event(sample(180), 'deviceorientation')
    expect(phone.last().motion?.to).toBe(180)
    phone.advance(100)
    phone.event({ ...sample(0), alpha: null })
    phone.advance(201)
    expect(phone.last()).toEqual({ status: 'weak' })
    phone.event(sample(0))
    expect(phone.last().motion?.to).toBe(0)
    phone.close()
  })

  test('une mesure invalide isolée ne fait pas pivoter la vue et une perte prolongée libère le cap', () => {
    const phone = compassPhone()
    phone.event(sample(90))
    phone.advance(75)
    phone.event({ ...sample(0), gamma: null })
    phone.advance(80)
    phone.event(sample(88))
    phone.advance(210)
    expect(phone.log.map((r) => r.status)).toEqual(['waiting', 'active', 'active'])
    expect(phone.last().motion?.to).toBe(272)
    for (let i = 0; i < 6; i++) {
      phone.event(sample(0, 180))
      phone.advance(40)
    }
    expect(phone.last().status).toBe('weak')
    phone.event(sample(145))
    expect(phone.last().motion?.to).toBe(215)
    phone.advance(40)
    phone.event(sample(0, 180))
    phone.hide(true)
    expect(phone.timers.size).toBe(0)
    phone.advance(500)
    expect(phone.last().status).toBe('hidden')
    phone.close()
  })

  test('sans référence au nord le mode tracé reprend et la recherche s’arrête', () => {
    const phone = compassPhone()
    phone.event({ ...sample(180), absolute: false }, 'deviceorientation')
    expect(phone.last().status).toBe('waiting')
    phone.advance(5050)
    expect(phone.last().status).toBe('unavailable')
    expect(phone.timers.size).toBe(0)
    phone.close()
  })

  test('mettre en veille ou quitter libère le cap, les écouteurs et la mesure en attente', () => {
    const phone = compassPhone()
    phone.event(sample(180))
    phone.event(sample(90))
    expect(phone.timers.size).toBe(2)
    phone.hide(true)
    expect(phone.timers.size).toBe(0)
    expect(phone.last().status).toBe('hidden')
    phone.event(sample(0))
    phone.advance(12_000)
    expect(phone.last().status).toBe('hidden')
    phone.hide(false)
    expect(phone.last().status).toBe('waiting')
    phone.event(sample(235))
    expect(phone.last().motion?.to).toBe(125)
    phone.event(sample(270))
    phone.close()
    const count = phone.log.length
    phone.event(sample(0))
    phone.event(sample(1), 'deviceorientation')
    phone.rotate(90)
    phone.hide(true)
    phone.hide(false)
    phone.advance(12_000)
    expect(phone.log.length).toBe(count)
    expect(phone.timers.size).toBe(0)
  })
})
