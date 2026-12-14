type Environment = Record<string, string | undefined>

export function accessPolicy(env: Environment, dev = false) {
  if (dev || !env.MYTEC_MODE || env.MYTEC_MODE === 'local') {
    return {
      hostname: '127.0.0.1',
      publicOrigin: undefined,
      allows(url: URL) {
        return ['127.0.0.1', 'localhost'].includes(url.hostname)
      },
    }
  }

  const hostname = env.MYTEC_HOST?.trim().toLowerCase()
  if (
    env.MYTEC_MODE !== 'public' ||
    !hostname ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname)
  ) {
    throw new Error('Domaine public MyTEC absent ou invalide.')
  }
  return {
    hostname: '0.0.0.0',
    publicOrigin: 'https://' + hostname,
    allows(url: URL) {
      return url.hostname === hostname
    },
  }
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
