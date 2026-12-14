import { describe, expect, test } from 'bun:test'
import { guardMapPinch } from '../client/gestures'
import { phoneView, sheetGesture } from '../client/mobile'
import { canFrame, safeArea, startZoom, type Layout } from '../client/map/viewport'

const home = { phone: true, picking: false, home: true, minimized: false, searching: false }

describe('Navigation sur téléphone', () => {
  test('un pincement commencé sur la carte reste sur la carte, le zoom de lecture reste disponible ailleurs', () => {
    function prevented(places: string[], cancelable = true, installed = false) {
      let prevented = false
      const touches = places.map((area) => ({
        target: { closest: (selector: string) => area === 'carte' && selector === '[data-map-surface]' },
      }))
      guardMapPinch(
        {
          touches,
          cancelable,
          preventDefault: () => {
            prevented = true
          },
        } as unknown as TouchEvent,
        installed,
      )
      return prevented
    }
    expect(prevented(['carte', 'carte'])).toBe(true)
    expect(prevented(['carte', 'fiche'])).toBe(true)
    expect(prevented(['fiche', 'carte'])).toBe(true)
    expect(prevented(['carte'])).toBe(false)
    expect(prevented(['horaires', 'horaires'])).toBe(false)
    expect(prevented(['réglages', 'fiche'])).toBe(false)
    expect(prevented(['carte', 'carte'], false)).toBe(false)
    for (const surface of ['réglages', 'horaires', 'dialogue', 'carte']) {
      expect(prevented([surface, surface], true, true)).toBe(true)
      expect(prevented([surface], true, true)).toBe(false)
      expect(prevented([surface, surface], false, true)).toBe(false)
    }
  })
  test('la carte reste disponible sous les raccourcis et les fiches disposent de tout l’écran', () => {
    expect(phoneView(home)).toBe('home')
    const journey = { ...home, home: false }
    expect(phoneView(journey)).toBe('panel')
    expect(phoneView({ ...journey, minimized: true })).toBe('map')
    expect(phoneView({ ...home, minimized: true })).toBe('map')
  })

  test('la recherche conserve l’écran entier jusqu’au choix d’un point sur la carte', () => {
    const search = { ...home, searching: true, minimized: true }
    expect(phoneView(search)).toBe('panel')
    expect(phoneView({ ...search, picking: true })).toBe('pick')
    expect(phoneView({ ...home, home: false, picking: true })).toBe('pick')
  })

  test('sur ordinateur les panneaux restent à côté de la carte', () => {
    for (const state of [
      home,
      { ...home, minimized: true },
      { ...home, home: false, searching: true },
      { ...home, picking: true },
    ])
      expect(phoneView({ ...state, phone: false })).toBe('desktop')
  })

  test('seul un geste vertical délibéré déplace la poignée', () => {
    expect(sheetGesture(0, 0)).toBeUndefined()
    expect(sheetGesture(0, 31)).toBeUndefined()
    expect(sheetGesture(1, -20)).toBeUndefined()
    expect(sheetGesture(-91, 37)).toBeUndefined()
    expect(sheetGesture(80, -45)).toBeUndefined()
    expect(sheetGesture(-11, 32)).toBe('lower')
    expect(sheetGesture(17, -75)).toBe('raise')
  })
})

describe('Cadrage du réseau', () => {
  const main: Layout = { screen: 'home', onboard: false }
  const ride: Layout = { screen: 'map', onboard: true }
  const frame = (clientWidth: number, clientHeight: number) => ({ clientWidth, clientHeight })

  test('les tailles transitoires conservent le dernier cadrage utilisable', () => {
    expect(canFrame(frame(1, 24))).toBe(false)
    expect(canFrame(frame(0, 0), 'desktop')).toBe(false)
    expect(canFrame(frame(390, 844), 'desktop')).toBe(false)
    expect(canFrame(frame(390, 844), 'home')).toBe(true)
    expect(canFrame(frame(980, 645), 'desktop')).toBe(true)
    expect(canFrame(frame(1160, 748), 'panel')).toBe(false)
    expect(canFrame(frame(394, 360), 'map')).toBe(true)
    expect(canFrame(frame(320, 95), 'pick')).toBe(false)
  })

  test('la hauteur de la carte tient déjà compte du panneau et de la barre système', () => {
    const portrait = frame(390, 647)
    const short = frame(390, 443)
    expect(safeArea(portrait, main)).toEqual(safeArea(short, main))
    const { left, right, top, bottom } = safeArea(short, main)
    expect(left + right).toBe(0)
    expect(short.clientHeight - top - bottom).toBeGreaterThan(270)
    expect(startZoom(short, main)).toBeLessThan(startZoom(portrait, main))
  })

  test('le suivi libère la place des boutons d’accueil, même après rotation', () => {
    const landscape = frame(481, 390)
    const normal = safeArea(landscape, main)
    const onboard = safeArea(landscape, ride)
    expect(onboard.top).toBeLessThan(normal.top)
    expect(onboard.bottom).toBeLessThan(normal.bottom)
    expect(startZoom(landscape, ride)).toBeGreaterThan(startZoom(landscape, main))
    expect(safeArea(landscape, { screen: 'pick', onboard: false }).top).toBeGreaterThan(normal.top)
  })

  test('les petits écrans conservent suffisamment de place pour centrer la rame', () => {
    for (const height of [0, 95, 160, 197, 245, 310, 447]) {
      const area = frame(320, height)
      for (const layout of [main, ride]) {
        const { top, bottom } = safeArea(area, layout)
        expect(top).toBeGreaterThanOrEqual(0)
        expect(bottom).toBeGreaterThanOrEqual(0)
        expect(height - top - bottom).toBeGreaterThanOrEqual(Math.min(140, height))
        expect(Number.isFinite(startZoom(area, layout))).toBe(true)
      }
    }
  })
  test('l’espace réservé à la barre latérale reste propre à l’ordinateur', () => {
    const normal = frame(1300, 800)
    const desktop: Layout = { screen: 'desktop', onboard: false }
    expect(safeArea(normal, desktop).left).toBeGreaterThan(390)
    expect(safeArea(frame(960, 740), desktop).left).toBeGreaterThan(340)
  })
})
