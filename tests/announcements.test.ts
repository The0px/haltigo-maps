import { describe, expect, test } from 'bun:test'
import { announcementPlayer, clipsFor } from '../client/announcements'
import segments from '../client/audio/segments.json'
import { previewAnnouncement } from '../shared/tracking'
import { day, network, tt } from './network'

const example = 'Essai du guide vocal de MyTEC. Prochain arrêt, Palais.'
function speaker() {
  let downloads = 0,
    stopped = 0,
    finished = 0,
    failed = 0
  const emitted: { time: number; offset: number; length: number; onended: null | (() => void) }[] = []
  const context = {
    state: 'suspended',
    currentTime: 7,
    decodeAudioData: async () => ({ duration: 63.69 }),
    async suspend() {
      context.state = 'suspended'
    },
    async resume() {
      context.state = 'running'
    },
    async close() {
      context.state = 'closed'
    },
    createBufferSource() {
      const node = {
        time: 0,
        offset: 0,
        length: 0,
        onended: null as (() => void) | null,
        connect() {},
        disconnect() {},
        start(time: number, offset: number, length: number) {
          Object.assign(node, { time, offset, length })
          emitted.push(node)
        },
        stop() {
          stopped++
        },
      }
      return node
    },
  }
  let offline = false
  const player = announcementPlayer(
    () => context as unknown as AudioContext,
    async () => {
      downloads++
      if (offline) throw Error('Disconnected')
      return new ArrayBuffer(16)
    },
  )
  return {
    player,
    emitted,
    context,
    disconnect() {
      offline = true
    },
    play(phrase = example) {
      player.play(
        clipsFor(phrase)!,
        () => finished++,
        () => failed++,
      )
    },
    counts: () => ({ downloads, stopped, finished, failed }),
  }
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

describe('Annonces françaises intégrées', () => {
  test('une piste compacte et des séquences complètes pour les stations du réseau', async () => {
    const audio = Bun.file(new URL('../client/audio/annonces-fr.mp3', import.meta.url))
    expect(audio.size).toBeLessThan(450000)
    expect(audio.size).toBeGreaterThan(380000)
    expect(await audio.slice(0, 3).text()).toBe('ID3')
    let end = 0
    for (const [offset, length] of Object.values(segments)) {
      expect(offset - end).toBeGreaterThan(0.13)
      expect(length).toBeGreaterThan(0.3)
      end = offset + length
    }
    expect(end).toBeLessThan(64)
    for (const station of Object.values(network.stations)) {
      expect(clipsFor(station.name + '.')).toHaveLength(1)
      expect(clipsFor('Prochain arrêt, ' + station.name + '.')).toHaveLength(2)
    }
    expect(clipsFor(example)).toHaveLength(3)
    expect(clipsFor('')).toBeUndefined()
    expect(clipsFor('Départ, Waterloo. Prochain arrêt, Nouveau site.')).toBeUndefined()
    expect(clipsFor('Palais.annexe')).toBeUndefined()
  })
  test('le départ, la descente et chaque annonce sont lisibles sur les lignes et dans les deux sens', () => {
    const runs = tt.day(day)
    const covered = new Set<number>()
    for (const run of runs) {
      if (covered.has(run.trip.pattern)) continue
      covered.add(run.trip.pattern)
      const ride = { run, from: run.visits[0], to: run.visits.at(-1)! }
      for (const station of run.visits) {
        const words = previewAnnouncement(ride, station)
        const lead =
          station === ride.from
            ? 'Essai du guide vocal. '
            : station === ride.to
              ? 'Fin de l’aperçu. '
              : ''
        if (!words || !clipsFor(lead + words)) throw Error(run.line + ' / ' + station.station.name)
      }
    }
    expect(covered.size).toBeGreaterThanOrEqual(6)
  })
  test('une seule préparation au départ, lecture sans réseau et suspension entre les arrêts', async () => {
    const s = speaker()
    s.player.preload()
    s.disconnect()
    s.play()
    await settle()
    expect(s.context.state).toBe('running')
    expect(s.emitted).toHaveLength(3)
    expect(s.emitted[0].offset).toBeCloseTo(segments['Essai du guide vocal de MyTEC.'][0] - 0.02, 4)
    for (let i = 1; i < 3; i++)
      expect(s.emitted[i].time).toBeGreaterThan(s.emitted[i - 1].time + s.emitted[i - 1].length)
    s.emitted.at(-1)!.onended!()
    expect(s.counts()).toEqual({ downloads: 1, finished: 1, stopped: 3, failed: 0 })
    expect(s.context.state).toBe('suspended')
    s.play('Leernes. Prochain arrêt, Paradis.')
    await settle()
    expect(s.emitted).toHaveLength(6)
    expect(s.counts().downloads).toBe(1)
    s.player.dispose()
    expect(s.context.state).toBe('closed')
  })
  test('une pause interrompt aussi une annonce en chargement et un saut remplace la précédente', async () => {
    const s = speaker()
    s.play()
    s.player.stop()
    await settle()
    expect(s.emitted).toHaveLength(0)
    s.play()
    await settle()
    const old = s.emitted.at(-1)!.onended!
    s.play('Fontaine. Tu es à destination. Descends ici.')
    old()
    await settle()
    expect(s.counts()).toEqual({ downloads: 1, finished: 0, stopped: 3, failed: 0 })
    expect(s.emitted).toHaveLength(5)
    s.emitted.at(-1)!.onended!()
    expect(s.counts().finished).toBe(1)
    s.player.dispose()
  })
  test('une lecture sans téléchargement initial passe le relais à la voix système', async () => {
    const s = speaker()
    s.disconnect()
    s.play()
    await settle()
    expect(s.counts().failed).toBe(1)
    expect(s.context.state).toBe('suspended')
    s.player.dispose()
  })
})
