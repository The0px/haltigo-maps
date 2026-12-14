import { createHash, ECDH } from 'node:crypto'
import { generateRequestDetails, type PushSubscription, type VapidKeys } from 'web-push'
import type { PushMessage } from '../shared/notifications'
import { PublicError } from './places'

function bytes(key: unknown, length: number) {
  if (typeof key !== 'string' || !/^[\w-]+$/.test(key)) return
  const data = Buffer.from(key, 'base64url')
  if (data.length === length && data.toString('base64url') === key) return data
}

// The browser supplies a capability URL. Accept only the push providers and
// paths we support, and never follow a redirect with a signed request.
export function parseSubscription(input: unknown): PushSubscription {
  const sub = input as Partial<PushSubscription> | null
  const endpoint = sub?.endpoint
  const keys = sub?.keys
  const invalid = new PublicError('Abonnement aux notifications invalide. Réactive les notifications.')
  if (!keys || typeof endpoint !== 'string' || endpoint.length > 2048) throw invalid
  const url = URL.parse(endpoint)
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    url.search ||
    url.href !== endpoint
  )
    throw invalid
  const path = url.pathname
  const allowed =
    (url.hostname === 'fcm.googleapis.com' && /^\/(?:fcm\/send|wp)\/[\w:-]{12,}$/.test(path)) ||
    (url.hostname === 'updates.push.services.mozilla.com' &&
      /^\/wpush\/v[12]\/[\w-]{12,}$/.test(path)) ||
    (url.hostname === 'web.push.apple.com' && /^\/[\w-]{12,}$/.test(path))
  if (!allowed) throw new PublicError('Service de notifications non pris en charge. Essaie dans Chrome.')
  const point = bytes(keys.p256dh, 65)
  if (!point || point[0] !== 4 || !bytes(keys.auth, 16)) throw invalid
  try {
    ECDH.convertKey(point, 'prime256v1')
  } catch {
    throw invalid
  }
  return { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } }
}

export function deviceId(subscription: PushSubscription) {
  return createHash('sha256').update(subscription.endpoint).digest('hex')
}
export type SendResult = 'sent' | 'retry' | 'invalid'
export type Sender = (target: PushSubscription, message: PushMessage, ttl: number) => Promise<SendResult>

export function webPushSender(
  keys: VapidKeys,
  origin: string,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Sender {
  return async (subscription, message, ttl) => {
    try {
      const target = parseSubscription(subscription)
      const details = generateRequestDetails(target, JSON.stringify(message), {
        TTL: ttl,
        urgency: 'high',
        topic: message.test ? 'haltigo-test' : 'haltigo-stop',
        contentEncoding: 'aes128gcm',
        vapidDetails: { subject: origin, ...keys },
      })
      const response = await request(target.endpoint, {
        method: 'POST',
        headers: details.headers,
        body: new Uint8Array(details.body),
        redirect: 'error',
        signal: AbortSignal.timeout(6500),
      })
      void response.body?.cancel().catch(() => undefined)
      if (response.ok) return 'sent'
      if (response.status === 408 || response.status === 429 || response.status >= 500) return 'retry'
      return 'invalid'
    } catch (error) {
      return error instanceof PublicError ? 'invalid' : 'retry'
    }
  }
}
