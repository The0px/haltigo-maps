import { nativeAssets } from '../../mobile/assets'
import { googleMapPolicy } from '../../shared/googlePolicy'
import { releaseText } from '../../mobile/riderGuide'
import { nativeMessages } from './translations'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { stationEntrances } from '../../shared/stationAccess'
import { buildRails } from '../../client/map/railNetwork'
import { Timetable, colors, headsign, stationLabel } from '../../shared/metro'
import type { Network } from '../../shared/types'

const output = process.argv[2]
await mkdir(output, { recursive: true })
await nativeAssets(output, 'android')
await Bun.write(join(output, 'release-notes.md'), releaseText(nativeMessages))
await Bun.write(join(output, 'google-policy.txt'), googleMapPolicy)
await Bun.write(join(output, 'languages.json'), JSON.stringify(nativeMessages))
const file = 'data/metro.json.gz'
const raw = Bun.gunzipSync(await Bun.file(file).bytes())
const network: Network = await new Response(raw).json()
const rails = buildRails(new Timetable(network, undefined, network.published))
const geometry = {
  colors,
  stations: Object.fromEntries(
    Object.values(network.stations).map((station) => [
      station.id,
      { entrances: stationEntrances(station.id), label: stationLabel(station) },
    ]),
  ),
  patterns: rails.tracks.map((r, i) => {
    const pattern = network.patterns[i]
    return {
      line: pattern.line,
      stations: pattern.stops.map((id) => network.platforms[id].station),
      destination: pattern.destination,
      label: headsign(pattern),
      path: r.path.coords.map(([lon, lat]) => [Number(lon.toFixed(7)), Number(lat.toFixed(7))]),
      offsets: r.offsets.map((n) => Math.round(n * 10) / 10),
      tunnels: r.tunnels ?? [],
    }
  }),
}
// AAPT strips .gz from asset names. Let the APK compress the JSON assets.
await Bun.write(join(output, 'metro.json'), raw)
for (const name of ['scenery', 'foot']) {
  await Bun.write(
    join(output, name + '.json'),
    Bun.gunzipSync(await Bun.file('data/' + name + '.json.gz').bytes()),
  )
}
await Bun.write(join(output, 'geometry.json'), JSON.stringify(geometry))
