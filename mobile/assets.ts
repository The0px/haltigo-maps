import { mkdir, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mapLimits, mapDay, mapWindow } from '../shared/mapBudget'
import { cities } from '../client/regions'
import { riderGuide } from './riderGuide'
import { fleetFiles } from './fleet'

export async function nativeAssets(output: string) {
  await mkdir(output, { recursive: true })
  await fleetFiles(output)
  await Bun.write(join(output, 'guide.json'), JSON.stringify(riderGuide))
  const [daily, maximum] = mapLimits.directions.device
  await Bun.write(
    join(output, 'directions.json'),
    JSON.stringify({ daily, maximum, day: mapDay / 1000, window: mapWindow / 1000 }),
  )
  await Bun.write(
    join(output, 'cities.json'),
    JSON.stringify(Object.entries(cities).map(([id, city]) => ({ id, ...city }))),
  )
  const rules = (await Bun.file('mobile/maps.json').json()) as { elementType: string }[]
  await copyFile('mobile/maps.json', join(output, 'maps.json'))
  // Native SDKs ignore the system night palette when JSON styling is set.
  // Apply the same quiet background and label rules on both platforms.
  const underground = [
    { elementType: 'geometry', stylers: [{ color: '#152337' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#a7bed0' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: '#152337' }] },
    ...rules.filter((rule) => rule.elementType.startsWith('labels')),
    ...Object.entries({
      'poi.park': '#123738',
      road: '#34465b',
      'road.highway': '#41546a',
      'transit.line': '#657791',
      water: '#09283d',
    }).map(([featureType, color]) => ({ featureType, elementType: 'geometry', stylers: [{ color }] })),
  ]
  await Bun.write(join(output, 'tunnel.json'), JSON.stringify(underground))
}
