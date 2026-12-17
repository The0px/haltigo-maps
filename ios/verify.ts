import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const bundle = Bun.argv[2]
const unsigned = Bun.argv[3] === '--unsigned'
if (!bundle || !bundle.endsWith('Haltigo.app'))
  throw Error('Expected the path to the Haltigo.app product')

function propertyList(file: string, key?: string) {
  const select = key ? ['-extract', key] : ['-convert']
  const result = Bun.spawnSync(['plutil', ...select, 'json', '-o', '-', file], {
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
    app.UIBackgroundModes.includes('location') &&
    app.UIBackgroundModes.includes('bluetooth-central') &&
    app.UIBackgroundModes.includes('bluetooth-peripheral') &&
    typeof app.NSBluetoothAlwaysUsageDescription === 'string' &&
    typeof (app.NSLocationTemporaryUsageDescriptionDictionary as Record<string, unknown> | undefined)
      ?.Navigation === 'string',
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
  'guide.json',
  'maps.json',
  'night.json',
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
for (const lang of ['fr', 'nl', 'de', 'en']) {
  const usage = propertyList(join(bundle, lang + '.lproj/InfoPlist.strings'))
  check(
    Boolean(
      usage.NSLocationWhenInUseUsageDescription &&
      usage.NSMotionUsageDescription &&
      usage.NSBluetoothAlwaysUsageDescription &&
      usage.Navigation,
    ),
    'Missing permission descriptions for ' + lang,
  )
}
if (unsigned) {
  const build = Bun.argv[4]
  const archive = resolve(bundle, '../../..')
  check(archive.endsWith('.xcarchive'), 'Unexpected Xcode archive location')
  // The archive also contains a creation date which has no JSON representation.
  const product = propertyList(join(archive, 'Info.plist'), 'ApplicationProperties')
  check(
    product.CFBundleIdentifier === app.CFBundleIdentifier &&
      product.CFBundleVersion === build &&
      app.CFBundleVersion === build &&
      product.CFBundleShortVersionString === app.CFBundleShortVersionString &&
      !product.Team &&
      !product.SigningIdentity,
    'Unexpected version or signing metadata in the public archive',
  )
  check(
    app.ITSAppUsesNonExemptEncryption === false,
    'Check the encryption declaration before distribution',
  )
  for (const target of [app, live]) {
    check(target.DTPlatformName === 'iphoneos', 'Expected a device build')
    check(target.MinimumOSVersion === '26.0', 'Unexpected deployment target')
  }
  check(
    live.NSExtension != null &&
      (live.NSExtension as Record<string, unknown>).NSExtensionPointIdentifier ===
        'com.apple.widgetkit-extension',
    'Unexpected extension type',
  )
  for (const binary of ['Haltigo', 'PlugIns/JourneyLive.appex/JourneyLive']) {
    check((statSync(join(bundle, binary)).mode & 0o111) !== 0, 'Missing executable')
  }
  // Only Apple's public SDK signature may be present. Never package personal
  // provisioning data, signing keys or project configuration from the Mac.
  for (const item of readdirSync(archive, { recursive: true, encoding: 'utf8' })) {
    check(!lstatSync(join(archive, item)).isSymbolicLink(), 'Unexpected archive symlink')
    check(
      !/(^|\/)(_CodeSignature|\.env[^/]*|[^/]*\.(xcconfig|mobileprovision|provisionprofile|p8|p12|pfx|key|pem|jks|keystore|properties|cer))($|\/)/i.test(
        item,
      ),
      'Private file in the public archive',
    )
  }
}
if (unsigned || bundle.includes('Release-')) {
  const executable = readFileSync(join(bundle, 'Haltigo'))
  check(
    !executable.includes('-LocalAPI') && !executable.includes('-FreshProfile'),
    'Test controls in production',
  )
}
console.log(
  'Verified Haltigo for iOS, map configuration, Live Activity and resources in fr, nl, de and en.',
)
