import { language, locale, tr, type Language } from '../shared/i18n'
import { useEffect, useRef, useState } from 'react'

import { announcementPlayer, clipsFor } from './announcements'

type Host = {
  AudioContext?: typeof AudioContext
  speechSynthesis: SpeechSynthesis
  SpeechSynthesisUtterance: typeof SpeechSynthesisUtterance
  document: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>
}

export function voiceAvailable() {
  return (
    typeof window !== 'undefined' &&
    ((language() === 'fr' && !!window.AudioContext) ||
      (!!window.speechSynthesis && !!window.SpeechSynthesisUtterance))
  )
}

export function guidanceVoice(voices: SpeechSynthesisVoice[], selected: Language) {
  const score = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.replace('_', '-').toLowerCase()
    return (
      (v.localService ? 4 : 0) +
      (lang === selected + '-be'
        ? 3
        : lang === (selected === 'en' ? 'en-gb' : selected + '-' + selected)
          ? 2
          : 1)
    )
  }
  return voices
    .filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === selected)
    .sort((a, b) => score(b) - score(a))[0]
}

function voiceError(error: string) {
  if (error === 'silent')
    return tr(
      'La voix s’est arrêtée trop tôt. Vérifie la sortie audio et les voix françaises de ton appareil.',
    )
  if (error === 'not-allowed') return tr('Lecture bloquée. Touche le bouton vocal pour réessayer.')
  if (error === 'canceled' || error === 'interrupted')
    return tr('Lecture interrompue. Relance l’annonce.')
  if (error === 'network')
    return tr('Voix indisponible hors connexion. Télécharge une voix française sur ton appareil.')
  if (error === 'audio-busy' || error === 'audio-hardware')
    return tr('Sortie audio indisponible. Vérifie tes écouteurs ou le haut-parleur.')
  return tr('Lecture impossible. Vérifie la synthèse vocale et les voix françaises de ton appareil.')
}

export type VoiceStatus = { speaking: boolean; error?: string; finished?: boolean; voice?: string }
export function voicePlayer(host: Host, update: (s: VoiceStatus) => void) {
  const Context = host.AudioContext
  const recorded = Context ? announcementPlayer(() => new Context({ sampleRate: 22050 })) : undefined
  const synth = host.speechSynthesis
  let current: SpeechSynthesisUtterance | undefined
  let watchdog: ReturnType<typeof setTimeout> | undefined
  function stop(silent = false) {
    const wasPlaying = recorded?.stop()
    if (!current && !wasPlaying) return
    if (current) {
      current = undefined
      clearTimeout(watchdog)
      synth.cancel()
    }
    if (!silent) update({ speaking: false })
  }
  function speak(text: string) {
    stop(true)
    if (!text) return
    if (host.document.hidden)
      return update({
        speaking: false,
        error: tr('Garde Haltigo Maps au premier plan pour écouter les annonces.'),
      })
    const clips = language() === 'fr' && recorded && clipsFor(text)
    if (recorded && clips) {
      update({ speaking: true, voice: 'Haltigo Maps' })
      recorded.play(
        clips,
        () => update({ speaking: false, finished: true, voice: 'Haltigo Maps' }),
        () => systemVoice(text),
      )
    } else systemVoice(text)
  }
  function systemVoice(text: string, previous?: SpeechSynthesisVoice | null) {
    if (!synth || !host.SpeechSynthesisUtterance)
      return update({
        speaking: false,
        error: tr('Annonce indisponible. Vérifie ta connexion et réessaie.'),
      })
    const utterance = new host.SpeechSynthesisUtterance(text)
    current = utterance
    let voice: SpeechSynthesisVoice | undefined
    function finish(error?: string) {
      if (current !== utterance) return
      current = undefined
      clearTimeout(watchdog)
      if (
        error &&
        previous === undefined &&
        ['silent', 'synthesis-failed', 'voice-unavailable', 'language-unavailable'].includes(error)
      ) {
        systemVoice(text, voice ?? null)
        return
      }
      const result = error ? { error: voiceError(error) } : { finished: true, voice: voice?.name }
      update({ speaking: false, ...result })
    }
    try {
      const voices = synth.getVoices().filter((v) => !previous || v.voiceURI !== previous.voiceURI)
      voice = guidanceVoice(voices, language())
      if (voice) utterance.voice = voice
      utterance.lang = voice?.lang ?? (language() === 'en' ? 'en-GB' : locale())
      let start = performance.now()
      utterance.onend = () => {
        // Some engines report success immediately for a missing system voice.
        const silent = text.length >= 18 && performance.now() - start < 400
        finish(silent ? 'silent' : undefined)
      }
      utterance.onerror = (e) => finish(e.error)
      const timeout = () => {
        if (current !== utterance) return
        finish('synthesis-unavailable')
        synth.cancel()
      }
      utterance.onstart = () => {
        if (current !== utterance) return
        start = performance.now()
        clearTimeout(watchdog)
        watchdog = setTimeout(timeout, 30000)
      }
      update({ speaking: true, voice: voice?.name })
      watchdog = setTimeout(timeout, 8000)
      synth.speak(utterance)
    } catch {
      finish('synthesis-unavailable')
    }
  }
  function visibility() {
    if (host.document.hidden) stop()
  }
  host.document.addEventListener('visibilitychange', visibility)
  return {
    speak,
    preload: () => language() === 'fr' && recorded?.preload(),
    stop,
    dispose() {
      host.document.removeEventListener('visibilitychange', visibility)
      stop(true)
      recorded?.dispose()
    },
  }
}

export function useVoice(preload = false) {
  const [status, setStatus] = useState<VoiceStatus>({ speaking: false })
  const ref = useRef<ReturnType<typeof voicePlayer> | undefined>(undefined)
  const selected = language()
  useEffect(() => {
    if (preload && voiceAvailable()) {
      ref.current ??= voicePlayer(window, setStatus)
      ref.current.preload()
    }
  }, [preload, selected])
  useEffect(
    () => () => {
      ref.current?.dispose()
      ref.current = undefined
    },
    [selected],
  )
  return {
    ...status,
    available: voiceAvailable(),
    speak(text: string) {
      if (!voiceAvailable())
        return setStatus({
          speaking: false,
          error: tr('La synthèse vocale est indisponible dans ce navigateur.'),
        })
      ref.current ??= voicePlayer(window, setStatus)
      ref.current.speak(text)
    },
    stop() {
      ref.current?.stop()
      setStatus({ speaking: false })
    },
  }
}
