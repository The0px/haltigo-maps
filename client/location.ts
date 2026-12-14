import { locale, tr } from '../shared/i18n'
import { useEffect, useRef, useState } from 'react'
import type { Fix, Notice } from '../shared/tracking'
import { distance } from '../shared/geo'
import type { Coord, Place } from '../shared/types'
import { android, isAndroid } from './android'
import { nowSeconds } from '../shared/time'

function fixFor(p: GeolocationPosition): Fix {
  return {
    coord: [p.coords.longitude, p.coords.latitude],
    accuracy: p.coords.accuracy,
    speed: p.coords.speed ?? undefined,
    time: Math.floor(p.timestamp / 1000),
  }
}
function reason(e: GeolocationPositionError) {
  if (e.code === 1)
    return tr('Localisation refusée. Autorise-la dans les réglages du site ou indique une adresse.')
  if (e.code === 3) return tr('Le GPS ne répond pas. Réessaie à ciel ouvert.')
  return tr('Position indisponible sur cet appareil.')
}
export const asPlace = (fix: Fix): Place => ({
  name: tr('Ma position'),
  coord: fix.coord,
  detail: tr('Précision ±') + ' ' + Math.round(fix.accuracy) + ' m',
  source: 'gps',
})
export function locate() {
  return new Promise<Fix>((resolve, reject) => {
    if (!navigator.geolocation || !window.isSecureContext)
      return reject(new Error(tr('La localisation nécessite une page sécurisée ou localhost.')))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(fixFor(p)),
      (e) => reject(new Error(reason(e))),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 14000 },
    )
  })
}

export function useLocation(enabled: boolean) {
  const [fix, setFix] = useState<Fix>()
  const [error, setError] = useState('')
  const [retry, inc] = useState(0)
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
    let watch: number | undefined
    let alive = true
    function start() {
      if (watch != null) navigator.geolocation.clearWatch(watch)
      watch = undefined
      if (document.hidden) return
      watch = navigator.geolocation.watchPosition(
        (pos) => {
          if (!alive) return
          const next = fixFor(pos)
          setFix((prev) => (!prev || prev.time <= next.time ? next : prev))
          setError('')
        },
        (e) => {
          if (!alive) return
          if (e.code === 1) setFix(undefined)
          setError(reason(e))
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 16000 },
      )
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => {
      alive = false
      if (watch != null) navigator.geolocation.clearWatch(watch)
      document.removeEventListener('visibilitychange', start)
    }
  }, [enabled, retry])
  return { fix, error, retry: () => inc((n) => n + 1) }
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
