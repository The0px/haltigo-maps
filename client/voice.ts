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
    (!!window.AudioContext || (!!window.speechSynthesis && !!window.SpeechSynthesisUtterance))
  )
}

export function frenchVoice(voices: SpeechSynthesisVoice[]) {
  const score = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.replace('_', '-').toLowerCase()
    return (v.localService ? 4 : 0) + (lang === 'fr-be' ? 3 : lang === 'fr-fr' ? 2 : 1)
  }
  return voices.filter((v) => /^fr($|[-_])/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0]
}

function voiceError(error: string) {
  if (error === 'silent')
    return 'La voix s’est arrêtée trop tôt. Vérifie la sortie audio et les voix françaises de ton appareil.'
  if (error === 'not-allowed') return 'Lecture bloquée. Touche le bouton vocal pour réessayer.'
  if (error === 'canceled' || error === 'interrupted') return 'Lecture interrompue. Relance l’annonce.'
  if (error === 'network')
    return 'Voix indisponible hors connexion. Télécharge une voix française sur ton appareil.'
  if (error === 'audio-busy' || error === 'audio-hardware')
    return 'Sortie audio indisponible. Vérifie tes écouteurs ou le haut-parleur.'
  return 'Lecture impossible. Vérifie la synthèse vocale et les voix françaises de ton appareil.'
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
      return update({ speaking: false, error: 'Garde MyTEC au premier plan pour écouter les annonces.' })
    const clips = recorded && clipsFor(text)
    if (recorded && clips) {
      update({ speaking: true, voice: 'MyTEC' })
      recorded.play(
        clips,
        () => update({ speaking: false, finished: true, voice: 'MyTEC' }),
        () => systemVoice(text),
      )
    } else systemVoice(text)
  }
  function systemVoice(text: string, previous?: SpeechSynthesisVoice | null) {
    if (!synth || !host.SpeechSynthesisUtterance)
      return update({
        speaking: false,
        error: 'Annonce indisponible. Vérifie ta connexion et réessaie.',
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
      voice = frenchVoice(voices)
      if (voice) utterance.voice = voice
      utterance.lang = voice?.lang ?? 'fr-FR'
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
    preload: () => recorded?.preload(),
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
  useEffect(() => {
    if (preload && voiceAvailable()) {
      ref.current ??= voicePlayer(window, setStatus)
      ref.current.preload()
    }
  }, [preload])
  useEffect(
    () => () => {
      ref.current?.dispose()
      ref.current = undefined
    },
    [],
  )
  return {
    ...status,
    available: voiceAvailable(),
    speak(text: string) {
      if (!voiceAvailable())
        return setStatus({
          speaking: false,
          error: 'La synthèse vocale est indisponible dans ce navigateur.',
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
