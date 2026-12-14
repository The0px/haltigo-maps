import { tr } from '../shared/i18n'
import { useEffect, useRef, useState } from 'react'

type Phase = 'moving' | 'quiet' | 'uncertain'
export type MotionReading = { phase: Phase; since: number; time: number; started: number }
type Sample = Pick<DeviceMotionEvent, 'acceleration' | 'accelerationIncludingGravity' | 'rotationRate'>
type Axes = { x: number | null; y: number | null; z: number | null }
function norm(axes: Axes | null) {
  if (!axes) return
  const { x, y, z } = axes
  if (x == null || y == null || z == null || !Number.isFinite(x + y + z)) return
  return Math.hypot(x, y, z)
}

// The phone can be held at any angle. Use short windows of vibration energy,
// never double-integrate a passenger's hand movements into a distance.
export function motionSampler() {
  let last = -Infinity,
    start = 0,
    windowStart = 0,
    gravity = 0
  let count = 0,
    energy = 0,
    noisy = false
  let phase: Phase = 'uncertain',
    since = 0
  let candidate: Phase = 'uncertain',
    streak = 0,
    first = 0
  return (event: Sample, time: number): MotionReading | undefined => {
    const dt = time - last
    if (dt >= 0 && dt < 0.045) return
    if (dt < 0 || dt > 0.65) {
      count = energy = gravity = streak = 0
      noisy = false
      start = windowStart = since = time
      phase = candidate = 'uncertain'
    }
    let magnitude = norm(event.acceleration)
    if (magnitude == null) {
      const total = norm(event.accelerationIncludingGravity)
      if (total == null || total < 3 || total > 20) return
      if (!gravity) gravity = total
      magnitude = Math.abs(total - gravity)
      gravity += (total - gravity) * Math.min(1, Math.max(0, dt) / 1.5)
    }
    const rotation = event.rotationRate
    if (rotation && Math.hypot(rotation.alpha ?? 0, rotation.beta ?? 0, rotation.gamma ?? 0) > 32)
      noisy = true
    if (magnitude > 2.6) noisy = true
    last = time
    energy += magnitude ** 2
    count++
    if (time - windowStart < 0.95) return
    const rms = Math.sqrt(energy / count)
    const next: Phase =
      noisy || count < 5 || rms > 1.3
        ? 'uncertain'
        : rms >= 0.13
          ? 'moving'
          : rms <= 0.075
            ? 'quiet'
            : 'uncertain'
    if (next !== candidate || streak === 0) {
      candidate = next
      streak = 0
      first = windowStart
    }
    streak++
    const stable = streak >= (next === 'moving' ? 2 : 3) ? next : 'uncertain'
    if (stable !== phase) {
      since = stable === 'uncertain' ? windowStart : first
      phase = stable
    }
    count = energy = 0
    noisy = false
    windowStart = time
    return { phase, since, time, started: start }
  }
}

type Status = 'waiting' | 'active' | 'unavailable' | 'permission' | 'denied' | 'asking' | 'hidden'
type MotionWindow = Pick<
  Window,
  'document' | 'addEventListener' | 'removeEventListener' | 'setInterval' | 'clearInterval'
>

export function watchMotion(
  update: (status: Status, reading?: MotionReading) => void,
  host: MotionWindow = window,
  clock = () => Date.now() / 1000,
) {
  let sample = motionSampler()
  let timer: number | undefined
  let last = 0
  function read(e: DeviceMotionEvent) {
    if (host.document.hidden) return
    const result = sample(e, clock())
    if (result) {
      last = result.time
      update('active', result)
    }
  }
  function stop() {
    host.removeEventListener('devicemotion', read)
    host.clearInterval(timer)
    timer = undefined
  }
  function start() {
    stop()
    if (host.document.hidden) return update('hidden')
    sample = motionSampler()
    last = clock()
    update('waiting')
    host.addEventListener('devicemotion', read)
    timer = host.setInterval(() => {
      if (clock() - last >= 6) {
        stop()
        update('unavailable')
      }
    }, 2000)
  }
  start()
  host.document.addEventListener('visibilitychange', start)
  return () => {
    stop()
    host.document.removeEventListener('visibilitychange', start)
  }
}

type MotionAccess = typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> }
export type SensorControl = {
  active: boolean
  detail: string
  prompt?: boolean
  disabled?: boolean
  toggle: () => void
}

export function useRideSensors(key: string | undefined, preferred: boolean) {
  const [override, setOverride] = useState<boolean>()
  const [status, setStatus] = useState<Status>('waiting')
  const [granted, setGranted] = useState(false)
  const [attempt, retry] = useState(0)
  const latest = useRef<MotionReading | undefined>(undefined)
  const session = useRef(0)
  const api = window.isSecureContext ? (window.DeviceMotionEvent as MotionAccess | undefined) : undefined
  const enabled = override ?? preferred
  const needsTap = !!api?.requestPermission && !granted
  useEffect(() => {
    setOverride(undefined)
    setGranted(false)
    setStatus('waiting')
    return () => {
      session.current++
    }
  }, [key])
  useEffect(() => {
    latest.current = undefined
    if (!key || !enabled) return
    if (!api) return setStatus('unavailable')
    if (needsTap) return setStatus('permission')
    let last: Status | undefined
    const stop = watchMotion((state, sample) => {
      latest.current = sample
      if (state !== last) setStatus(state)
      last = state
    })
    return () => {
      stop()
      latest.current = undefined
    }
  }, [key, enabled, api, needsTap, attempt])
  const active = !!key && enabled && !!api && !needsTap && status !== 'unavailable'
  async function toggle() {
    if (!key || status === 'asking') return
    if (active) {
      setOverride(false)
      return
    }
    if (!api) return
    if (needsTap) {
      const token = session.current
      setStatus('asking')
      try {
        const result = await api.requestPermission!()
        if (token !== session.current) return
        if (result !== 'granted') return setStatus('denied')
        setGranted(true)
      } catch {
        if (token === session.current) setStatus('denied')
        return
      }
    }
    setOverride(true)
    retry((n) => n + 1)
  }
  const reading = key && active && status === 'active' ? latest.current : undefined
  const detail = !api
    ? tr('Capteurs indisponibles dans ce navigateur.')
    : !enabled
      ? tr('Utiliser les mouvements du téléphone en cas de perte de signal.')
      : status === 'asking'
        ? tr('Autorisation en attente…')
        : status === 'denied'
          ? tr('Accès refusé. Vérifie les autorisations du site puis réessaie.')
          : needsTap
            ? tr('Touche pour autoriser les capteurs de mouvement.')
            : status === 'unavailable'
              ? tr('Aucune mesure reçue. Touche pour réessayer.')
              : status === 'hidden'
                ? tr('Capteurs en pause.')
                : !reading
                  ? tr('Recherche des capteurs…')
                  : reading.phase === 'moving'
                    ? tr('Mouvement détecté · calcul sur ce téléphone.')
                    : reading.phase === 'quiet'
                      ? tr('Peu de vibrations · calcul sur ce téléphone.')
                      : tr('Capteurs actifs · analyse du mouvement.')
  const control: SensorControl = {
    active,
    detail,
    prompt: !!key && enabled && needsTap && status === 'permission',
    disabled: !key || !api || status === 'asking',
    toggle: () => void toggle(),
  }
  return { control, reading }
}
