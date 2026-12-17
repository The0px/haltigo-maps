import { mkdir, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mapLimits, mapDay, mapWindow } from '../shared/mapBudget'
import { cities } from '../client/regions'
import { riderInfo } from '../shared/riderInfo'
import { languages } from '../shared/i18n'
import { greeting } from '../shared/greeting'
import { guideFor } from './riderGuide'
import { fleetFiles } from './fleet'

export async function nativeAssets(output: string, platform: 'android' | 'ios') {
  await mkdir(output, { recursive: true })
  await fleetFiles(output)
  await Bun.write(
    join(output, 'guide.json'),
    JSON.stringify({ ...guideFor(platform), greeting, info: languages.map(riderInfo) }),
  )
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
  const palettes = {
    night: {
      land: '#20232c',
      label: '#d3d9e8',
      park: '#193d36',
      road: '#414758',
      highway: '#56576a',
      rail: '#83889a',
      water: '#123d58',
    },
    tunnel: {
      land: '#152337',
      label: '#a7bed0',
      park: '#123738',
      road: '#34465b',
      highway: '#41546a',
      rail: '#657791',
      water: '#09283d',
    },
  }
  for (const [name, palette] of Object.entries(palettes)) {
    const layers = [
      { elementType: 'geometry', stylers: [{ color: palette.land }] },
      { elementType: 'labels.text.fill', stylers: [{ color: palette.label }] },
      { elementType: 'labels.text.stroke', stylers: [{ color: palette.land }] },
      ...rules.filter((rule) => rule.elementType.startsWith('labels')),
      ...Object.entries({
        'poi.park': palette.park,
        road: palette.road,
        'road.highway': palette.highway,
        'transit.line': palette.rail,
        water: palette.water,
      }).map(([featureType, color]) => ({ featureType, elementType: 'geometry', stylers: [{ color }] })),
    ]
    await Bun.write(join(output, name + '.json'), JSON.stringify(layers))
  }
}
