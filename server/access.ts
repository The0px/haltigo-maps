import { createHmac, randomBytes } from 'node:crypto'

type Environment = Record<string, string | undefined>

export function accessPolicy(env: Environment, dev = false) {
  if (dev || !env.MYTEC_MODE || env.MYTEC_MODE === 'local') {
    return {
      hostname: '127.0.0.1',
      publicOrigin: undefined,
      legacyOrigin: undefined,
      aliasOrigin: undefined,
      allows(url: URL) {
        return ['127.0.0.1', 'localhost'].includes(url.hostname)
      },
    }
  }

  const previous = env.MYTEC_HOST?.trim().toLowerCase()
  const hostname = env.HALTIGO_HOST?.trim().toLowerCase() ?? previous
  const alias = env.HALTIGO_ALIAS?.trim().toLowerCase()
  const valid = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
  if (
    env.MYTEC_MODE !== 'public' ||
    !hostname ||
    !valid.test(hostname) ||
    (previous && !valid.test(previous)) ||
    (alias && (!valid.test(alias) || alias === previous || alias === hostname))
  ) {
    throw new Error('Domaine public Haltigo Maps absent ou invalide.')
  }
  return {
    hostname: '0.0.0.0',
    publicOrigin: 'https://' + hostname,
    aliasOrigin: alias ? 'https://' + alias : undefined,
    legacyOrigin: previous && previous !== hostname ? 'https://' + previous : undefined,
    allows(url: URL) {
      return (
        url.hostname === hostname ||
        (!!previous && url.hostname === previous) ||
        (!!alias && url.hostname === alias)
      )
    },
  }
}

// Old APKs still contact the former host directly. Validate the incoming host
// before resolving the HTTPS origin behind the reverse proxy. Never copy a
// forwarded hostname or a user-supplied redirect target into Location.
export function routeOrigin(policy: ReturnType<typeof accessPolicy>, url: URL, method: string) {
  if (!policy.allows(url)) return
  const origin = policy.publicOrigin ? 'https://' + url.hostname : url.origin
  const legacy = origin === policy.legacyOrigin
  const entry =
    (method === 'GET' || method === 'HEAD') && (url.pathname === '/' || url.pathname === '/index.html')
  const alias = origin === policy.aliasOrigin
  if (alias && !entry) return
  const redirect = (legacy || alias) && entry ? policy.publicOrigin + '/' : undefined
  return { origin, legacy, redirect }
}

export function acceptsOrigin(req: Request, origin: string, dev: boolean) {
  const source = req.headers.get('origin')
  return (
    req.headers.get('sec-fetch-site') !== 'cross-site' &&
    (!source || source === origin || (dev && /^http:\/\/(127\.0\.0\.1|localhost):5173$/.test(source)))
  )
}

// Keep a bounded, short-lived budget for expensive requests. Live data is shared
// across clients and already has a separate provider quota.
const limits = new Map([
  ['/api/transit', 100],
  ['/api/transit/plan', 12],
  ['/api/google-map', 8],
  ['/api/google-search', 20],
  ['/api/walk', 120],
  ['/api/search', 45],
  ['/api/push', 30],
  ['/api/ride-share', 72],
  ['/api/passages', 15],
])
export class RequestBudget {
  private buckets = new Map<string, number>()
  private minute = -1
  private salt = randomBytes(32)
  private expiry?: ReturnType<typeof setTimeout>

  allows(path: string, address: string, now = Date.now()) {
    const limit = limits.get(path)
    if (!limit) return true
    const minute = Math.floor(now / 60000)
    if (minute !== this.minute) {
      this.minute = minute
      this.buckets.clear()
      this.salt = randomBytes(32)
      clearTimeout(this.expiry)
      this.expiry = setTimeout(
        () => {
          this.buckets.clear()
        },
        60000 - (now % 60000),
      )
      this.expiry.unref()
    }
    // The limit counts requests within one minute only. Never retain the
    // remote address or provide a stable identifier across windows.
    const key = path + ':' + createHmac('sha256', this.salt).update(address).digest('hex')
    const used = this.buckets.get(key) ?? 0
    if (used >= limit || (!used && this.buckets.size >= 4096)) return false
    this.buckets.set(key, used + 1)
    return true
  }
}
