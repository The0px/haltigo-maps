import { afterEach, describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import {
  detectLanguage,
  language,
  locale,
  localizedMessage,
  setLanguage,
  tr,
  translator,
} from '../shared/i18n'
import { chooseLanguage, startLanguage, receiveNativeLanguage } from '../client/language'
import { messages } from '../shared/messages'
import { previewAnnouncement } from '../shared/tracking'
import { dayLabel, localTime, clock, duration } from '../shared/time'
import { stepText } from '../shared/journey'
import { calendarMonth, shortDate } from '../client/calendar'
import { guidanceVoice } from '../client/voice'
import { VoiceTrial } from '../client/components/RunPanel'
import { Startup } from '../client/components/Startup'
import { placeDetail } from '../client/components/Planner'
import { paceOptions } from '../client/preferences'
import { day, morning, ride, visit } from './network'

afterEach(() => setLanguage('fr'))

describe('Haltigo Maps en Belgique', () => {
  test('choisit la première langue disponible et garde le français par défaut', () => {
    expect(detectLanguage(['es', 'NL_be', 'fr'])).toBe('nl')
    expect(detectLanguage(['de-DE', 'fr-BE'])).toBe('de')
    expect(detectLanguage(['it', 'fr-CA', 'nl'])).toBe('fr')
    expect(detectLanguage(['en-GB', 'nl'])).toBe('en')
    expect(detectLanguage([])).toBe('fr')
    expect(detectLanguage(['constructor'])).toBe('fr')
  })

  test('le choix reste local et suit le téléphone uniquement en mode automatique', () => {
    const browser = new EventTarget()
    const saved = new Map<string, string>()
    const doc = { documentElement: { lang: '' }, title: '', querySelector: () => null }
    const surroundings = {
      document: doc,
      window: browser,
      location: { pathname: '/' },
      navigator: { languages: ['en', 'nl-BE'] },
      localStorage: {
        getItem: (key: string) => saved.get(key) ?? null,
        setItem: (key: string, value: string) => saved.set(key, value),
      },
    }
    const original = Object.getOwnPropertyDescriptors(globalThis)
    let dispose: (() => void) | undefined
    try {
      for (const [name, value] of Object.entries(surroundings))
        Object.defineProperty(globalThis, name, { value, configurable: true })
      dispose = startLanguage()
      expect(doc.documentElement.lang).toBe('en-BE')
      expect(doc.title).toContain('Haltigo Maps · Beta')
      chooseLanguage('de')
      surroundings.navigator.languages = ['fr']
      browser.dispatchEvent(new Event('languagechange'))
      expect(language()).toBe('de')
      dispose()
      dispose = startLanguage()
      expect(doc.documentElement.lang).toBe('de-BE')
      expect(doc.title).toContain('Haltigo Maps · Beta')
      chooseLanguage('auto')
      expect(language()).toBe('fr')
      dispose()
      const sent: string[] = []
      dispose = startLanguage((setting) => sent.push(setting))
      receiveNativeLanguage('nl', 'de')
      expect(doc.documentElement.lang).toBe('nl-BE')
      receiveNativeLanguage('invalid', 'fr')
      expect(language()).toBe('nl')
      chooseLanguage('auto')
      expect(language()).toBe('de')
      expect(sent).toEqual(['auto'])
    } finally {
      dispose?.()
      for (const name of Object.keys(surroundings)) {
        const previous = original[name as keyof typeof original]
        if (previous) Object.defineProperty(globalThis, name, previous)
        else Reflect.deleteProperty(globalThis, name)
      }
    }
  })

  test('les traductions ont les mêmes paramètres et ne transforment pas les noms propres', () => {
    const placeholders = (text: string) => text.match(/\{\d+\}/g)?.sort() ?? []
    for (const [source, translations] of Object.entries(messages)) {
      for (const text of translations) {
        expect(text.trim().length).toBeGreaterThan(0)
        expect(placeholders(text)).toEqual(placeholders(source))
      }
    }
    expect(translator('en')('{0} vers {1} · {2}', 'M2', 'Palais', 'TEC')).toBe('M2 towards Palais · TEC')
    const de = translator('de'),
      nl = translator('nl')
    expect(de('Station du {0}', 'M2')).toBe('Haltestelle der Linie M2')
    expect(nl('Station du {0}', 'M2')).toBe('Halte van lijn M2')
    expect(nl('{0} vers {1} · {2}', 'M2', '{2}', 'TEC')).toBe('M2 richting {2} · TEC')
    expect(language()).toBe('fr')
    expect(localizedMessage('constructor')).toBe('constructor')
  })

  test('l’interface, le calendrier et la marche suivent la langue sans décaler le service', () => {
    const loading = () =>
      renderToStaticMarkup(
        createElement(Startup, {
          network: false,
          error: '',
          ready: false,
          retry() {},
          skip() {},
        }),
      )
    const walk = { name: 'Rue du Pont Neuf', type: 'turn', modifier: 'left' }
    setLanguage('nl')
    expect(locale()).toBe('nl-BE')
    expect(loading()).toContain('Netwerk laden')
    expect(paceOptions()[0].label).toBe('Rustig')
    expect(calendarMonth(day).title).toMatch(/december 2026/i)
    expect(dayLabel(day, morning)).toBe('Vandaag')
    expect(stepText(walk)).toBe('Ga links op Rue du Pont Neuf')
    expect(
      placeDetail({
        name: 'Rive Gauche',
        detail: 'Centre commercial · Charleroi',
        kind: 'mall',
        source: 'osm',
        coord: [4.44, 50.41],
      }),
    ).toBe('Winkelcentrum · Charleroi')
    setLanguage('de')
    expect(loading()).toContain('Netz wird geladen')
    expect(shortDate(day)).toBe('13.12.2026')
    expect(calendarMonth(day).title).toMatch(/Dezember 2026/)
    expect(dayLabel(day, morning)).toBe('Heute')
    expect(stepText(walk)).toBe('Gehe links auf Rue du Pont Neuf')
    expect(localTime(day, '08:15')).toBe(morning)
    expect(clock(morning)).toBe('08:15')
    expect(duration(490)).toBe('9 Min.')
    expect(localizedMessage('Le service ne répond pas. Réessaie dans un instant.')).toContain(
      'antwortet nicht',
    )
    setLanguage('fr')
    expect(loading()).toContain('Chargement du réseau')
    expect(tr('Paramètres')).toBe('Paramètres')
  })

  test('le bouton de test vocal inclut la ligne dans la langue choisie', () => {
    const render = () => renderToStaticMarkup(createElement(VoiceTrial, { line: 'M2', start() {} }))
    expect(render()).toContain('Essai vocal du M2')
    setLanguage('nl')
    expect(render()).toContain('Spraakbegeleiding voor M2 testen')
    expect(render()).toContain('Stemtest voor M2')
    setLanguage('de')
    expect(render()).toContain('Sprachtest für M2')
  })

  test('le M2 conserve les noms des stations et la langue des annonces', () => {
    setLanguage('nl')
    expect(previewAnnouncement(ride, ride.from)).toBe(
      'Lijn M2. Vertrek, Waterloo. Volgende halte, Palais.',
    )
    expect(previewAnnouncement(ride, visit('Leernes'))).toBe('Leernes. Volgende halte, Paradis.')
    setLanguage('de')
    expect(previewAnnouncement(ride, visit('Paradis'))).toContain('Nächste Haltestelle, Fontaine.')
    expect(previewAnnouncement(ride, ride.to)).toBe('Fontaine. Du bist am Ziel. Steige hier aus.')
    const voices = ['fr-BE', 'de-DE', 'nl-NL', 'nl-BE'].map(
      (lang) => ({ lang, localService: true }) as SpeechSynthesisVoice,
    )
    expect(guidanceVoice(voices, 'nl')?.lang).toBe('nl-BE')
    expect(guidanceVoice(voices, 'de')?.lang).toBe('de-DE')
    expect(guidanceVoice(voices.slice(0, 1), 'de')).toBeUndefined()
  })
})
