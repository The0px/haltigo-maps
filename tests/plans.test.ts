import { describe, expect, test } from 'bun:test'
import { pinLayout, placeBounds } from '../client/plans/viewport'
import { stationEntrances, accessPoints } from '../shared/stationAccess'
import { nextTrams, plansPath } from '../shared/plans'
import { move } from '../shared/geo'
import { Timetable } from '../shared/metro'
import { stationSequence } from '../client/map/visit'
import { footPoint, entryAt } from '../client/city/access'
import { network, station, morning, tt, day, feeds } from './network'

const waterloo = station('Waterloo')
const at = stationEntrances(waterloo.id)[0]
describe('Station et prochains trams', () => {
  test('M2 vers Fontaine, le plan 3D suit une seule variante de la ligne', () => {
    const chosen = stationSequence(tt, station('Gilly').coord, 'M2', waterloo.id)!
    expect(chosen.line).toBe('M2')
    const names = chosen.stops.slice(chosen.index).map((s) => s.name)
    expect(names.slice(0, 3)).toEqual(['Waterloo', 'Palais', 'Piges'])
    expect(names.indexOf('Leernes')).toBeLessThan(names.indexOf('Fontaine'))
    expect(names).not.toContain('Gilly')
    const other = stationSequence(tt, station('Gilly').coord, 'M4', station('Fontaine').id)!
    expect(other.stops[other.index].name).toBe('Gilly')
    expect(stationSequence(tt, waterloo.coord, 'absente')).toBeUndefined()
    const north = stationSequence(tt, station('Bruyerre').coord, 'M3')!
    expect(north.stops.map((s) => s.name)).not.toContain('City Nord')
  })
  test('les entrées restent distinctes des quais et le dernier mètre garde son cap', () => {
    const known = Object.values(network.stations).filter((s) => stationEntrances(s.id).length > 0)
    expect(known.length).toBeGreaterThanOrEqual(11)
    expect(known.flatMap((s) => stationEntrances(s.id)).length).toBeGreaterThanOrEqual(17)
    for (const s of known) {
      for (const entrance of stationEntrances(s.id)) expect(footPoint(s, entrance)).toEqual(entrance)
    }
    const fontaine = station('Fontaine')
    expect(entryAt(fontaine.id, stationEntrances(fontaine.id)[0])).toBeUndefined()
    expect(entryAt(waterloo.id, at)).toBeDefined()
    expect(accessPoints(station('Leernes'))).toEqual([station('Leernes').coord])
    expect(plansPath('id&station=x', 'M2')).toBe('/plans.html?station=id%26station%3Dx&line=M2')
  })
  test('le plan conserve le filtre et annonce une suppression sur le même horaire', () => {
    const rows = nextTrams(tt, waterloo, morning, 'M2')
    expect(rows).toHaveLength(4)
    expect(rows.every((p) => p.line === 'M2')).toBeTrue()
    const service = tt.nextAt(waterloo.id, morning, 'M2').find((d) => d.visit.board)!
    const feed = feeds()
    feed.updates.items.push({ trip: service.run.trip.id, date: day, cancelled: true, stops: [] })
    const timetable = new Timetable(network, feed, morning)
    expect(nextTrams(timetable, waterloo, morning, 'M2')[0].cancelled).toBeTrue()
    expect(nextTrams(tt, waterloo, morning, 'absente')).toEqual([])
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
