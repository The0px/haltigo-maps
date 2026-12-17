import type { Coord } from '../shared/types'
import { language, tr, type Language } from '../shared/i18n'
import type { TransitFilter } from '../shared/transit'

export const regions = ['wallonia', 'brussels', 'flanders'] as const
export type Region = (typeof regions)[number]
function center(region: Region, coord: Coord, fr: string, nl = fr, de = fr, en = fr) {
  return { region, coord, names: { fr, nl, de, en } }
}
// Public interchanges, never coordinates from a phone. Keep the historic view in Charleroi.
export const cities = {
  charleroi: center('wallonia', [4.445, 50.4107], 'Charleroi'),
  liege: center('wallonia', [5.56723, 50.62399], 'Liège', 'Luik', 'Lüttich'),
  namur: center('wallonia', [4.86251, 50.46915], 'Namur', 'Namen'),
  mons: center('wallonia', [3.94206, 50.45401], 'Mons', 'Bergen'),
  wavre: center('wallonia', [4.60465, 50.71584], 'Wavre', 'Waver'),
  tournai: center('wallonia', [3.39772, 50.61279], 'Tournai', 'Doornik'),
  arlon: center('wallonia', [5.80928, 49.68036], 'Arlon', 'Aarlen', 'Arel'),
  verviers: center('wallonia', [5.8535, 50.58702], 'Verviers'),
  eupen: center('wallonia', [6.03844, 50.63511], 'Eupen'),
  brussels: center('brussels', [4.35678, 50.84542], 'Bruxelles', 'Brussel', 'Brüssel', 'Brussels'),
  antwerp: center('flanders', [4.4211, 51.21532], 'Anvers', 'Antwerpen', 'Antwerpen', 'Antwerp'),
  gent: center('flanders', [3.71021, 51.03546], 'Gand', 'Gent', 'Gent', 'Ghent'),
  brugge: center('flanders', [3.21697, 51.19716], 'Bruges', 'Brugge', 'Brügge'),
  leuven: center('flanders', [4.71605, 50.88165], 'Louvain', 'Leuven', 'Löwen', 'Leuven'),
  hasselt: center('flanders', [5.32666, 50.93085], 'Hasselt'),
  mechelen: center('flanders', [4.48375, 51.01786], 'Malines', 'Mechelen', 'Mechelen', 'Mechelen'),
  oostende: center('flanders', [2.92675, 51.22758], 'Ostende', 'Oostende', 'Ostende', 'Ostend'),
  kortrijk: center('flanders', [3.26375, 50.8242], 'Courtrai', 'Kortrijk', 'Kortrijk', 'Kortrijk'),
}
export type HomeCity = keyof typeof cities
export const isHomeCity = (value: unknown): value is HomeCity =>
  typeof value === 'string' && Object.hasOwn(cities, value)
export const cityIds = Object.keys(cities) as HomeCity[]
export const cityName = (id: HomeCity) => cities[id].names[language()]
export const regionName = (region: Region) =>
  tr(({ wallonia: 'Wallonie', brussels: 'Bruxelles-Capitale', flanders: 'Flandre' } as const)[region])
export function homeFor(
  lang: Language,
  region: Region = lang === 'nl' ? 'flanders' : 'wallonia',
): HomeCity {
  if (region === 'brussels') return 'brussels'
  if (region === 'flanders') return 'antwerp'
  return lang === 'de' ? 'eupen' : 'charleroi'
}
export function localMap(filter: TransitFilter, home: HomeCity = 'charleroi'): Coord {
  const { operator, mode } = filter
  const { region, coord } = cities[home]
  if (operator === 'stib') return cities.brussels.coord
  if (operator === 'tec' && mode === 'tram') return cities.liege.coord
  if (operator === 'tec' && mode === 'metro') return cities.charleroi.coord
  if (operator === 'tec' && region !== 'wallonia') return cities.charleroi.coord
  if (mode === 'metro' && home !== 'charleroi') return cities.brussels.coord
  if (mode === 'tram' && region === 'wallonia' && operator !== 'delijn') return cities.liege.coord
  if (
    mode === 'tram' &&
    (operator === 'delijn' || region === 'flanders') &&
    !['gent', 'antwerp', 'oostende'].includes(home)
  )
    return cities.gent.coord
  if (operator === 'delijn' && region !== 'flanders') return cities.gent.coord
  return coord
}
