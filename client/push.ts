import { language, tr } from '../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import { identifyRide, type AlertMode, type WatchInfo, type WatchStatus } from '../shared/notifications'
import type { Ride } from '../shared/journey'
import { api } from './data'
import { notify } from './location'
import type { Notice } from '../shared/tracking'

const currentKey = 'mytec-active-notifications'
const cancelKey = 'mytec-cancel-notifications'

export const supportsPush = () =>
  window.isSecureContext &&
  'Notification' in window &&
  'PushManager' in window &&
  'serviceWorker' in navigator

export function decodeKey(key: string) {
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'))
  if (raw.length !== 65 || raw.charCodeAt(0) !== 4) throw new Error(tr('Clé de notification invalide.'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export async function subscription() {
  if (!supportsPush() || Notification.permission !== 'granted')
    throw new Error(tr('Autorise les notifications dans Chrome et dans les paramètres Android.'))
  const [worker, { publicKey }] = await Promise.all([
    navigator.serviceWorker.getRegistration('/'),
    api<{ publicKey: string }>('push/key'),
  ])
  if (!worker?.active)
    throw new Error(tr('Haltigo Maps termine son installation. Rouvre l’application puis réessaie.'))
  const key = decodeKey(publicKey)
  const existing = await worker.pushManager.getSubscription()
  if (existing) {
    const current = new Uint8Array(existing.options.applicationServerKey ?? new ArrayBuffer(0))
    if (current.length === key.length && current.every((n, i) => n === key[i])) return existing
    await existing.unsubscribe()
  }
  try {
    return await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  } catch {
    throw new Error(tr('Active les notifications de Chrome dans Android, puis réessaie.'))
  }
}

export async function sendTest() {
  const sub = await subscription()
  return api<{ after: number }>('push', { action: 'test', subscription: sub, language: language() })
}

function getLocal(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function saveLocal(key: string, id: string) {
  try {
    localStorage.setItem(key, id)
  } catch {
    /* Ephemeral sessions can still receive alerts. */
  }
}
function clearLocal(key: string, id: string) {
  try {
    if (getLocal(key) === id) localStorage.removeItem(key)
  } catch {
    /* Storage is optional. */
  }
}
export async function stopWatch(id: string) {
  clearLocal(currentKey, id)
  saveLocal(cancelKey, id)
  try {
    await api('push', { action: 'stop', id }, undefined, true)
    clearLocal(cancelKey, id)
    return true
  } catch {
    return false
  }
}
export type SavedWatch = { id: string; info: WatchInfo }
export async function savedWatch(): Promise<SavedWatch | undefined> {
  const cancel = getLocal(cancelKey)
  if (cancel && !(await stopWatch(cancel))) throw Error(tr('Arrêt en attente'))
  const id = getLocal(currentKey)
  if (!id) return
  const { active } = await api<WatchStatus>('push', { action: 'status', id })
  if (active && getLocal(currentKey) === id) return { id, info: active }
  if (!active) clearLocal(currentKey, id)
}

export type PushState = 'off' | 'starting' | 'ready' | 'failed' | 'ended'

// Serialize registration and cancellation so a late start cannot revive a
// ride after the traveller tapped Stop. Hiding or locking never ends a ride.
let commands = Promise.resolve()
function queue(task: () => Promise<void>) {
  commands = commands.then(task, task)
  return commands
}

export function useRidePush(ride: Ride, enabled: boolean, mode: AlertMode, resumed?: SavedWatch) {
  const [state, setState] = useState<PushState>(enabled ? 'starting' : 'off')
  const [attempt, retry] = useState(0)
  const watch = useRef<string | undefined>(undefined)
  const ready = useRef(false)
  const ref = identifyRide(ride)
  const selectedLanguage = language()
  useEffect(() => {
    if (!enabled) {
      setState('off')
      return
    }
    const id = resumed?.id ?? crypto.randomUUID()
    watch.current = id
    return () => {
      watch.current = undefined
      ready.current = false
      void queue(async () => {
        await stopWatch(id)
      })
    }
  }, [enabled, resumed?.id])

  useEffect(() => {
    const id = watch.current
    if (!enabled || !id) return
    let disposed = false
    setState('starting')
    void queue(async () => {
      if (disposed) return
      try {
        const sub = await subscription()
        if (disposed) return
        const { active } = await api<WatchStatus>(
          'push',
          { action: 'start', id, subscription: sub, mode, ride: ref, language: selectedLanguage },
          undefined,
          true,
        )
        if (disposed) return
        if (!active) throw new Error()
        saveLocal(currentKey, id)
        ready.current = true
        setState('ready')
      } catch {
        if (!disposed) {
          ready.current = false
          setState('failed')
        }
      }
    })
    async function check() {
      if (document.hidden || disposed || !ready.current) return
      try {
        const { active } = await api<WatchStatus>('push', { action: 'status', id })
        if (!disposed && !active) {
          clearLocal(currentKey, id!)
          ready.current = false
          setState('ended')
        }
      } catch {
        /* The VPS keeps tracking while this device is offline. */
      }
    }
    const timer = setInterval(check, 30000)
    document.addEventListener('visibilitychange', check)
    return () => {
      disposed = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [ref.key, ref.from, ref.to, enabled, mode, resumed?.id, attempt, selectedLanguage])

  async function show(notice: Notice, index: number, arrival: boolean) {
    const id = watch.current
    if (id) {
      await commands
      if (watch.current !== id) return true
      // On lock, leave the stop to the VPS. A background tab can be
      // suspended between claiming a stop and showing it.
      if ((ready.current || state === 'ended') && document.hidden) return true
      if (ready.current || state === 'ended') {
        try {
          const { display } = await api<{ display: boolean }>(
            'push',
            { action: 'claim', id, index },
            AbortSignal.timeout(3500),
          )
          if (!display) return true
        } catch {
          /* If offline, keep the GPS alert available on the device. */
        }
      }
    }
    return notify(notice, arrival)
  }
  return { state, show, retry: () => retry((n) => n + 1) }
}
