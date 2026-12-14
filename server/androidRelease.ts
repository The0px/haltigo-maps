import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { androidVersion } from '../shared/androidVersion'

const issuer = 'https://token.actions.githubusercontent.com'
const repository = 'The0px/mytec'
const main = 'refs/heads/main'
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'), { timeoutDuration: 5000 })

// Only the version number crosses the boundary. The APK, private GitHub access
// and signing keys never go to the server. An assertion is valid for one tag.
export class AndroidRelease {
  private latest = androidVersion('0.1.0')

  constructor(
    private file: string,
    private key: JWTVerifyGetKey = keys,
  ) {
    try {
      const stored = androidVersion(readFileSync(file, 'utf8').trim())
      if (stored.code > this.latest.code) this.latest = stored
    } catch {
      /* No announcement persisted yet. */
    }
  }

  get current() {
    return this.latest
  }

  async announce(version: string, authorization: string | null) {
    const bearer = authorization?.match(/^Bearer ([A-Za-z0-9._-]{100,8192})$/)?.[1]
    if (!bearer) return false
    let release
    try {
      release = androidVersion(version)
      const audience = 'https://mytec.nxtaigen.com/api/android/' + version
      const { payload } = await jwtVerify(bearer, this.key, {
        issuer,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'iat'],
        maxTokenAge: '5m',
        clockTolerance: 5,
      })
      if (
        payload.aud !== audience ||
        payload.repository_id !== '1494289446' ||
        payload.repository !== repository ||
        payload.repository_visibility !== 'private' ||
        payload.ref !== main ||
        payload.workflow_ref !== repository + '/.github/workflows/android.yml@' + main ||
        (payload.event_name !== 'push' && payload.event_name !== 'workflow_dispatch')
      )
        return false
    } catch {
      return false
    }

    if (release.code < this.latest.code) return false
    if (release.code === this.latest.code) return true
    writeFileSync(this.file + '.tmp', release.version, { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    this.latest = release
    return true
  }
}
