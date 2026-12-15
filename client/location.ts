import { locale, tr } from '../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import type { Fix, Notice } from '../shared/tracking'
import { distance } from '../shared/geo'
import type { Coord, Place } from '../shared/types'
import { android, isAndroid, type useAndroid } from './android'
import { nowSeconds } from '../shared/time'

import { acceptFix, fixFor, mapReading, watchLocation } from './mapPosition'

function reason(code: number) {
  if (code === 1)
    return tr('Localisation refusée. Autorise-la dans les réglages du site ou indique une adresse.')
  if (code === 3) return tr('Le GPS ne répond pas. Réessaie à ciel ouvert.')
  return tr('Position indisponible sur cet appareil.')
}
export const asPlace = (fix: Fix): Place => ({
  name: tr('Ma position'),
  coord: fix.coord,
  detail: tr(fix.accuracy > 50 ? 'Position approximative' : 'Position du téléphone'),
  source: 'gps',
})
export function locate() {
  return new Promise<Fix>((resolve, reject) => {
    if (!navigator.geolocation || !window.isSecureContext)
      return reject(new Error(tr('Position indisponible sur cet appareil.')))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(fixFor(p)),
      (e) => reject(new Error(reason(e.code))),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 14000 },
    )
  })
}

// Querying permission never prompts. A rider can still request a fresh fix
// explicitly on browsers without a Permissions API.
function useMapPermission(native: boolean | undefined) {
  const [allowed, allow] = useState(false)
  useEffect(() => {
    if (native !== undefined || !navigator.permissions?.query) return
    let disposed = false
    let status: PermissionStatus | undefined
    const update = () => allow(status?.state === 'granted')
    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((value) => {
        if (disposed) return
        status = value
        update()
        status.addEventListener('change', update)
      })
      .catch(() => {})
    return () => {
      disposed = true
      status?.removeEventListener('change', update)
    }
  }, [native])
  return { allowed: native ?? allowed, allow }
}

export function useLocation(guidance: boolean, map: boolean, device?: ReturnType<typeof useAndroid>) {
  const [fix, setFix] = useState<Fix>()
  const [error, setError] = useState('')
  const [retry, inc] = useState(0)
  const { allowed, allow } = useMapPermission(device?.locate)
  const native = !!device?.tracking
  const enabled = !native && (guidance || (map && allowed))
  const receive = (next: Fix) => {
    setFix((prev) => (acceptFix(prev, next, nowSeconds()) ? next : prev))
    setError('')
  }
  useEffect(() => {
    if (!enabled) {
      setFix(undefined)
      setError('')
      return
    }
    if (!navigator.geolocation || !window.isSecureContext) {
      setError(tr('GPS indisponible dans ce navigateur.'))
      return
    }
    setError('')
    return watchLocation(navigator.geolocation, receive, (code) => {
      if (code === 1) {
        allow(false)
        setFix(undefined)
      }
      setError(reason(code))
    })
  }, [enabled, retry])
  const active = native ? device?.trip?.fix : fix
  // Expire the marker even when the map clock is idle.
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!active) return
    const ms = (active.time + 21) * 1000 - Date.now()
    if (ms <= 0) return
    const timer = window.setTimeout(() => redraw((n) => n + 1), ms + 20)
    return () => window.clearTimeout(timer)
  }, [active?.time])
  async function current() {
    const at = nowSeconds()
    if (active && mapReading(active, at) && at - active.time <= 4 && active.accuracy <= 60) return active
    const position = await locate()
    if (!acceptFix(undefined, position, nowSeconds()))
      throw Error(tr('Le GPS ne répond pas. Réessaie à ciel ouvert.'))
    allow(true)
    if (!native) receive(position)
    return position
  }
  return {
    fix: guidance ? active : undefined,
    point: map && (allowed || native || guidance) ? mapReading(active, nowSeconds()) : undefined,
    current,
    error,
    retry: () => inc((n) => n + 1),
  }
}

export function useReroute(
  enabled: boolean,
  fix: Fix | undefined,
  origin: Coord | undefined,
  offRoute: boolean,
  onMove: (p: Place) => void,
  onlyOffRoute = false,
) {
  const last = useRef(0)
  useEffect(() => {
    if (!enabled) {
      last.current = 0
      return
    }
    if (
      !fix ||
      nowSeconds() - fix.time > 18 ||
      fix.time > nowSeconds() + 3 ||
      fix.accuracy > 60 ||
      fix.accuracy <= 0 ||
      !origin ||
      (onlyOffRoute && !offRoute)
    )
      return
    if (
      distance(origin, fix.coord) > Math.max(offRoute ? 25 : 75, fix.accuracy) &&
      fix.time - last.current >= 16
    ) {
      onMove(asPlace(fix))
      last.current = fix.time
    }
  }, [enabled, fix, origin, offRoute, onMove, onlyOffRoute])
}

export function useWakeLock(active: boolean) {
  const [locked, setLocked] = useState(false)
  useEffect(() => {
    if (active && isAndroid()) {
      setLocked(android({ type: 'wake', enabled: true }))
      return () => {
        android({ type: 'wake', enabled: false })
        setLocked(false)
      }
    }
    if (!active || !navigator.wakeLock) return
    let token: WakeLockSentinel | undefined
    let live = true
    async function take() {
      if (document.hidden || (token && !token.released)) return
      try {
        token = await navigator.wakeLock.request('screen')
        if (!live) {
          await token.release()
          return
        }
        setLocked(true)
        token.addEventListener('release', () => {
          if (live) setLocked(false)
        })
      } catch {
        setLocked(false)
      }
    }
    void take()
    document.addEventListener('visibilitychange', take)
    return () => {
      live = false
      setLocked(false)
      document.removeEventListener('visibilitychange', take)
      void token?.release()
    }
  }, [active])
  return locked
}

export async function notificationPermission() {
  if (!('Notification' in window) || !window.isSecureContext) return 'unsupported'
  try {
    return await Notification.requestPermission()
  } catch {
    return 'unsupported'
  }
}
export async function notify(notice: Notice, arrival: boolean) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false
  const opts = {
    body: notice.body,
    tag: 'haltigo-stop',
    renotify: true,
    vibrate: arrival ? [300, 150, 300] : [160],
    lang: locale(),
    icon: '/icon-192.png',
    badge: '/badge.png',
  }
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration()
      if (registration?.active) {
        await registration.showNotification(notice.title, opts)
        return true
      }
    }
    new Notification(notice.title, opts)
    return true
  } catch {
    return false
  }
}
