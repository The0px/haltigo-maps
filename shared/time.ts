import { tr, locale, dateFormatter, language } from './i18n'
const zone = 'Europe/Brussels'
const dateParts = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const hours = new Intl.DateTimeFormat('fr-BE', {
  timeZone: zone,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const dayName = dateFormatter({
  timeZone: zone,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})
const dayFull = dateFormatter({
  timeZone: zone,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
export const today = (epoch: number) => dateParts.format(epoch * 1000)
export const clock = (epoch: number) => hours.format(epoch * 1000).replace(/\D+/, ':')
export const preciseClock = (epoch: number) =>
  clock(epoch) + ':' + String(Math.floor(epoch) % 60).padStart(2, '0')
export const nowSeconds = () => Math.floor(Date.now() / 1000)
export const plusDay = (day: string, delta = 1) =>
  new Date(Date.parse(day + 'T12:00:00Z') + delta * 86400000).toISOString().slice(0, 10)
export const isoDay = (date: string) => date.trim().replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
export const hhmm = (s: string) => {
  const [h, m, sec = 0] = s.split(':').map(Number)
  return h * 3600 + m * 60 + sec
}
const anchors = new Map<string, number>()
export function startOfService(day: string) {
  let anchor = anchors.get(day)
  if (anchor !== undefined) return anchor
  // GTFS measures service time from local noon minus 12 hours, including on DST change days.
  const utcNoon = Date.parse(day + 'T12:00:00Z') / 1000
  anchor = utcNoon - hhmm(clock(utcNoon))
  anchors.set(day, anchor)
  return anchor
}
export function localTime(day: string, time: string) {
  const seconds = hhmm(time)
  const value = startOfService(day) + seconds
  // On the spring changeover, the GTFS anchor can fall at 23:00 the night before.
  // Compare civil minutes, retaining any seconds from the input exactly once.
  const date = today(value)
  const offset = date < day ? -86400 : date > day ? 86400 : 0
  const shift = seconds - (seconds % 60) - hhmm(clock(value)) - offset
  return Math.abs(shift) <= 3600 ? value + shift : value
}
export const arrivalMinute = (time: number) => Math.ceil(time / 60) * 60

export function dayLabel(day: string, now: number, full = false) {
  if (day === today(now)) return tr('Aujourd’hui')
  if (day === plusDay(today(now))) return tr('Demain')
  const name = (full ? dayFull : dayName)((startOfService(day) + 43200) * 1000)
  return name[0].toLocaleUpperCase(locale()) + name.slice(1)
}
export const minutes = (seconds: number) => Math.max(0, Math.ceil(seconds / 60))
export const duration = (seconds: number) => {
  const n = minutes(seconds)
  const unit = language() === 'de' ? ' Std.' : language() === 'nl' ? ' u' : ' h'
  return n < 60
    ? n + ' ' + tr('min')
    : Math.floor(n / 60) + unit + (n % 60 ? ' ' + String(n % 60).padStart(2, '0') : '')
}
export const meters = (distance: number) =>
  distance >= 1000
    ? (distance / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }) + ' km'
    : Math.round(distance) + ' m'
