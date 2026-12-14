import { describe, expect, test } from 'bun:test'
import { guidanceVoice, voicePlayer, type VoiceStatus } from '../client/voice'
import { previewAnnouncement, previewTime, journeyNotice, rideProgress } from '../shared/tracking'
import { ride, tt, visit, vehicle } from './network'

const leernes = visit('Leernes'),
  paradis = visit('Paradis')
const voice = (lang: string, localService = true) =>
  ({ lang, localService, voiceURI: lang, name: lang }) as SpeechSynthesisVoice

const frenchVoice = (voices: SpeechSynthesisVoice[]) => guidanceVoice(voices, 'fr')

function audio() {
  class Utterance {
    constructor(public text: string) {}
  }
  const doc = Object.assign(new EventTarget(), { hidden: false })
  const spoken: SpeechSynthesisUtterance[] = []
  let canceled = 0
  const synth = {
    getVoices: () => [voice('en-US'), voice('fr-FR'), voice('fr-BE')],
    speak: (u: SpeechSynthesisUtterance) => {
      spoken.push(u)
      u.onstart?.({} as SpeechSynthesisEvent)
    },
    cancel: () => {
      canceled++
    },
  }
  const changes: VoiceStatus[] = []
  const player = voicePlayer(
    {
      document: doc,
      speechSynthesis: synth as unknown as SpeechSynthesis,
      SpeechSynthesisUtterance: Utterance as unknown as typeof SpeechSynthesisUtterance,
    },
    (state) => changes.push(state),
  )
  return { player, doc, spoken, changes, cancels: () => canceled }
}

