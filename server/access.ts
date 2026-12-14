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
export class RequestBudget {
  private buckets = new Map<string, number>()
  private minute = -1

  allows(path: string, address: string, now = Date.now()) {
    const limit =
      path === '/api/mapbox'
        ? 8
        : path === '/api/walk'
          ? 120
          : path === '/api/search'
            ? 45
            : path === '/api/push'
              ? 30
              : path === '/api/plans' || path === '/api/passages'
                ? 15
                : 0
    if (!limit) return true
    const minute = Math.floor(now / 60000)
    if (minute !== this.minute) {
      this.minute = minute
      this.buckets.clear()
    }
    const key = path + ':' + address
    const used = this.buckets.get(key) ?? 0
    if (used >= limit || (!used && this.buckets.size >= 4096)) return false
    this.buckets.set(key, used + 1)
    return true
  }
}
