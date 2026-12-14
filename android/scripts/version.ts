import { appendFile, writeFile } from 'node:fs/promises'
import baseline from '../version.json'

export type Release = { tag: string; sha: string; draft?: boolean; preview?: boolean }

// This encoding leaves room for 1,000 patch and 1,000 minor versions per major.
export function androidVersion(version: string) {
  if (!/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(version))
    throw Error('Expected a numeric major.minor.patch version')
  const [major, minor, patch] = version.split('.').map(Number)
  const code = major * 1000000 + minor * 1000 + patch
  if (code <= 0 || code > 2100000000) throw Error('Android versionCode is outside the installable range')
  return { version, code }
}

export function nextRelease(releases: Release[], sha: string, requested = '') {
  const minimum = androidVersion(baseline.version)
  if (minimum.code !== baseline.code) throw Error('Check android/version.json')
  const android = releases.filter((r) => r.tag.startsWith('android-v') && !r.preview)
  const existing = android
    .filter((r) => !r.draft)
    .map((r) => ({ ...androidVersion(r.tag.slice(9)), sha: r.sha }))
    .sort((a, b) => b.code - a.code)
  if (existing.some((r) => r.sha === sha && (!requested || requested === r.version))) return
  const latest = existing[0]
  const code = Math.max(minimum.code, (latest?.code ?? 0) + 1)
  const automatic = [Math.floor(code / 1000000), Math.floor(code / 1000) % 1000, code % 1000].join('.')
  const next = androidVersion(requested || automatic)
  if (next.code < code) throw Error('Version must increase monotonically')
  if (android.some((r) => r.tag === 'android-v' + next.version))
    throw Error('This tag already has a release or draft')
  return next
}

if (import.meta.main) {
  const {
    GITHUB_OUTPUT: output,
    GITHUB_REPOSITORY: repo,
    GITHUB_SHA: sha,
    REQUESTED_VERSION: request,
  } = process.env
  if (!output || !repo || !sha) throw Error('Run this step from the Android Actions workflow')
  const result = Bun.spawnSync(
    ['gh', 'api', '--paginate', '--slurp', 'repos/' + repo + '/releases?per_page=100'],
    { stdout: 'pipe', stderr: 'inherit' },
  )
  if (!result.success) throw Error('Unable to read private releases')
  const pages: { tag_name: string; target_commitish: string; draft: boolean; prerelease: boolean }[][] =
    JSON.parse(result.stdout.toString())
  const releases = pages
    .flat()
    .map((r) => ({ tag: r.tag_name, sha: r.target_commitish, draft: r.draft, preview: r.prerelease }))
  const version = nextRelease(releases, sha, request?.trim())
  if (version) {
    await writeFile('android/version.json', JSON.stringify(version) + '\n')
    await appendFile(output, 'version=' + version.version + '\ncode=' + version.code + '\n')
    console.log('Preparing Android ' + version.version + ' (' + version.code + ')')
  } else console.log('This commit has already been published.')
}
