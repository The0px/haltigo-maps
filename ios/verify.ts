import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const bundle = Bun.argv[2]
if (!bundle || !bundle.endsWith('Haltigo.app'))
  throw Error('Expected the path to the Haltigo.app product')

function propertyList(file: string) {
  const result = Bun.spawnSync(['plutil', '-convert', 'json', '-o', '-', file], {
    stdout: 'pipe',
    stderr: 'pipe',
  })
  if (result.exitCode !== 0) throw Error('Invalid property list at ' + file)
  return JSON.parse(result.stdout.toString()) as Record<string, unknown>
}

function check(valid: boolean, problem: string) {
  if (!valid) throw Error(problem)
}

// Keep all credential-bearing values out of the build report, including errors.
const app = propertyList(join(bundle, 'Info.plist'))
check(app.CFBundleIdentifier === 'app.haltigo.maps', 'Unexpected app identifier')
check(
  typeof app.GMSApiKey === 'string' && /^AIza[\w-]{35}$/.test(app.GMSApiKey),
  'Missing mobile map configuration',
)
check(
  app.NSSupportsLiveActivities === true &&
    Array.isArray(app.UIBackgroundModes) &&
    app.UIBackgroundModes.includes('location'),
  'Missing navigation capabilities',
)
check(!app.NSAppTransportSecurity, 'Transport security must be enabled for all domains')
check(
  app.NSLocationAlwaysAndWhenInUseUsageDescription === undefined,
  'Unexpected always-on location permission',
)
const live = propertyList(join(bundle, 'PlugIns/JourneyLive.appex/Info.plist'))
check(
  live.CFBundleIdentifier === 'app.haltigo.maps.JourneyLive' &&
    live.CFBundleVersion === app.CFBundleVersion &&
    live.CFBundleShortVersionString === app.CFBundleShortVersionString,
  'Live Activity does not match app',
)
check(!('GMSApiKey' in live) && !('UIBackgroundModes' in live), 'Unexpected extension data access')
for (const name of [
  'cities.json',
  'maps.json',
  'tunnel.json',
  'directions.json',
  'fleet.json',
  'fleet.bin',
  'phrases.json',
]) {
  const resource = readFileSync(join(bundle, name))
  check(
    resource.length > 0 && resource.equals(readFileSync(join('ios/Generated', name))),
    'Invalid bundled resource ' + name,
  )
}
const privacy = propertyList(join(bundle, 'PrivacyInfo.xcprivacy'))
check(privacy.NSPrivacyTracking === false, 'Unexpected tracking setting')
check(
  statSync(join(bundle, 'GoogleMaps_GoogleMapsTarget.bundle')).isDirectory(),
  'Missing Google Maps resources',
)
for (const lang of ['fr', 'nl', 'de']) {
  const usage = propertyList(join(bundle, lang + '.lproj/InfoPlist.strings'))
  check(
    Boolean(usage.NSLocationWhenInUseUsageDescription && usage.NSMotionUsageDescription),
    'Missing permission descriptions for ' + lang,
  )
}
if (bundle.includes('Release-')) {
  const executable = readFileSync(join(bundle, 'Haltigo'))
  check(
    !executable.includes('-LocalAPI') && !executable.includes('-FreshProfile'),
    'Test controls in production',
  )
}
console.log('Verified Haltigo for iOS, map configuration, Live Activity and resources in fr, nl and de.')
