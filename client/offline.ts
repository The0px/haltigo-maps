import { useSyncExternalStore } from 'react'
import { isAndroid } from './android'

type State = 'pending' | 'ready' | 'incomplete' | 'unsupported'
let state: State = 'unsupported'
const listeners = new Set<() => void>()
function announce(next: State) {
  state = next
  for (const change of listeners) change()
}
function subscribe(change: () => void) {
  listeners.add(change)
  return () => {
    listeners.delete(change)
  }
}

export function offlineState(): State {
  return isAndroid() ? 'ready' : state
}
export function useOfflineState() {
  return useSyncExternalStore(subscribe, offlineState)
}

let includeLocal = false
let waiting: number | undefined
export function prepareLocalNetwork() {
  if (!import.meta.env.PROD || isAndroid() || includeLocal) return
  includeLocal = true
  prepareOffline()
}
export function prepareOffline(manual = false) {
  if (!('serviceWorker' in navigator)) return
  try {
    if (manual) localStorage.setItem('haltigo-offline', '1')
    includeLocal ||= localStorage.getItem('haltigo-offline') === '1'
  } catch {
    /* Offline preparation can run without persistent preferences. */
  }
  window.clearTimeout(waiting)
  announce('pending')
  waiting = window.setTimeout(() => announce('incomplete'), 95000)
  void navigator.serviceWorker.ready
    .then((registration) => {
      registration.active?.postMessage(
        manual ? 'prepare-footpaths' : includeLocal ? 'prepare-public-data' : 'prepare-rail-data',
      )
    })
    .catch(() => announce('incomplete'))
}

export function registerCache() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return
  const workers = navigator.serviceWorker
  workers.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.data?.type !== 'public-data-ready') return
    window.clearTimeout(waiting)
    announce(event.data.ready ? 'ready' : 'incomplete')
  })
  if (import.meta.env.PROD) {
    // On an upgrade, ready may still resolve to the previous worker.
    workers.addEventListener('controllerchange', () => prepareOffline())
    window.addEventListener('online', () => prepareOffline())
  }
  void workers
    .register('/alerts.js', { updateViaCache: 'none' })
    .then(() => {
      if (import.meta.env.PROD) prepareOffline()
    })
    .catch(() => announce('unsupported'))
}
