import type { Network } from '../shared/types'

declare const __METRO_DIRECTORY__: Pick<Network, 'stations' | 'routes' | 'version' | 'published'>
export function metroDirectory() {
  return __METRO_DIRECTORY__
}
