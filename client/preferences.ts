import { isHomeCity, type HomeCity } from './regions'
import { tr } from '../shared/i18n'
import { operators, type Operator } from '../shared/transit'
import type { Timetable } from '../shared/metro'
import type { WalkingPace } from '../shared/types'
import { isWalkingPace, paceAdjustment } from '../shared/walking'

import type { AlertMode } from '../shared/notifications'
export type { AlertMode } from '../shared/notifications'
export type RideSettings = {
  notifications: boolean
  background: boolean
  voice: boolean
  keepAwake: boolean
  alertMode: AlertMode
}
export type MapSettings = {
  threeD: boolean
  googleMaps: boolean
  tunnelMode: boolean
  stationLabels: boolean
  reduceMotion: boolean
}
export type Preferences = MapSettings &
  RideSettings & {
    homeCity?: HomeCity
    homeOperator?: Operator
    homeStation: string
    homeLine: string
    margin: number
    pace: WalkingPace
    autoPreview: boolean
    sensors: boolean
    walkCompass: boolean
  }
export const margins = [0, 60, 120, 180, 300]
const paceLabels = {
  get relaxed() {
    return tr('Tranquille')
  },
  get normal() {
    return tr('Normale')
  },
  get brisk() {
    return tr('Rapide')
  },
}
export const paceOptions = () =>
  (Object.keys(paceAdjustment) as WalkingPace[]).map((value) => {
    const delta = paceAdjustment[value]
    return {
      value,
      label: paceLabels[value],
      detail: delta ? (delta > 0 ? '+' : '−') + Math.abs(delta) + (' ' + tr('% de temps')) : undefined,
    }
  })

export function googleEnabled(values: { googleMaps?: boolean; mapbox?: boolean }) {
  return (values.googleMaps ?? values.mapbox) !== false
}
export function preferencesFor(tt: Timetable, raw: unknown = {}): Preferences {
  const values = (raw && typeof raw === 'object' ? raw : {}) as Partial<Preferences> & {
    mapbox?: boolean
  }
  const homeLine = values.homeLine && tt.lines.includes(values.homeLine) ? values.homeLine : ''
  const stations = Object.values(tt.data.stations).filter((s) => !homeLine || s.lines.includes(homeLine))
  const station =
    stations.find((s) => s.id === values.homeStation) ??
    stations.find((s) => s.name === 'Palais') ??
    stations[0] ??
    Object.values(tt.data.stations)[0]
  return {
    ...(isHomeCity(values.homeCity) ? { homeCity: values.homeCity } : {}),
    ...(values.homeOperator && operators.includes(values.homeOperator)
      ? { homeOperator: values.homeOperator }
      : {}),
    homeStation: station.id,
    homeLine,
    margin: typeof values.margin === 'number' && margins.includes(values.margin) ? values.margin : 60,
    pace: isWalkingPace(values.pace) ? values.pace : 'normal',
    autoPreview: values.autoPreview === true,
    sensors: values.sensors !== false,
    walkCompass: values.walkCompass !== false,
    threeD: values.threeD !== false,
    googleMaps: googleEnabled(values),
    tunnelMode: values.tunnelMode !== false,
    stationLabels: values.stationLabels !== false,
    reduceMotion: values.reduceMotion === true,
    notifications: values.notifications === true,
    background: values.notifications === true && values.background === true,
    voice: values.voice === true,
    keepAwake: values.keepAwake !== false,
    alertMode: values.alertMode === 'arrival' ? 'arrival' : 'all',
  }
}
