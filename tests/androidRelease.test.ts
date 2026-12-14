import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPair, SignJWT } from 'jose'
import { AndroidRelease } from '../server/androidRelease'

test('seul le workflow Android de main peut annoncer un numéro plus récent', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'mytec-version-'))
  try {
    const file = join(temp, 'version')
    const { privateKey, publicKey } = await generateKeyPair('RS256')
    const releases = new AndroidRelease(file, async () => publicKey)
    const claims = {
      iss: 'https://token.actions.githubusercontent.com',
      aud: 'https://haltigo.app/api/android/0.1.2',
      repository_id: '1494289446',
      repository: 'The0px/haltigo-maps',
      repository_visibility: 'public',
      ref: 'refs/heads/main',
      event_name: 'push',
      workflow_ref: 'The0px/haltigo-maps/.github/workflows/android.yml@refs/heads/main',
    }
    const token = async (change: Record<string, unknown> = {}, key = privateKey) =>
      'Bearer ' +
      (await new SignJWT({ ...claims, ...change })
        .setProtectedHeader({ alg: 'RS256' })
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(key))
    const good = await token()
    expect(await releases.announce('0.1.2', null)).toBe(false)
    expect(await releases.announce('0.1.3', good)).toBe(false)
    expect(
      await releases.announce('0.1.2', await token({}, (await generateKeyPair('RS256')).privateKey)),
    ).toBe(false)
    for (const change of [
      { repository: 'other/app' },
      { repository_id: '0' },
      { ref: 'refs/heads/topic' },
      { event_name: 'pull_request' },
      { workflow_ref: 'other' },
      { repository_visibility: 'private' },
      { repository_visibility: undefined },
      { event_name: 'pull_request_target' },
      { iss: 'https://example.net' },
    ])
      expect(await releases.announce('0.1.2', await token(change))).toBe(false)
    expect(await releases.announce('0.1.2', good)).toBe(true)
    expect(await releases.announce('0.1.2', good)).toBe(true)
    expect(
      await releases.announce('0.1.1', await token({ aud: claims.aud.replace('0.1.2', '0.1.1') })),
    ).toBe(false)
    expect(readFileSync(file, 'utf8')).toBe('0.1.2')
    expect(new AndroidRelease(file).current).toEqual({ version: '0.1.2', code: 1002 })
    expect(releases.forOrigin(true)).toEqual(releases.current)
    expect(
      await releases.announce('0.2.0', await token({ aud: claims.aud.replace('0.1.2', '0.2.0') })),
    ).toBe(true)
    expect(releases.forOrigin(true)).toEqual({ version: '0.1.7', code: 1007 })
    expect(releases.forOrigin(false)).toEqual({ version: '0.2.0', code: 2000 })
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})