describe('Essai du guide vocal', () => {
  test('le départ, Leernes, Paradis et Fontaine correspondent au trajet choisi', () => {
    expect(previewAnnouncement(ride, ride.from)).toBe(
      'Ligne M2. Départ, Waterloo. Prochain arrêt, Palais.',
    )
    expect(previewAnnouncement(ride, leernes)).toBe('Leernes. Prochain arrêt, Paradis.')
    expect(previewAnnouncement(ride, paradis)).toContain(
      'Prépare-toi à descendre. Prochain arrêt, Fontaine.',
    )
    expect(previewAnnouncement(ride, ride.to)).toBe('Fontaine. Tu es à destination. Descends ici.')
    expect(previewAnnouncement(ride, visit('Pétria'))).toBeUndefined()
    expect(previewAnnouncement(ride, visit('Janson'))).toBeUndefined()
  })
  test('un terminus choisi à la même minute que le départ est bien atteint et annoncé en aperçu', () => {
    const [from, to] = ride.run.visits
    const short = { run: ride.run, from, to }
    expect(from.departure).toBe(to.arrival)
    const begin = previewTime(short, from)
    const end = previewTime(short, to)
    expect(end - begin).toBe(30)
    const sample = rideProgress(tt, short, end, undefined, undefined, undefined, true)
    expect(sample.completed).toBeTrue()
    expect(sample.current).toBe(to)
    expect(previewAnnouncement(short, to)).toContain('Sambre. Tu es à destination.')
    expect(to.arrival).toBe(from.departure)
  })
  test('mêmes phrases que le direct sans créer de notification pendant la simulation', () => {
    for (const v of ride.run.visits.slice(ride.from.index + 1, ride.to.index + 1)) {
      const sample = rideProgress(tt, ride, v.departure, undefined, undefined, undefined, true)
      const live = rideProgress(tt, ride, v.departure, undefined, vehicle(v))
      const notice = journeyNotice(ride, live, 'all')
      expect(journeyNotice(ride, sample, 'all')).toBeUndefined()
      expect(previewAnnouncement(ride, v)).toBe(v.station.name + '. ' + notice!.body)
    }
  })
  test('ignore les stations non desservies et suspend les courses supprimées', () => {
    const visits = ride.run.visits.map((v) => (v === paradis ? { ...v, skipped: true } : v))
    const changed = { ...ride, run: { ...ride.run, visits } }
    expect(previewAnnouncement(changed, leernes)).toContain(
      'Prépare-toi à descendre. Prochain arrêt, Fontaine.',
    )
    expect(previewAnnouncement(changed, visits[paradis.index])).toBeUndefined()
    expect(
      previewAnnouncement({ ...ride, run: { ...ride.run, cancelled: true } }, leernes),
    ).toBeUndefined()
  })
  test('préfère une voix française locale, belge si possible', () => {
    expect(frenchVoice([voice('fr_CA'), voice('fr-FR'), voice('fr-BE', false)])?.lang).toBe('fr-FR')
    expect(frenchVoice([voice('fr'), voice('fr-FR'), voice('fr_BE')])?.lang).toBe('fr_BE')
    expect(frenchVoice([voice('de-DE')])).toBeUndefined()
    expect(frenchVoice([])).toBeUndefined()
  })
  test('une nouvelle annonce remplace la précédente, sans erreur tardive ni chevauchement', () => {
    const s = audio()
    s.player.speak('Leernes')
    s.player.speak('Paradis')
    expect(s.cancels()).toBe(1)
    expect(s.spoken.map((v) => v.text)).toEqual(['Leernes', 'Paradis'])
    expect(s.spoken[0].lang).toBe('fr-BE')
    s.spoken[0].onerror!({ error: 'network' } as SpeechSynthesisErrorEvent)
    expect(s.changes.at(-1)?.speaking).toBeTrue()
    s.spoken[1].onend!({} as SpeechSynthesisEvent)
    expect(s.changes.at(-1)?.finished).toBeTrue()
    s.player.dispose()
    expect(s.cancels()).toBe(1)
  })
  test('l’essai se tait en arrière-plan et se termine à la fermeture', () => {
    const s = audio()
    s.player.speak('Départ')
    s.doc.hidden = true
    s.doc.dispatchEvent(new Event('visibilitychange'))
    expect(s.cancels()).toBe(1)
    s.player.speak('Paradis')
    expect(s.spoken).toHaveLength(1)
    expect(s.changes.at(-1)?.error).toContain('premier plan')
    s.doc.hidden = false
    s.player.speak('Fontaine')
    s.player.dispose()
    expect(s.cancels()).toBe(2)
    s.doc.hidden = true
    s.doc.dispatchEvent(new Event('visibilitychange'))
    expect(s.cancels()).toBe(2)
  })
  test('change de voix une seule fois si le moteur annonce la fin immédiatement', () => {
    const s = audio()
    const phrase = 'Waterloo. Prochain arrêt, Palais.'
    s.player.speak(phrase)
    s.spoken[0].onend!({} as SpeechSynthesisEvent)
    expect(s.spoken.map((v) => v.lang)).toEqual(['fr-BE', 'fr-FR'])
    expect(s.spoken[1].text).toBe(phrase)
    s.spoken[1].onend!({} as SpeechSynthesisEvent)
    expect(s.spoken).toHaveLength(2)
    expect(s.changes.at(-1)?.error).toContain('trop tôt')
    s.player.dispose()
  })
  test('garde la dernière demande en cas de réponse tardive de la première voix', () => {
    const s = audio()
    s.player.speak('Leernes. Prochain arrêt, Paradis.')
    s.spoken[0].onerror!({ error: 'voice-unavailable' } as SpeechSynthesisErrorEvent)
    s.player.speak('Fontaine')
    s.spoken[0].onend!({} as SpeechSynthesisEvent)
    s.spoken[1].onerror!({ error: 'interrupted' } as SpeechSynthesisErrorEvent)
    expect(s.spoken.at(-1)?.text).toBe('Fontaine')
    expect(s.changes.at(-1)?.speaking).toBeTrue()
    s.player.dispose()
  })
  test('une voix bloquée ou indisponible en tunnel donne une explication', () => {
    const s = audio()
    s.player.speak('Essai')
    s.spoken[0].onerror!({ error: 'not-allowed' } as SpeechSynthesisErrorEvent)
    expect(s.changes.at(-1)?.error).toContain('bloquée')
    s.player.speak('Essai')
    s.spoken[1].onerror!({ error: 'network' } as SpeechSynthesisErrorEvent)
    expect(s.changes.at(-1)?.error).toContain('hors connexion')
    s.player.dispose()
  })
})
