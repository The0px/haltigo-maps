import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { nativeAssets } from '../mobile/assets'
import { nativeMessages } from '../android/scripts/translations'

const local = Bun.file('.cache/google-native.properties')
const key =
  process.env.GOOGLE_MAPS_IOS_KEY ??
  (!process.env.GITHUB_ACTIONS && (await local.exists())
    ? (await local.text()).match(/^GOOGLE_MAPS_IOS_KEY=(\S+)$/m)?.[1]
    : '')
if (!key || !/^AIza[\w-]{35}$/.test(key))
  throw Error('Configure GOOGLE_MAPS_IOS_KEY with the app-restricted Google Maps iOS SDK key.')
await writeFile('ios/Secrets.xcconfig', 'GOOGLE_MAPS_IOS_KEY = ' + key + '\n', { mode: 0o600 })
await chmod('ios/Secrets.xcconfig', 0o600)
const assets = 'ios/Generated'
await nativeAssets(assets, 'ios')
await Bun.write(assets + '/phrases.json', JSON.stringify(nativeMessages))
const catalog = assets + '/Resources.xcassets'
const icon = catalog + '/AppIcon.appiconset'
const accent = catalog + '/AccentColor.colorset'
await mkdir(icon, { recursive: true })
await mkdir(accent, { recursive: true })
const info = { version: 1, author: 'xcode' }
async function meta(path: string, contents: object) {
  await Bun.write(path + '/Contents.json', JSON.stringify({ info, ...contents }))
}
await meta(catalog, {})
const symbol = catalog + '/HaltigoSymbol.imageset'
await mkdir(symbol, { recursive: true })
await Bun.write(symbol + '/mark.png', Bun.file('client/public/icon-512.png'))
await meta(symbol, { images: [{ filename: 'mark.png', idiom: 'universal', scale: '3x' }] })
const art = catalog + '/Belgium.imageset'
await mkdir(art, { recursive: true })
await Bun.write(art + '/Belgium.svg', Bun.file('shared/belgium.svg'))
await meta(art, {
  images: [{ filename: 'Belgium.svg', idiom: 'universal' }],
  properties: { 'preserves-vector-representation': true, 'template-rendering-intent': 'original' },
})
await meta(icon, {
  images: [{ filename: 'Haltigo.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
})
await meta(accent, {
  colors: [
    {
      idiom: 'universal',
      color: {
        'color-space': 'srgb',
        components: { red: '0.047', green: '0.342', blue: '0.845', alpha: '1.0' },
      },
    },
    {
      idiom: 'universal',
      appearances: [{ appearance: 'luminosity', value: 'dark' }],
      color: {
        'color-space': 'srgb',
        components: { red: '0.650', green: '0.825', blue: '1.000', alpha: '1.0' },
      },
    },
  ],
})
// Package the existing launcher artwork at Apple's universal asset size.
const r = Bun.spawnSync(
  ['sips', '-z', '1024', '1024', 'client/public/maskable-512.png', '--out', icon + '/Haltigo.png'],
  { stdout: 'ignore' },
)
if (r.exitCode !== 0) throw Error('Could not package the Haltigo icon')
// CI verifies the same checked-in project that opens in Xcode. Developers
// regenerate the project when changing source membership or capabilities.
if (!Bun.argv.includes('--assets-only')) {
  const project = Bun.spawnSync(['xcodegen', 'generate', '--spec', 'ios/project.yml'], {
    stdout: 'inherit',
    stderr: 'inherit',
  })
  if (project.exitCode !== 0) throw Error('XcodeGen failed')
}
