import { tr, dateFormatter, locale, language } from '../shared/i18n'
import { clock, localTime, plusDay, today } from '../shared/time'

const formatMonth = dateFormatter({ month: 'long', year: 'numeric', timeZone: 'UTC' })
const formatDay = dateFormatter({
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const civil = (day: string) => new Date(day + 'T12:00:00Z')
const iso = (date: Date) => date.toISOString().slice(0, 10)
const monthStart = (day: string) => day.slice(0, 7) + '-01'
const mondayIndex = (day: string) => (civil(day).getUTCDay() + 6) % 7
const capitalized = (text: string) => text[0].toLocaleUpperCase(locale()) + text.slice(1)
export const longDate = (day: string) => capitalized(formatDay(civil(day)))
export const shortDate = (day: string) =>
  day
    .split('-')
    .reverse()
    .join(language() === 'de' ? '.' : '/')
export const clampDay = (day: string, min: string, max: string) =>
  day < min ? min : day > max ? max : day

export function shiftMonth(day: string, by: number) {
  const d = civil(day)
  const number = d.getUTCDate()
  d.setUTCMonth(d.getUTCMonth() + by + 1, 0)
  d.setUTCDate(Math.min(number, d.getUTCDate()))
  return iso(d)
}

export function calendarMonth(day: string) {
  const start = monthStart(day)
  const end = plusDay(shiftMonth(start, 1), -1)
  const first = plusDay(start, -mondayIndex(start))
  const weeks: string[][] = []
  for (let week = first; week <= end; week = plusDay(week, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => plusDay(week, i)))
  }
  return { start, end, weeks, title: capitalized(formatMonth(civil(start))) }
}

export function moveDay(day: string, key: string) {
  switch (key) {
    case 'ArrowUp':
      return plusDay(day, -7)
    case 'ArrowDown':
      return plusDay(day, 7)
    case 'ArrowLeft':
      return plusDay(day, -1)
    case 'ArrowRight':
      return plusDay(day)
    case 'Home':
      return plusDay(day, -mondayIndex(day))
    case 'End':
      return plusDay(day, 6 - mondayIndex(day))
    case 'PageUp':
      return shiftMonth(day, -1)
    case 'PageDown':
      return shiftMonth(day, 1)
  }
}

export const padTime = (n: number) => String(n).padStart(2, '0')
export function validTime(hours: string, minutes: string) {
  return /^\d{1,2}$/.test(hours) && +hours <= 23 && /^\d{1,2}$/.test(minutes) && +minutes <= 59
    ? padTime(+hours) + ':' + padTime(+minutes)
    : undefined
}

export function pastedTime(raw: string) {
  const match = raw.trim().match(/^(\d{1,2})\s*[:h]?\s*(\d{2})$/i)
  return match && validTime(match[1], match[2])
}

export function journeyMoment(
  day: string,
  time: string,
  { min, max, now, arriving }: { min: string; max: string; now: number; arriving: boolean },
) {
  const [hours, minutes] = time.split(':')
  const complete = validTime(hours, minutes)
  if (!complete) return { issue: tr('Indique une heure entre 00 h 00 et 23 h 59.') }
  if (arriving && day < today(now)) return { issue: tr('Choisis une heure d’arrivée à venir.') }
  if (day < min || day > max) return { issue: tr('Choisis une date couverte par les horaires.') }
  const timestamp = localTime(day, complete)
  if (today(timestamp) !== day || clock(timestamp) !== complete)
    return { issue: tr('Cette heure n’existe pas à Bruxelles ce jour-là.') }
  if (arriving && timestamp <= now) return { issue: tr('Choisis une heure d’arrivée à venir.') }
  return { complete, timestamp }
}
