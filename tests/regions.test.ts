import { describe, expect, test } from 'bun:test'
import { cities, cityIds, homeFor, localMap, isHomeCity } from '../client/regions'
import { preferencesFor } from '../client/preferences'
import { toggleFilter, localOnly, showLines } from '../client/transit/filtering'
import { tt } from './network'

describe('Première ouverture', () => {
  test('la langue suggère une ville et la région choisie reste prioritaire', () => {
    expect(homeFor('nl')).toBe('antwerp')
    expect(homeFor('fr')).toBe('charleroi')
    expect(homeFor('de')).toBe('eupen')
    expect(homeFor('nl', 'wallonia')).toBe('charleroi')
    expect(homeFor('fr', 'flanders')).toBe('antwerp')
    expect(homeFor('de', 'brussels')).toBe('brussels')
  })
  test('ne mémorise qu’une ville connue et jamais des coordonnées personnelles', () => {
    for (const id of cityIds) {
      expect(preferencesFor(tt, { homeCity: id }).homeCity).toBe(id)
      expect(localMap({}, id)).toEqual(cities[id].coord)
      expect(localMap({ operator: 'sncb' }, id)).toEqual(cities[id].coord)
    }
    for (const id of ['constructor', '__proto__', null, [], [4, 51], 42]) {
      expect(isHomeCity(id)).toBeFalse()
      expect(preferencesFor(tt, { homeCity: id }).homeCity).toBeUndefined()
    }
  })
  test('les réseaux gardent le bon centre hors de Charleroi', () => {
    expect(localMap({ operator: 'delijn', mode: 'bus' }, 'leuven')).toEqual(cities.leuven.coord)
    expect(localMap({ operator: 'stib', mode: 'metro' }, 'gent')).toEqual(cities.brussels.coord)
    expect(localMap({ operator: 'tec', mode: 'tram' }, 'gent')).toEqual(cities.liege.coord)
    expect(localMap({ operator: 'tec', mode: 'metro' }, 'liege')).toEqual(cities.charleroi.coord)
    expect(localMap({ operator: 'delijn', mode: 'tram' }, 'oostende')).toEqual(cities.oostende.coord)
  })
})
describe('Filtres de l’accueil', () => {
  test('un appui sur un filtre incompatible enlève uniquement le choix en conflit', () => {
    const tec = toggleFilter({ mode: 'metro' }, { operator: 'tec' })
    expect(localOnly(tec)).toBeTrue()
    expect(showLines(tec, true)).toBeTrue()
    const bus = toggleFilter(tec, { mode: 'bus' })
    expect(bus).toEqual({ operator: 'tec', mode: 'bus' })
    expect(showLines(bus, true)).toBeFalse()
    expect(toggleFilter(bus, { operator: 'tec' }).mode).toBe('bus')
    expect(toggleFilter(bus, { mode: 'train' }).operator).toBeUndefined()
    expect(toggleFilter(tec, { operator: 'sncb' }).mode).toBeUndefined()
    expect(showLines({}, false)).toBeFalse()
  })
})
