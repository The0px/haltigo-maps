import { inBelgium } from '../../shared/geo'
import { isLanguage } from '../../shared/i18n'
import { today, plusDay } from '../../shared/time'
import {
  tileCenter,
  operators,
  operatorModes,
  modes,
  type Operator,
  type TransitQuery,
} from '../../shared/transit'
import { PublicError } from '../places'

const id = (x: unknown) =>
  typeof x === 'string' && x.length > 0 && x.length <= 400 && !/[\u0000-\u001f]/.test(x)
function endpoint(x: unknown) {
  return !!x && typeof x === 'object' && ('stop' in x ? id(x.stop) : 'coord' in x && inBelgium(x.coord))
}
export function parseQuery(body: unknown, now: number): TransitQuery {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new PublicError('Requête inconnue')
  const q = body as TransitQuery
  const filter = q as { operator?: Operator; mode?: (typeof modes)[number]; line?: string; at?: number }
  let ok = false
  if (
    !isLanguage(q.language) ||
    (filter.operator !== undefined && !operators.includes(filter.operator)) ||
    (filter.mode !== undefined && !modes.includes(filter.mode)) ||
    (filter.line !== undefined && !id(filter.line)) ||
    ((['board', 'plan', 'line'].includes(q.action) ||
      (q.action === 'area' && filter.at !== undefined)) &&
      !(
        Number.isSafeInteger(filter.at) &&
        filter.at! >= now - 2 * 86400 &&
        filter.at! <= now + 370 * 86400
      ))
  )
    throw new PublicError('Requête inconnue')
  switch (q.action) {
    case 'sources':
      ok = true
      break
    case 'stops': {
      const byId = 'stop' in q
      const keys = ['action', 'language', 'operator', 'mode', byId ? 'stop' : 'tile']
      ok =
        Object.keys(q).every((k) => keys.includes(k)) &&
        (byId
          ? id(q.stop)
          : Array.isArray(q.tile) &&
            q.tile.length === 2 &&
            q.tile.every(Number.isSafeInteger) &&
            inBelgium(tileCenter(q.tile)))
      break
    }
    case 'search':
      ok =
        typeof q.query === 'string' &&
        q.query.length <= 120 &&
        (!q.near || inBelgium(q.near)) &&
        (q.preferredLine === undefined || id(q.preferredLine)) &&
        (q.stopsOnly === undefined || typeof q.stopsOnly === 'boolean')
      break
    case 'line':
      ok = id(q.line)
      break
    case 'board':
      ok = id(q.stop) && (q.traffic === undefined || typeof q.traffic === 'boolean')
      break
    case 'area':
      ok =
        (q.native === undefined || typeof q.native === 'boolean') &&
        (q.tracks === undefined || typeof q.tracks === 'boolean') &&
        inBelgium(q.center) &&
        Number.isFinite(q.radius) &&
        q.radius >= 100 &&
        q.radius <= 15000
      break
    case 'progress':
    case 'trip':
      ok =
        (q.native === undefined || typeof q.native === 'boolean') &&
        operators.includes(q.operator) &&
        id(q.ref) &&
        typeof q.day === 'string' &&
        /^\d{4}-\d\d-\d\d$/.test(q.day) &&
        q.day >= plusDay(today(now), -4) &&
        q.day <= plusDay(today(now), 371)
      break
    case 'plan':
      ok =
        endpoint(q.from) &&
        endpoint(q.to) &&
        Number.isFinite(q.speed) &&
        q.speed >= 0.5 &&
        q.speed <= 2 &&
        Number.isSafeInteger(q.margin) &&
        q.margin >= 0 &&
        q.margin <= 1800 &&
        typeof q.arriveBy === 'boolean'
      break
  }
  if (!ok) throw new PublicError('Requête inconnue')
  return q
}

export function networksFor(q: TransitQuery, now: number): Operator[] {
  if (
    q.action === 'sources' ||
    q.action === 'stops' ||
    q.action === 'search' ||
    ('at' in q && q.at != null && Math.abs(q.at - now) > 36_000)
  )
    return []
  if (q.action === 'board' || q.action === 'line') {
    const agency = (q.action === 'board' ? q.stop : q.line).split(':')[0] as Operator
    return operators.includes(agency) ? [agency] : []
  }
  if (q.operator) return [q.operator]
  if (q.mode === 'train') return ['sncb']
  if (q.action === 'area') {
    const [x, y] = q.center
    return operators.filter((o) => {
      if (q.mode && !operatorModes[o].includes(q.mode)) return false
      if (o === 'stib') return x >= 4.08 && x <= 4.68 && y >= 50.6 && y <= 51.07
      if (o === 'tec') return y <= 51.08
      if (o === 'delijn') return y >= 50.54
      return true
    })
  }
  return [...operators]
}
