import { describe, test, expect } from 'bun:test'
import { walkProgress } from '../shared/walking'
import { track } from '../shared/geo'
import type { Walk, Coord } from '../shared/types'
import { morning, station, tt } from './network'
import { access } from '../client/routing'

const a: Coord = [4.44, 50.408]
const b: Coord = [4.442, 50.408]
const c: Coord = [4.442, 50.409]
const path = track([a, b, c])
const walk: Walk = {
  path: [a, b, c],
  distance: path.total,
  duration: 210,
  steps: [
    { coord: a, type: 'depart', name: 'Rue du Parc', distance: path.lengths[1] },
    {
      coord: b,
      type: 'turn',
      modifier: 'left',
      name: 'Boulevard Joseph Tirou',
      distance: path.total - path.lengths[1],
    },
    { coord: c, type: 'arrive', name: '', distance: 0 },
  ],
}
const fix = (coord: Coord, accuracy = 6, time = morning) => ({ coord, accuracy, time })
describe('Guidage à pied', () => {
  test('le prochain virage et la durée évoluent sur le chemin calculé', () => {
    const start = walkProgress(walk, morning, fix(a))
    const middle = walkProgress(walk, morning, fix(path.at(90)))
    const turned = walkProgress(walk, morning, fix(path.at(path.lengths[1] + 35)))
    if (start.source !== 'gps' || middle.source !== 'gps' || turned.source !== 'gps')
      throw Error('Pas de guidage')
    expect(start.message).toContain('tourne à gauche sur Boulevard Joseph Tirou')
    expect(start.duration).toBe(walk.duration)
    expect(middle.duration).toBeLessThan(start.duration)
    expect(middle.remaining).toBeCloseTo(walk.distance - 90, 0)
    expect(turned.index).toBe(1)
    expect(turned.message).toContain('station')
  })
  test('à la station, aucun temps de marche supplémentaire', () => {
    const p = walkProgress(walk, morning, fix(c))
    expect(p).toMatchObject({ source: 'gps', remaining: 0, duration: 0, atStation: true })
  })
  test('un quai décalé par rapport à l’entrée piétonne reste détecté', () => {
    const underground: Coord = [4.443, 50.409]
    const p = walkProgress(walk, morning, fix(underground), underground)
    expect(p).toMatchObject({ source: 'gps', atStation: true, duration: 0 })
    expect(walkProgress(undefined, morning, fix(underground), underground)).toEqual(
      expect.objectContaining({ atStation: true }),
    )
  })
  test('aucun appel piéton de zéro mètre sur le quai de Waterloo', async () => {
    const s = station('Waterloo')
    const controller = new AbortController()
    controller.abort()
    const p = await access(
      tt,
      { name: 'Ma position', coord: s.coord, source: 'gps', detail: '' },
      'from',
      'M2',
      controller.signal,
      s.id,
    )
    expect(p).toEqual([{ station: s, distance: 0, duration: 0 }])
  })
  test('aucun virage annoncé avec une position absente, périmée ou imprécise', () => {
    expect(walkProgress(walk, morning).source).toBe('waiting')
    expect(walkProgress(walk, morning, fix(a, 6, morning - 20)).source).toBe('stale')
    expect(walkProgress(walk, morning, fix(c, 500)).source).toBe('poor')
  })
  test('une sortie du chemin déclenche une demande de nouveau calcul', () => {
    expect(walkProgress(walk, morning, fix([4.446, 50.408])).source).toBe('off-route')
  })
})
