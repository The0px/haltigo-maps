import { describe, expect, test } from 'bun:test'
import { margins, preferencesFor } from '../client/preferences'
import { station, tt } from './network'

describe('Paramètres de Haltigo Maps', () => {
  const defaults = preferencesFor(tt)
  test('l’accueil garde le direct par défaut, sans simulation ni alertes automatiques', () => {
    expect(defaults).toEqual({
      homeStation: station('Palais').id,
      homeLine: '',
      margin: 60,
      pace: 'normal',
      threeD: true,
      googleMaps: true,
      tunnelMode: true,
      stationLabels: true,
      autoPreview: false,
      sensors: true,
      walkCompass: true,
      reduceMotion: false,
      notifications: false,
      background: false,
      voice: false,
      keepAwake: true,
      alertMode: 'all',
    })
    for (const margin of margins) expect(preferencesFor(tt, { margin }).margin).toBe(margin)
  })
  test('retient uniquement un réseau d’accueil reconnu et laisse l’aperçu au choix du voyageur', () => {
    expect(preferencesFor(tt, { homeOperator: 'sncb' }).homeOperator).toBe('sncb')
    expect(preferencesFor(tt, { homeOperator: '???' }).homeOperator).toBeUndefined()
    expect(preferencesFor(tt, { autoPreview: true }).autoPreview).toBeTrue()
  })
  test('les préférences peuvent être relues telles quelles dans le navigateur', () => {
    const saved = {
      homeStation: station('Waterloo').id,
      homeLine: 'M2',
      margin: 180,
      pace: 'relaxed',
      threeD: false,
      googleMaps: false,
      tunnelMode: false,
      stationLabels: false,
      autoPreview: false,
      sensors: false,
      walkCompass: false,
      reduceMotion: true,
      notifications: true,
      background: true,
      voice: true,
      keepAwake: false,
      alertMode: 'arrival',
    } as const
    expect(preferencesFor(tt, JSON.parse(JSON.stringify(saved)))).toEqual(saved)
    expect(preferencesFor(tt, { pace: 'brisk', margin: 0 })).toMatchObject({ pace: 'brisk', margin: 0 })
  })
  test('une station supprimée ou incompatible est remplacée par une station de la ligne choisie', () => {
    for (const homeStation of ['station-inconnue', station('Fontaine').id]) {
      const chosen = preferencesFor(tt, { homeStation, homeLine: 'M3', margin: 300 })
      expect(tt.data.stations[chosen.homeStation].lines).toContain('M3')
      expect(chosen.homeLine).toBe('M3')
      expect(chosen.margin).toBe(300)
    }
  })
  test('le stockage local corrompu ne peut pas activer les notifications', () => {
    for (const raw of [
      null,
      [],
      42,
      true,
      'oui',
      {
        homeStation: 'test',
        homeLine: 'fantôme',
        margin: -10,
        pace: 'course',
        notifications: 'oui',
        background: true,
        voice: 1,
        reduceMotion: 1,
        keepAwake: 'non',
        alertMode: 'always',
      },
    ])
      expect(preferencesFor(tt, raw)).toEqual(defaults)
  })
})
