import { tr } from '../../shared/i18n'
import { mapLimits, mapDay, mapWindow, withinMapBudget, type MapUse } from '../../shared/mapBudget'

type Store = Pick<Storage, 'getItem' | 'setItem'>
export function deviceUse(service: MapUse, store: Store, now = Date.now(), spend = false) {
  const key = 'mytec-budget-' + service
  const timestamps: unknown = JSON.parse(store.getItem(key) ?? '[]')
  if (!Array.isArray(timestamps) || !timestamps.every((n) => Number.isSafeInteger(n) && n >= 0))
    throw new Error(tr('Compteur indisponible'))
  const recent = timestamps.filter((t) => t > now - mapWindow)
  const count = { day: recent.filter((t) => t > now - mapDay).length, rolling: recent.length }
  const allowed = withinMapBudget(service, 'device', count)
  if (spend && allowed) store.setItem(key, JSON.stringify([...recent, now]))
  return { ...count, allowed }
}

// Cooperating tabs share the same counters. The server independently checks
// every request even if a browser loses its storage or can't use Web Locks.
export async function reserveMap(
  service: MapUse,
  available?: () => Promise<boolean>,
  host:
    | { navigator: Pick<Navigator, 'onLine' | 'locks'>; localStorage: Store }
    | undefined = typeof window === 'undefined' ? undefined : window,
) {
  if (!host?.navigator.onLine) return false
  try {
    const { navigator, localStorage } = host
    const take = async () => {
      if (available && (!deviceUse(service, localStorage).allowed || !(await available()))) return false
      return deviceUse(service, localStorage, Date.now(), true).allowed
    }
    return navigator.locks ? await navigator.locks.request('mytec-' + service, take) : await take()
  } catch {
    return false
  }
}

export function remainingToday() {
  try {
    const remaining = (key: MapUse) => {
      const { day, rolling } = deviceUse(key, localStorage)
      const [daily, monthly] = mapLimits[key].device
      return Math.max(0, Math.min(daily - day, monthly - rolling))
    }
    return (
      remaining('map') +
      (' ' + tr('cartes ·') + ' ') +
      remaining('directions') +
      (' ' + tr('trajets à pied ·') + ' ') +
      remaining('search') +
      ' ' +
      tr('recherches')
    )
  } catch {
    return tr('Compteur indisponible. Plan local activé.')
  }
}
