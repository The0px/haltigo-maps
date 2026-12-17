export type Coord = [longitude: number, latitude: number]
export type Line = string
export interface Station {
  id: string
  name: string
  city: string
  coord: Coord
  lines: Line[]
}
export interface Platform {
  station: string
  coord: Coord
  label?: string
}
export interface Pattern {
  line: Line
  shape: string
  stops: string[]
  sequences: number[]
  destination: string
  noBoard: number[]
  noAlight: number[]
}
export interface Trip {
  id: string
  service: string
  pattern: number
  departures: number[]
  arrivals?: number[]
}
export interface Network {
  version: string
  published: number
  routes: Record<string, Line>
  calendar: Record<string, string[]>
  stations: Record<string, Station>
  platforms: Record<string, Platform>
  patterns: Pattern[]
  shapes: Record<string, Coord[]>
  trips: Trip[]
}
export interface Observation {
  id: string
  trip: string
  line: Line
  date?: string
  coord: Coord
  time: number
  bearing?: number
  speed?: number
  unchangedSince?: number
  stop?: string
  status?: number
  /** Zero-based target in this trip, only when both TEC stop fields agree. */
  segmentEnd?: number
}
export interface StopUpdate {
  seq?: number
  stop?: string
  state?: number
  arrival?: number
  departure?: number
  delay?: number
}
export interface Update {
  trip: string
  date?: string
  cancelled: boolean
  delay?: number
  stops: StopUpdate[]
}
export interface Alert {
  id: string
  translations?: Partial<Record<'nl' | 'de' | 'en', { title?: string; detail?: string }>>
  title: string
  detail: string
  link?: string
  lines: Line[]
  stations: string[]
  trips: { id: string; date?: string }[]
  periods: { start?: number; end?: number }[]
  cancelled: boolean
}
export interface Feed<T> {
  timestamp: number
  items: T[]
  error?: 'quota' | 'access' | 'network'
}
export interface Live {
  vehicles: Feed<Observation>
  updates: Feed<Update>
  alerts: Feed<Alert>
  standard?: boolean
}
export interface Polling {
  scope: 'vps' | 'local' | 'anonymous'
  used: number
  limit: number
  positions: number
  updates: number
  alerts: number
  paused?: 'quota' | 'access'
}
export interface LiveStatus {
  published: number
  revision: string
  nextPollMs: number
  polling: Polling
}
export type LiveReply = LiveStatus | (LiveStatus & Live)

export type PlaceKind =
  | 'street'
  | 'address'
  | 'building'
  | 'mall'
  | 'shop'
  | 'food'
  | 'culture'
  | 'civic'
  | 'health'
  | 'education'
  | 'sport'
  | 'park'
  | 'transport'
  | 'landmark'
  | 'locality'
export interface Place {
  name: string
  detail: string
  coord: Coord
  source: 'icar' | 'photon' | 'osm' | 'gps' | 'pin' | 'station' | 'google'
  kind?: PlaceKind
  approximate?: boolean
  station?: string
}
export type WalkingPace = 'relaxed' | 'normal' | 'brisk'
export interface WalkSummary {
  distance: number
  duration: number
}
export interface Step {
  type: string
  modifier?: string
  name: string
  distance: number
  coord: Coord
}
export interface Walk extends WalkSummary {
  source?: 'local' | 'osrm' | 'google'
  warnings?: string[]
  startGap?: number
  endGap?: number
  // Nearby public streets for the guidance inset. Pairs of endpoints in microdegrees.
  streets?: { roads: number[]; paths: number[] }
  path: Coord[]
  steps: Step[]
}
