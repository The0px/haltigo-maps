import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { RidePanel } from '../client/components/RidePanel'
import { preferencesFor } from '../client/preferences'
import { hybridStep, estimatedTrain, type TrackingState } from '../client/hybrid'
import {
  buildRails,
  railOffset,
  rideDisplay,
  scheduleOffset,
  underground,
} from '../client/map/railNetwork'
import { targetPose } from '../client/map/motion'
import { motionSampler, type MotionReading } from '../client/rideSensors'
import { journeyNotice, rideProgress, type Fix, type Progress } from '../shared/tracking'
import { distance } from '../shared/geo'
import { tt, ride, position, vehicle, visit } from './network'

const rails = buildRails(tt)
const rail = rails.tracks[ride.run.trip.pattern]
const waterloo = ride.from,
  palais = visit('Palais'),
  paradis = visit('Paradis'),
  fontaine = ride.to
const fixAt = (v = waterloo, time = v.departure, accuracy = 6): Fix => ({
  time,
  coord: position(v),
  accuracy,
  speed: 0,
})
const t = waterloo.departure
const moving = (time: number, started = t) => ({
  time,
  since: started,
  started,
  phase: 'moving' as const,
})
const base = { tt, ride, rail }
function crossing(start = waterloo, withGps = true) {
  let prev: TrackingState | undefined
  const origin = start.departure
  let second = 0
  return (end: number, phase: MotionReading['phase'] = 'moving') => {
    const since = origin + second
    for (; second <= end; second++) {
      const at = second + origin
      prev = hybridStep(
        {
          ...base,
          at,
          fix: withGps ? fixAt(start) : undefined,
          station: withGps ? undefined : { index: start.index, time: origin },
          motion: { time: at, started: origin, since, phase },
        },
        prev,
      )
    }
    return prev!
  }
}
function panel(progress: Progress) {
  const at = progress.measured
  const preview = progress.source === 'preview'
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const noop = () => {}
  Object.defineProperty(globalThis, 'window', { value: { isSecureContext: true }, configurable: true })
  try {
    return renderToStaticMarkup(
      createElement(RidePanel, {
        defaults: preferencesFor(tt),
        sensors: { active: !preview, detail: 'Actif', toggle: noop },
        ride,
        progress,
        reading: rideDisplay(rail, progress, railOffset(rail, progress.offset)),
        testGuide: preview,
        preview,
        markStation: preview ? undefined : noop,
        now: at,
        at,
        playing: preview,
        curves: [],
        spectator: false,
        following: true,
        gpsError: '',
        join: noop,
        togglePlay: noop,
        seek: noop,
        back: noop,
        retry: noop,
        focus: noop,
        onWalk: noop,
        openWalk: noop,
        finish: noop,
      }),
    )
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
  }
}

