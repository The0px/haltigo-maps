import type { DataSource, LineInfo, Operator, TransitStop } from '../../shared/transit'
import type { Coord } from '../../shared/types'
import type { Language } from '../../shared/i18n'
import type { FeedId } from '../bmc'
import { resolve } from 'node:path'

export const feeds: Record<Operator, FeedId> = {
  sncb: 'nmbssncb',
  tec: 'tec',
  stib: 'stibmivb',
  delijn: 'delijn',
}
export const feedRoot = resolve(import.meta.dir, '../../.cache/gtfs')
export const feedPath = (operator: Operator) => resolve(feedRoot, operator + '-v1.sqlite')
export type Names = Partial<Record<Language, string>>
export interface StationData extends TransitStop {
  names: Names
  lineIds: number[]
  transfer?: number
}
export interface Platform {
  id: string
  station: number
  coord: Coord
  label?: string
}
export interface LineData extends LineInfo {
  routes: string[]
}
export interface PatternData {
  line: number
  head: string
  shape: string
  stops: number[]
  flags: number[]
  sequences: number[]
}
export interface Catalogue {
  source: DataSource
  stops: StationData[]
  platforms: Platform[]
  lines: LineData[]
  translations?: { routes: Record<string, Names>; heads: Record<string, Names> }
  transfers: [number, number, number][]
  calendar: Record<string, number[]>
  patterns: PatternData[]
}
export const stride = (p: PatternData) => 1 + 2 * p.stops.length
export const canBoard = (p: PatternData, i: number) => i < p.stops.length - 1 && !(p.flags[i] & 1)
export const canExit = (p: PatternData, i: number) => i > 0 && !(p.flags[i] & 2)
