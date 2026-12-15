import { googleMapPolicy } from '../../shared/googlePolicy'
import { createHash } from 'node:crypto'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import release from '../version.json'

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
if (!sdk) throw Error('Set ANDROID_HOME first')
const tools = join(sdk, 'build-tools', process.env.MYTEC_BUILD_TOOLS ?? '36.0.0')
const apk = 'android/app/build/outputs/apk/release/app-release.apk'
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const certificate = 'd0f213b56d7e68f5176c661db70059b5e6bb58816dda45b132f347df4a5368e9'

function run(...cmd: string[]) {
  const result = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe', maxBuffer: 32 * 1024 * 1024 })
  if (!result.success) throw Error('Failed to inspect release with ' + cmd[0])
  return result.stdout
}

const signed = run(join(tools, 'apksigner'), 'verify', '--verbose', '--print-certs', apk).toString()
if (
  !signed.includes('Signer #1 certificate SHA-256 digest: ' + certificate) ||
  !signed.includes('Verified using v3 scheme (APK Signature Scheme v3): true')
)
  throw Error('Unexpected release identity')
const manifest = run(join(tools, 'aapt'), 'dump', 'badging', apk).toString()
if (
  !manifest.includes(
    `name='com.nxtaigen.mytec' versionCode='${release.code}' versionName='${release.version}'`,
  ) ||
  !manifest.includes("targetSdkVersion:'36'") ||
  manifest.includes('application-debuggable')
)
  throw Error('Unexpected app, SDK or version')

const requested = Array.from(manifest.matchAll(/uses-permission[^:]*: name='([^']+)'/g), (m) => m[1])
const allowed = [
  'android.permission.INTERNET',
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACTIVITY_RECOGNITION',
  'com.google.android.gms.permission.ACTIVITY_RECOGNITION',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.POST_PROMOTED_NOTIFICATIONS',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
  'android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE',
  'android.permission.BLUETOOTH',
  'android.permission.BLUETOOTH_ADMIN',
  'android.permission.BLUETOOTH_SCAN',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.BLUETOOTH_ADVERTISE',
  'com.nxtaigen.mytec.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION',
]
if (allowed.some((p) => !requested.includes(p)) || requested.some((p) => !allowed.includes(p)))
  throw Error('Review release permissions')
const files = run('unzip', '-Z1', apk).toString().trim().split('\n')
if (files.some((f) => /(^|\/)\.env|\.p12$|\.keystore$|password$|\.jks$|\.pem$/i.test(f)))
  throw Error('Unexpected private file')
if (files.some((f) => f.endsWith('/qa_loopback.xml'))) throw Error('Unexpected test configuration')
for (const name of [
  'metro.json',
  'geometry.json',
  'languages.json',
  'guide.json',
  'scenery.json',
  'foot.json',
  'fleet.json',
  'fleet.bin',
  'maps.json',
  'night.json',
  'tunnel.json',
  'directions.json',
  'cities.json',
]) {
  const packed = run('unzip', '-p', apk, 'assets/' + name)
  if (digest(packed) !== digest(await Bun.file('android/app/build/timetable/' + name).bytes()))
    throw Error('Stale or transformed timetable asset')
  if (name === 'fleet.bin') {
    if (packed.length === 0 || packed.length % 16) throw Error('Invalid 3D vehicle data')
  } else JSON.parse(packed.toString())
}
const notes = run('unzip', '-p', apk, 'assets/release-notes.md')
if (
  !notes.length ||
  digest(notes) !== digest(await Bun.file('android/app/build/timetable/release-notes.md').bytes())
)
  throw Error('Missing or outdated release notes')
for (const page of ['index.html', 'google.html', 'plans.html']) {
  const html = run('unzip', '-p', apk, 'assets/web/' + page)
  if (digest(html) !== digest(await Bun.file('android/app/build/frontend/web/' + page).bytes()))
    throw Error('Android and web entry points differ')
  for (const [, asset] of html.toString().matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    if (!files.includes('assets/web' + asset)) throw Error('Missing frontend asset')
  }
}
if (run('unzip', '-p', apk, 'assets/google-policy.txt').toString() !== googleMapPolicy)
  throw Error('Unexpected map frame policy')
if (/AIza[\w-]{35}/.test(run('unzip', '-p', apk, 'assets/web/assets/*.js').toString()))
  throw Error('Credentials must not be embedded in the web bundle')
const metadata = run(join(tools, 'aapt'), 'dump', 'xmltree', apk, 'AndroidManifest.xml').toString()
if (
  !metadata.includes('com.google.android.geo.API_KEY') ||
  new Set(metadata.match(/AIza[\w-]{35}/g)).size !== 1
)
  throw Error('Missing or ambiguous restricted Android SDK key')
const output = '.cache/android-release'
const file = 'Haltigo-Maps-' + release.version + '.apk'
await mkdir(output, { recursive: true })
await copyFile(apk, join(output, file))
const hash = digest(await Bun.file(join(output, file)).bytes())
await Bun.write(join(output, file + '.sha256'), hash + '  ' + file + '\n')
console.log('Verified release', file, hash)