describe('Suivi hybride du M2 entre Waterloo et Fontaine', () => {
  test('une panne GPS ne fige plus la rame dans le tunnel, sans créer de relevé TEC', () => {
    const run = crossing()
    expect(run(2, 'quiet').progress.source).toBe('gps')
    const p = run(55).progress
    expect(p.source).toBe('hybrid')
    expect(p.observed).toBeFalse()
    expect(p.measured).toBe(t)
    expect(p.next).toBe(palais)
    expect(p.toNext).toBeGreaterThan(150)
    expect(p.toNext).toBeLessThan(470)
    const offset = railOffset(rail, p.offset)
    expect(underground(rail, offset)).toBeTrue()
    const drawing = estimatedTrain(ride, p, rail)
    expect(drawing.observation).toBeUndefined()
    expect(targetPose(drawing, rails).offset).toBeCloseTo(offset, 6)
    expect(distance(rail.path.at(offset), p.coord)).toBeLessThan(0.01)
    expect(rideDisplay(rail, p, offset).distance).toBeCloseTo(p.toNext, 5)
    expect(journeyNotice(ride, p, 'all')).toBeUndefined()
  })

  test('aucun franchissement de quai sans une pause et un nouveau mouvement', () => {
    const run = crossing()
    const enRoute = run(140).progress
    expect(enRoute.current).toBeUndefined()
    expect(enRoute.next).toBe(palais)
    expect(enRoute.offset).toBeLessThan(rail.schedule[palais.index])
    const platform = run(145, 'quiet').progress
    expect(platform.current).toBe(palais)
    expect(platform.observed).toBeFalse()
    const display = rideDisplay(rail, platform, railOffset(rail, platform.offset))
    expect(display.estimatedStop).toBe(palais)
    expect(journeyNotice(ride, platform, 'all')).toBeUndefined()
    expect(run(150, 'uncertain').progress.offset).toBe(platform.offset)
    const onward = run(162).progress
    expect(onward.offset).toBeGreaterThan(platform.offset)
    expect(onward.next?.station.name).toBe('Piges')
    expect(run(181).progress.source).toBe('timetable')
  })

  test('le dernier point avant le quai ne fait pas perdre l’arrêt estimé après la pause', () => {
    const time = palais.departure - 10
    const fix = {
      coord: rail.path.at(rail.offsets[palais.index] - 68),
      time,
      speed: 6,
      accuracy: 5,
    }
    let state: TrackingState | undefined
    for (let i = 0; i <= 16; i++) {
      const at = time + i
      const motion: MotionReading =
        i < 10 ? moving(at, time) : { ...moving(at, time), phase: 'quiet', since: time + 10 }
      state = hybridStep({ ...base, at, fix, motion }, state)
    }
    expect(state!.progress.source).toBe('hybrid')
    expect(state!.progress.current).toBe(palais)
    expect(state!.progress.observed).toBeFalse()
    expect(journeyNotice(ride, state!.progress, 'all')).toBeUndefined()
  })

  test('une mesure aberrante après une coupure ne peut pas annoncer la destination', () => {
    let state = crossing()(60)
    const at = t + 61
    state = hybridStep({ ...base, at, fix: fixAt(fontaine, at), motion: moving(at) }, state)
    expect(state.progress.source).toBe('hybrid')
    expect(state.progress.next).toBe(palais)
    expect(journeyNotice(ride, state.progress, 'all')).toBeUndefined()
    const old = hybridStep(
      { ...base, at: at + 1, vehicle: { ...vehicle(waterloo), time: t - 1 }, motion: moving(at + 1) },
      state,
    )
    expect(old.progress.source).toBe('hybrid')
    expect(old.progress.offset).toBeGreaterThan(state.progress.offset)
    const resumed = hybridStep(
      {
        ...base,
        at: at + 2,
        fix: {
          accuracy: 5,
          time: at + 2,
          coord: tt.tracks[ride.run.trip.pattern].path.at(old.progress.offset + 10),
        },
        motion: moving(at + 2),
      },
      old,
    )
    expect(resumed.progress.source).toBe('gps')
    expect(resumed.progress.next).toBe(palais)
  })

  test('un relevé TEC récent peut servir de repère sans réinventer les secondes manquantes', () => {
    const now = t + 24
    let s = hybridStep({ ...base, at: now, vehicle: vehicle(waterloo), motion: moving(now, now) })
    expect(s.progress.source).toBe('tec')
    s = hybridStep({ ...base, at: now + 1, vehicle: vehicle(waterloo), motion: moving(now + 1, now) }, s)
    expect(s.progress.source).toBe('hybrid')
    expect(s.progress.measured).toBe(t)
    expect(s.progress.offset - rail.schedule[waterloo.index]).toBeLessThan(3)
  })

  test('un arrêt en pleine voie ou un geste parasite ne valide pas Palais', () => {
    const run = crossing()
    const motion = run(36).progress
    const held = run(55, 'quiet').progress
    expect(held.offset).toBe(motion.offset)
    expect(held.current).toBeUndefined()
    expect(run(73, 'uncertain').progress.offset).toBe(held.offset)
    expect(run(93).progress.offset).toBeGreaterThan(held.offset)
  })

  test('préciser le quai en avance ne fait pas partir le métro avant son heure', () => {
    const early = t - 420
    const s = hybridStep({
      ...base,
      at: early,
      station: { index: waterloo.index, time: early },
      motion: { ...moving(early, early), phase: 'quiet' },
    })
    expect(s.progress.current).toBe(waterloo)
    expect(s.progress.arrival).toBe(ride.to.arrival)
  })

  test('un quai indiqué à la main initialise le suivi même sans GPS ou TEC', () => {
    const run = crossing(waterloo, false)
    const still = run(8, 'quiet').progress
    expect(still.source).toBe('hybrid')
    expect(still.current).toBe(waterloo)
    expect(still.next).toBe(palais)
    expect(still.observed).toBeFalse()
    const s = run(35)
    expect(s.progress.offset).toBeGreaterThan(still.offset)
    const update = hybridStep(
      { ...base, at: t + 36, motion: moving(t + 36), station: { index: palais.index, time: t + 36 } },
      s,
    )
    expect(update.progress.current).toBe(palais)
    expect(journeyNotice(ride, update.progress, 'all')).toBeUndefined()
    const gps = hybridStep(
      { ...base, at: t + 37, motion: moving(t + 37), fix: fixAt(palais, t + 37) },
      update,
    )
    expect(gps.progress.source).toBe('gps')
    expect(gps.progress.current).toBe(palais)
    for (const index of [ride.from.index - 1, ride.to.index, ride.to.index + 1]) {
      expect(
        hybridStep({ ...base, at: t, station: { index, time: t }, motion: moving(t) }).progress.source,
      ).toBe('timetable')
    }
  })

  test('une indication manuelle ne masque pas un relevé GPS précis hors de la ligne', () => {
    const s = crossing(waterloo, false)(15)
    const at = t + 16
    const off = hybridStep(
      { ...base, at, motion: moving(at), fix: { coord: [4.35, 50.51], accuracy: 5, time: at } },
      s,
    )
    expect(off.progress.source).toBe('outside')
    expect(off.progress.observed).toBeFalse()
    expect(off.estimate).toBeUndefined()
  })

  test('un arrêt supprimé ne sert ni de repère ni de prochain arrêt et une annulation arrête le calcul', () => {
    const changed = {
      ...ride,
      run: {
        ...ride.run,
        visits: ride.run.visits.map((v) => (v === palais ? { ...v, skipped: true } : v)),
      },
    }
    const s = crossing(waterloo, false)(30)
    const at = t + 31
    const ongoing = hybridStep(
      { ...base, ride: changed, at, motion: moving(at), station: { index: palais.index, time: at } },
      s,
    )
    expect(ongoing.progress.next?.station.name).toBe('Piges')
    expect(ongoing.progress.current).toBeUndefined()
    const canceled = hybridStep(
      {
        ...base,
        ride: { ...ride, run: { ...ride.run, cancelled: true } },
        at: at + 1,
        motion: moving(at + 1),
      },
      ongoing,
    )
    expect(canceled.estimate).toBeUndefined()
    expect(canceled.progress.source).not.toBe('hybrid')
  })

  test('le panneau distingue une arrivée estimée d’une arrivée confirmée et de l’essai vocal', () => {
    const run = crossing(paradis)
    run(56)
    const estimate = panel(run(61, 'quiet').progress)
    expect(estimate).toContain('Capteurs · estimé')
    expect(estimate).toContain('Arrivée estimée')
    expect(estimate).toContain('Indiquer ma station')
    expect(estimate).not.toContain('Descends ici')
    expect(estimate).not.toContain('Retour à la carte')
    const confirmed = panel(rideProgress(tt, ride, fontaine.arrival, fixAt(fontaine, fontaine.arrival)))
    expect(confirmed).toContain('Arrivée détectée')
    expect(confirmed).toContain('Descends ici')
    expect(confirmed).not.toContain('Indiquer ma station')
    const trial = panel(rideProgress(tt, ride, paradis.departure, undefined, undefined, undefined, true))
    expect(trial).toContain('Essai vocal')
    expect(trial).toContain('Paradis. Prépare-toi à descendre. Prochain arrêt, Fontaine.')
    expect(trial).toContain('Arrêt suivant')
    expect(trial).not.toContain('Localisation hybride')
    expect(trial).not.toContain('Activer les alertes')
  })

  test('une arrivée hybride à Fontaine reste estimée jusqu’au relevé suivant', () => {
    const run = crossing(paradis)
    run(3, 'quiet')
    run(56)
    const estimated = run(61, 'quiet')
    expect(estimated.progress.source).toBe('hybrid')
    expect(estimated.progress.current).toBe(fontaine)
    expect(estimated.progress.observed).toBeFalse()
    expect(journeyNotice(ride, estimated.progress, 'arrival')).toBeUndefined()
    const now = fontaine.arrival + 2
    const actual = hybridStep(
      {
        ...base,
        at: now,
        motion: moving(now, paradis.departure),
        vehicle: { ...vehicle(fontaine), time: now },
      },
      estimated,
    )
    expect(actual.progress.source).toBe('tec')
    expect(actual.progress.completed).toBeTrue()
    expect(actual.progress.observed).toBeTrue()
    expect(journeyNotice(ride, actual.progress, 'arrival')?.body).toContain('Descends ici')
  })

  test('une rame récente et cohérente peut prendre le relais d’une mesure GPS imprécise', () => {
    const initial = fixAt(waterloo, t, 65)
    const report = { ...vehicle(palais), time: t }
    expect(
      hybridStep({ ...base, at: t, motion: moving(t), fix: initial, vehicle: report }).progress.source,
    ).toBe('tec')
    expect(
      hybridStep({ ...base, at: t, motion: moving(t), fix: fixAt(), vehicle: report }).progress.source,
    ).toBe('gps')
    const wrong = { ...report, trip: 'autre' }
    expect(
      hybridStep({ ...base, at: t, motion: moving(t), fix: initial, vehicle: wrong }).progress.source,
    ).toBe('gps')
    const next = hybridStep({ ...base, at: t, motion: moving(t), fix: fixAt(), vehicle: report })
    const after = hybridStep(
      {
        ...base,
        at: t + 9,
        motion: moving(t + 9),
        fix: fixAt(),
        vehicle: { ...vehicle(waterloo), time: t + 9 },
      },
      next,
    )
    expect(after.progress.source).toBe('tec')
  })

  test('le dernier point et la vitesse mesurée influencent la reprise sans double comptage', () => {
    const progress = (speed: number) => {
      let state: TrackingState | undefined
      for (let i = 0; i < 10; i++) {
        const at = t + i
        state = hybridStep({ ...base, at, motion: moving(at), fix: { ...fixAt(), speed } }, state)
      }
      const repeat = hybridStep(
        { ...base, at: t + 9, motion: moving(t + 9), fix: { ...fixAt(), speed } },
        state,
      )
      expect(repeat.progress.offset).toBe(state!.progress.offset)
      return state!.progress.offset
    }
    expect(progress(11)).toBeGreaterThan(progress(1))
    expect(progress(100)).toBe(progress(0))
    const s = crossing()(41)
    const at = t + 42
    const real = hybridStep(
      {
        ...base,
        at,
        motion: moving(at),
        fix: {
          time: at,
          accuracy: 4,
          coord: tt.tracks[ride.run.trip.pattern].path.at(s.progress.offset + 45),
        },
      },
      s,
    )
    expect(real.progress.source).toBe('gps')
    expect(real.progress.offset).toBeCloseTo(s.progress.offset + 45, 1)
  })

  test('sans capteurs, sans point de départ ou après veille, le suivi classique reste disponible', () => {
    const s = crossing()(65)
    const at = t + 66
    for (const motion of [undefined, moving(t), moving(at, at), moving(at + 15)]) {
      const step = hybridStep({ ...base, at, motion }, s)
      expect(step.progress.source).not.toBe('hybrid')
    }
    const p = hybridStep({ ...base, at: t, fix: fixAt() }).progress
    expect(p).toEqual(rideProgress(tt, ride, t, fixAt()))
    expect(hybridStep({ ...base, at: t, motion: moving(t) }).progress.source).toBe('timetable')
    expect(hybridStep({ ...base, at: t + 76, motion: moving(t + 76) }, s).progress.source).not.toBe(
      'hybrid',
    )
    const off = hybridStep(
      { ...base, at, motion: moving(at), fix: { coord: [4.35, 50.51], accuracy: 4, time: at } },
      s,
    )
    expect(off.progress.source).toBe('outside')
    expect(off.estimate).toBeUndefined()
  })

  test('les mesures brutes de vibration font réellement avancer puis arrêter le trajet simulé', () => {
    const sample = motionSampler()
    let state: TrackingState | undefined
    let motion: MotionReading | undefined
    for (let i = 0; i <= 126 * 20; i++) {
      const sec = i / 20
      const x = sec > 4 && sec < 117 ? (i % 2 ? 0.35 : -0.35) : 0.01
      motion =
        sample(
          { acceleration: { x, y: 0, z: 0 }, accelerationIncludingGravity: null, rotationRate: null },
          t + sec,
        ) ?? motion
      if (i % 20 === 0) {
        state = hybridStep({ ...base, at: t + sec, fix: fixAt(), motion }, state)
        if (sec === 70) expect(state.progress.source).toBe('hybrid')
      }
    }
    expect(state?.progress.current).toBe(palais)
    expect(state?.progress.observed).toBeFalse()
  })

  test('la conversion voie physique et horaire reste réversible sur les trois lignes', () => {
    for (const axis of rails.tracks) {
      for (let d = 0; d < axis.path.total; d += 135) {
        if (Math.abs(railOffset(axis, scheduleOffset(axis, d)) - d) > 0.01)
          throw Error(axis.line + ' ' + d)
      }
    }
  })
})
