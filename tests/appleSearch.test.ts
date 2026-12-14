import { describe, expect, test } from 'bun:test'
import type { SearchAutocompleteResult } from 'apple-mapkit'
import { metroStops, nearestStops } from '../client/plans/placeStops'
import { searchRequest, stopResponse, searchPage } from '../client/plans/protocol'
import { suggestions } from '../client/plans/suggestions'
import { pinLayout, placeBounds } from '../client/plans/viewport'
import { network, station } from './network'
import { accessPoints } from '../shared/stationAccess'
import { move } from '../shared/geo'

describe('Recherche dans le document Apple Plans', () => {
  const text = 'Rive Gauche'
  const seed = {
    type: 'plansSearch',
    query: text,
    city: 'charleroi',
    language: 'nl',
    mode: 'bus',
    operator: 'tec',
  }
  test('mêmes préférences sur Android et le Web, aucune recherche dans le lien', () => {
    expect(searchPage).toBe('/plans.html?search=1')
    expect(searchRequest(seed)).toMatchObject(seed)
    expect(searchRequest(JSON.stringify({ ...seed, gps: [0, 0] }))).toEqual(searchRequest(seed))
    const local = { ...seed, operator: undefined, mode: undefined, local: true, line: 'M2' }
    expect(searchRequest(JSON.stringify(local))).toMatchObject(local)
    for (const input of [
      null,
      '{',
      {},
      ...[
        { query: 'x'.repeat(121) },
        { query: 0 },
        { mode: 'other' },
        { line: 'M2&query=test' },
        { city: '__proto__' },
        { language: 'en' },
        { operator: 'other' },
        { local: 1 },
      ].map((m) => ({ ...seed, ...m })),
    ])
      expect(searchRequest(input)).toBeUndefined()
  })
  test('le trajet accepte uniquement un identifiant à vérifier dans les horaires', () => {
    const reply = { type: 'plansStop', id: 'sncb:Bruxelles-Midi' }
    expect(stopResponse(reply)).toBe(true)
    for (const extra of [
      { type: 'state' },
      { id: 'unknown:12' },
      { id: 'tec:' },
      { id: 'stib:1\n' },
      { id: 'tec:' + 'x'.repeat(400) },
      { name: text },
      { coord: [4, 50] },
      { query: text },
    ])
      expect(stopResponse({ ...reply, ...extra })).toBeFalse()
  })
  test('un seul complément par la ville en cas de réponse vide, aucun résultat hors zone', async () => {
    const queries: string[] = []
    const signal = new AbortController().signal
    const complete = async (q: string) => {
      queries.push(q)
      const place = {
        displayLines: [text],
        coordinate: { longitude: 4.44, latitude: 50.41 },
      } as SearchAutocompleteResult
      const outside = {
        displayLines: [text],
        coordinate: { longitude: 2, latitude: 48 },
      } as SearchAutocompleteResult
      return { results: q === text ? [outside] : Array(7).fill(place) }
    }
    expect(await suggestions(text, 'Charleroi', signal, complete)).toHaveLength(5)
    expect(queries).toEqual([text, text + ' Charleroi'])
    queries.length = 0
    await suggestions('Charleroi', 'Charleroi', signal, complete)
    expect(queries).toEqual(['Charleroi'])
    expect(
      await suggestions('Liege', 'Liège', signal, async (q) => {
        queries.push(q)
        return { results: [] }
      }),
    ).toEqual([])
    expect(queries).toEqual(['Charleroi', 'Liege'])
  })
  test('la fermeture ou une nouvelle saisie annule même une réponse tardive', async () => {
    const cancel = new AbortController()
    let count = 0
    await expect(
      suggestions(text, 'Charleroi', cancel.signal, async () => {
        count++
        cancel.abort()
        return { results: [] }
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(count).toBe(1)
  })
  test('le M2 mesure la distance à une entrée et ne propose pas une autre ligne', () => {
    const stations = Object.values(network.stations)
    const stop = station('Waterloo')
    const door = accessPoints(stop).at(-1)!
    const stops = metroStops(stations, 'M2', door)
    expect(stops.length).toBeGreaterThan(1)
    expect(stops.some((s) => s.name === 'Gilly')).toBeFalse()
    expect(nearestStops(stops, door)[0]).toMatchObject({ id: 'tec:' + stop.id, coord: door, metres: 0 })
    expect(nearestStops(stops, door)).toHaveLength(5)
    expect(nearestStops(stops, station('Waterloo').coord).every((s) => s.metres <= 3000)).toBeTrue()
    expect(nearestStops(stops, move(door, 0, 50000))).toEqual([])
  })
  test('les repères proches restent distincts et le cadrage couvre le quartier même en paysage', () => {
    const cluster = Array.from({ length: 5 }, () => ({ x: 180, y: 80 }))
    const layout = pinLayout(cluster, 0, 360)
    for (const a of layout)
      for (const b of layout)
        if (a !== b) expect(Math.hypot(a.dx - b.dx, a.dy - b.dy)).toBeGreaterThanOrEqual(31)
    const origin = station('Waterloo').coord
    expect(placeBounds([], 360, 240)).toBeUndefined()
    expect(placeBounds([origin], 0, 0)).toBeUndefined()
    for (const [w, h] of [
      [360, 118],
      [360, 240],
      [460, 610],
      [390, 292],
    ]) {
      const bounds = placeBounds([origin, move(origin, 90, 240), move(origin, 0, 240)], w, h)!
      expect(bounds.dx).toBeGreaterThan(0.003)
      expect(bounds.dy).toBeGreaterThan(0.002)
      expect(bounds.dx).toBeLessThan(0.009)
      expect(bounds.dy).toBeLessThan(0.009)
    }
  })
})
