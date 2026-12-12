import { gunzipSync } from 'node:zlib'
import { bundledNetwork } from '../server/import'
import { Timetable, type Visit } from '../shared/metro'
import type { Network, Live, Observation } from '../shared/types'
import { localTime } from '../shared/time'
import { connections } from '../shared/journey'

export const network = JSON.parse(
  gunzipSync(await Bun.file(bundledNetwork).bytes()).toString(),
) as Network
export const day = '2026-12-13'
export const at = (time: string) => localTime(day, time)
export const morning = at('08:15')
export const tt = new Timetable(network, undefined, morning)
export function station(name: string) {
  const s = Object.values(network.stations).find((s) => s.name === name)
  if (!s) throw Error('Station introuvable ' + name)
  return s
}
export const access = (name: string, duration = 0) => ({
  station: station(name),
  distance: duration * 1.25,
  duration,
})
export const waterloo = {
  start: [access('Waterloo')],
  end: [access('Fontaine')],
  line: 'M2',
  margin: 60,
}
export const ride = connections(tt, morning, waterloo)[0].rides[0]
export const visit = (name: string) => ride.run.visits.find((v) => v.station.name === name)!
export const position = (v: Visit) => network.platforms[v.platform].coord
export const vehicle = (v: Visit): Observation => ({
  id: 'tram-test',
  trip: ride.run.trip.id,
  date: day,
  time: v.departure,
  coord: position(v),
  stop: v.platform,
  status: 1,
  line: 'M2',
})
export function feeds(timestamp = morning): Live {
  return {
    standard: true,
    alerts: { timestamp, items: [] },
    updates: { timestamp, items: [] },
    vehicles: { timestamp, items: [] },
  }
}
