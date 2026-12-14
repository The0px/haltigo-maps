import { describe, expect, test } from 'bun:test'
import {
  calendarMonth,
  clampDay,
  journeyMoment,
  longDate,
  moveDay,
  pastedTime,
  shiftMonth,
  shortDate,
  validTime,
} from '../client/calendar'
import { localTime, plusDay } from '../shared/time'

describe('Calendrier de Haltigo Maps', () => {
  test('semaines complètes du lundi au dimanche, y compris au changement d’année', () => {
    const month = calendarMonth('2026-12-13')
    expect(month.title).toBe('Décembre 2026')
    expect(month.start).toBe('2026-12-01')
    expect(month.end).toBe('2026-12-31')
    expect(month.weeks).toHaveLength(5)
    expect(month.weeks.flat()).toEqual(Array.from({ length: 35 }, (_, i) => plusDay('2026-11-30', i)))
    expect(calendarMonth('2026-11-13').weeks).toHaveLength(6)
    expect(calendarMonth('2027-02-13').weeks).toHaveLength(4)
    expect(shortDate('2026-12-13')).toBe('13/12/2026')
    expect(longDate('2026-12-13')).toBe('Dimanche 13 décembre 2026')
  })
  test('les changements de mois conservent le jour si possible', () => {
    expect(shiftMonth('2026-12-31', 1)).toBe('2027-01-31')
    expect(shiftMonth('2026-01-01', -1)).toBe('2025-12-01')
    expect(shiftMonth('2027-01-31', 1)).toBe('2027-02-28')
    expect(shiftMonth('2028-03-31', -1)).toBe('2028-02-29')
  })
  test('navigation au clavier limitée aux dates couvertes par les horaires', () => {
    const day = '2026-12-13'
    expect(moveDay(day, 'Home')).toBe('2026-12-07')
    expect(moveDay(day, 'End')).toBe(day)
    expect(moveDay(day, 'ArrowUp')).toBe('2026-12-06')
    expect(moveDay(day, 'ArrowDown')).toBe('2026-12-20')
    expect(moveDay(day, 'ArrowLeft')).toBe('2026-12-12')
    expect(moveDay(day, 'ArrowRight')).toBe('2026-12-14')
    expect(moveDay(day, 'Enter')).toBeUndefined()
    const limit = (key: string) => clampDay(moveDay(day, key)!, '2026-12-09', '2027-01-06')
    expect(limit('PageUp')).toBe('2026-12-09')
    expect(limit('PageDown')).toBe('2027-01-06')
    expect(limit('ArrowRight')).toBe('2026-12-14')
  })
})

describe('Saisie des horaires à Bruxelles', () => {
  const day = '2026-12-13'
  const range = { min: '2026-12-09', max: '2027-04-04', now: localTime(day, '08:15'), arriving: true }
  test('heures sur 24 h et collage au format usuel', () => {
    for (const text of ['8:05', '08h05', ' 8 h 05 ', '805', '0805'])
      expect(pastedTime(text)).toBe('08:05')
    expect(validTime('0', '0')).toBe('00:00')
    expect(validTime('23', '59')).toBe('23:59')
    for (const text of ['24:00', '10:60', '-3:05', '7h', '08:15:00'])
      expect(pastedTime(text)).toBeFalsy()
    for (const text of ['24:00', '12:60', '10:', ':12', '3h:00'])
      expect(journeyMoment(day, text, range).timestamp).toBeUndefined()
  })
  test('une arrivée passée est refusée mais un horaire passé reste consultable', () => {
    const moment = (date: string, time: string) => journeyMoment(date, time, range)
    expect(moment(day, '08:15').issue).toContain('à venir')
    expect(moment('2026-12-12', '23:59').issue).toContain('à venir')
    expect(moment(day, '8:16')).toEqual({ complete: '08:16', timestamp: range.now + 60 })
    expect(moment('2027-04-05', '00:00').issue).toContain('couverte')
    expect(journeyMoment(day, '08:00', { ...range, arriving: false }).timestamp).toBe(range.now - 900)
  })
  test('le créneau supprimé lors du passage à l’heure d’été est refusé', () => {
    const spring = (time: string) => journeyMoment('2027-03-28', time, range)
    expect(spring('02:15').issue).toContain('Bruxelles')
    expect(spring('03:00').timestamp! - spring('01:59').timestamp!).toBe(60)
  })
})
