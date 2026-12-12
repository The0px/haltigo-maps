import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'

type Environment = Record<string, string | undefined>

export function accessPolicy(env: Environment, dev = false, verificationKey?: JWTVerifyGetKey) {
  const local = dev || !env.MYTEC_MODE || env.MYTEC_MODE === 'local'
  if (local) {
    return {
      hostname: '127.0.0.1',
      publicOrigin: undefined,
      allows(_req: Request, url: URL) {
        return ['127.0.0.1', 'localhost'].includes(url.hostname)
      },
    }
  }

  const hostname = env.MYTEC_HOST?.trim().toLowerCase()
  const team = env.CF_ACCESS_TEAM_DOMAIN?.trim().toLowerCase()
  const audience = env.CF_ACCESS_AUD?.trim()
  if (
    env.MYTEC_MODE !== 'access' ||
    !hostname ||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(hostname) ||
    !team ||
    !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) ||
    !audience ||
    !/^[a-f0-9]{64}$/i.test(audience)
  ) {
    throw new Error('Configuration Cloudflare Access absente ou invalide.')
  }
  const issuer = 'https://' + team
  const keys = verificationKey ?? createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
  return {
    hostname: '0.0.0.0',
    publicOrigin: 'https://' + hostname,
    async allows(req: Request, url: URL) {
      if (url.hostname !== hostname) return false
      const token = req.headers.get('cf-access-jwt-assertion')
      if (!token) return false
      try {
        await jwtVerify(token, keys, {
          issuer,
          audience,
          algorithms: ['RS256'],
          requiredClaims: ['exp'],
        })
        return true
      } catch {
        return false
      }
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
