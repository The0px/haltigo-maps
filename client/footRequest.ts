import { tr, language } from '../shared/i18n'
import type { FootQuery } from '../shared/foot'
import type { Walk, WalkSummary } from '../shared/types'
import { offlineState } from './offline'
import { api } from './api'

type Result = Walk | (WalkSummary | null)[]
type Reply = { id: number; result?: Result; available: boolean }
let worker: Worker | undefined,
  id = 0,
  idle: number | undefined
const pending = new Map<number, (reply: Reply) => void>()

function stop() {
  worker?.terminate()
  worker = undefined
  window.clearTimeout(idle)
  for (const [id, finish] of pending) finish({ id, available: false })
}
function deviceWalk(query: FootQuery, signal: AbortSignal) {
  signal.throwIfAborted()
  window.clearTimeout(idle)
  if (!worker) {
    worker = new Worker(new URL('./foot.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Reply>) => pending.get(data.id)?.(data)
    worker.onerror = stop
    worker.onmessageerror = stop
  }
  const task = ++id
  const runner = worker
  return new Promise<Result>((resolve, reject) => {
    const abort = () => finish({ id: task, available: false })
    function finish({ available, result }: Reply) {
      pending.delete(task)
      signal.removeEventListener('abort', abort)
      window.clearTimeout(timer)
      if (!pending.size && worker) idle = window.setTimeout(stop, 30000)
      if (signal.aborted) reject(signal.reason)
      else if (result) resolve(result)
      else
        reject(
          Error(
            available
              ? tr('Ce chemin sort de la zone disponible hors ligne.')
              : tr(
                  'Le plan piéton local n’est pas encore disponible. Connecte-toi pour le télécharger.',
                ),
          ),
        )
    }
    const timer = window.setTimeout(stop, 14000)
    signal.addEventListener('abort', abort, { once: true })
    pending.set(task, finish)
    try {
      runner.postMessage({ id: task, query })
    } catch {
      stop()
    }
  })
}

export function footRequest(
  query: FootQuery & { mode: 'route' },
  signal: AbortSignal,
  googleMaps?: boolean,
): Promise<Walk>
export function footRequest(
  query: FootQuery & { mode: 'to' | 'from' },
  signal: AbortSignal,
): Promise<(WalkSummary | null)[]>
export async function footRequest(
  query: FootQuery,
  signal: AbortSignal,
  googleMaps = false,
): Promise<Result> {
  signal.throwIfAborted()
  const supported = typeof window !== 'undefined' && typeof Worker !== 'undefined'
  if (supported && navigator.onLine === false) return deviceWalk(query, signal)
  const backup = supported && offlineState() === 'ready'
  try {
    const timeout = AbortSignal.timeout(backup ? 6500 : 20000)
    return await api<Result>(
      'walk',
      googleMaps ? { ...query, googleMaps, language: language() } : query,
      AbortSignal.any([signal, timeout]),
    )
  } catch (error) {
    signal.throwIfAborted()
    if (supported && (backup || navigator.onLine === false)) {
      try {
        return await deviceWalk(query, signal)
      } catch (failure) {
        if (signal.aborted || navigator.onLine === false) throw failure
      }
    }
    throw error
  }
}
