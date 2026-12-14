import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { passage, Timetable, trainFix, type Train, type Visit } from '../shared/metro'
import { distance, move, turnAngle } from '../shared/geo'
import { journeyNotice, rideProgress } from '../shared/tracking'
import { RunPanel } from '../client/components/RunPanel'
import { buildRails, railOffset, rideDisplay } from '../client/map/railNetwork'
import {
  articulation,
  estimatedPlatform,
  trainDrawing,
  targetPose,
  livePose,
  type Drawing,
} from '../client/map/motion'
import { day, network, ride, tt, vehicle, visit } from './network'

const rails = buildRails(tt)
const run = ride.run
const track = rails.tracks[run.trip.pattern]
const leernes = visit('Leernes')
const platform = track.offsets[leernes.index]
const time = leernes.arrival
const s = (relative: number) => tt.estimate(run, time + relative)
function patch(stop: Visit, data: Partial<Visit>) {
  return { ...run, visits: run.visits.map((v) => (v === stop ? { ...v, ...data } : v)) }
}

describe('Arrêt à quai sur les horaires et en aperçu', () => {
  test('chaque desserte est immobile à la bonne station, y compris deux passages dans la même minute', () => {
    const calendar = { [day]: [...new Set(network.trips.map((t) => t.service))] }
    const all = new Timetable({ ...network, calendar }, undefined, time)
    let visited = 0
    for (const duty of all.day(day)) {
      const { offsets } = all.tracks[duty.trip.pattern]
      for (const stop of duty.visits.slice(1, -1)) {
        const at = passage(stop, duty)
        for (const second of [-4, 0, 4]) {
          const p = all.estimate(duty, at + second)
          if (p.offset !== offsets[stop.index] || p.current !== stop || p.next?.index !== stop.index + 1)
            throw Error(duty.key + ' / ' + stop.station.name + ' / ' + second)
        }
        visited++
      }
    }
    expect(visited).toBe(network.trips.reduce((n, t) => n + t.departures.length - 2, 0))
    expect(visited).toBeGreaterThan(75000)
  })
  test('freine, reste douze secondes à Leernes et repart sans déplacer l’horaire', () => {
    const before = structuredClone(run.visits)
    const here = s(0).offset
    expect(s(-7).offset).toBeLessThan(here)
    expect(s(-7).offset - s(-8).offset).toBeGreaterThan(here - s(-7).offset)
    for (let second = -6; second <= 6; second++) {
      const p = s(second)
      expect(p.offset).toBe(here)
      expect(p.current).toBe(leernes)
      expect(p.next?.station.name).toBe('Paradis')
      const progress = rideProgress(tt, ride, time + second, undefined, undefined, undefined, true)
      expect(progress.offset).toBe(p.offset)
      expect(progress.current).toBe(leernes)
      expect(journeyNotice(ride, progress, 'all')).toBeUndefined()
      expect(railOffset(track, progress.offset)).toBeCloseTo(platform, 6)
    }
    expect(s(7).offset).toBeGreaterThan(here)
    expect(s(8).offset - s(7).offset).toBeGreaterThan(s(7).offset - here)
    expect(s(7).current).toBeUndefined()
    expect(rideProgress(tt, ride, time + 7).current).toBeUndefined()
    expect(run.visits).toEqual(before)
  })
  test('la durée publiée passe avant la durée simulée', () => {
    const published = patch(leernes, { departure: time + 27 })
    expect(tt.estimate(published, time - 1).current).toBeUndefined()
    for (const second of [0, 1, 16, 27]) {
      expect(tt.estimate(published, time + second).current?.index).toBe(leernes.index)
    }
    expect(tt.estimate(published, time + 28).current).toBeUndefined()
  })
  test('un quai non desservi se franchit sans ralentissement ni fausse annonce', () => {
    const skipped = patch(leernes, { skipped: true })
    const trip = { ...ride, run: skipped }
    let offset = 0
    for (let i = -30; i <= 30; i++) {
      const p = tt.estimate(skipped, time + i)
      expect(p.offset).toBeGreaterThan(offset)
      expect(p.current).toBeUndefined()
      expect(p.next?.station.name).toBe('Paradis')
      const progress = rideProgress(tt, trip, time + i)
      expect(progress.current).toBeUndefined()
      expect(journeyNotice(trip, progress, 'all')).toBeUndefined()
      offset = p.offset
    }
  })
})

function observed(delta: number, when: number, speed = 0): Train {
  const position = track.path.at(platform + delta)
  const next = delta < 0 ? leernes : visit('Paradis')
  const bearing = track.path.bearingAt(platform + delta, 8)
  const observation = {
    ...vehicle(leernes),
    coord: position,
    bearing,
    speed,
    status: 0,
    time: when,
    stop: next.platform,
  }
  return { key: run.key, run, line: run.line, position, bearing, observation, next }
}

describe('Dessin entre les rapports TEC', () => {
  test('le centre de la rame rejoint le rond de chaque quai confirmé, même sur des voies parallèles', () => {
    const calendar = { [day]: [...new Set(network.trips.map((t) => t.service))] }
    const all = new Timetable({ ...network, calendar }, undefined, time)
    const patterns = new Map(all.day(day).map((r) => [r.trip.pattern, r]))
    expect(patterns.size).toBe(network.patterns.length)
    for (const duty of patterns.values()) {
      for (const stop of duty.visits) {
        const observation = { ...vehicle(stop), trip: duty.trip.id, line: duty.line, speed: 0 }
        const train = {
          key: duty.key,
          run: duty,
          line: duty.line,
          observation,
          position: observation.coord,
          ...trainFix(all, duty, observation),
        }
        const pose = targetPose(train, rails)
        const dot = rails.station(stop.station)
        for (const lane of [0, 0.4, 3.8]) {
          expect(distance(articulation(pose, 2, lane).coord, dot)).toBeLessThan(0.01)
        }
      }
    }
  })

  test('à Sambre, une rame immobile annonçant déjà la station suivante reste centrée dans les deux sens', () => {
    const directions = new Set<string>()
    const patterns = new Map(tt.day(day).map((r) => [r.trip.pattern, r]))
    for (const duty of patterns.values()) {
      if (duty.line !== 'M2') continue
      const call = duty.visits.find((v) => v.station.name === 'Sambre')
      if (!call) continue
      const route = rails.tracks[duty.trip.pattern]
      const at = route.offsets[call.index]
      const position = route.path.at(at + 35)
      const next = duty.visits[call.index + 1]
      if (!next || directions.has(next.station.name)) continue
      directions.add(next.station.name)
      const observation = {
        ...vehicle(call),
        trip: duty.trip.id,
        coord: position,
        stop: next.platform,
        status: 0,
        speed: 0,
      }
      const train = {
        key: duty.key,
        run: duty,
        line: duty.line,
        observation,
        position,
        ...trainFix(tt, duty, observation),
      }
      expect(train.current).toBeUndefined()
      const snapshot = structuredClone(observation)
      const drawing = trainDrawing(train, rails, observation.time, true)
      expect(drawing.pose.offset).toBe(at)
      expect(estimatedPlatform(train, drawing)).toBe(call)
      expect(train.observation).toEqual(snapshot)
      expect(train.current).toBeUndefined()
      for (const patch of [{ speed: 3 }, { speed: undefined }, { stop: 'autre' }]) {
        const moving = { ...train, observation: { ...observation, ...patch } }
        expect(targetPose(moving, rails).offset).toBeCloseTo(at + 35, 1)
      }
      const skipped = {
        ...duty,
        visits: duty.visits.map((v) => (v === call ? { ...v, skipped: true } : v)),
      }
      const changed = trainDrawing(
        { ...train, run: skipped },
        rails,
        observation.time + 1,
        true,
        drawing,
      )
      expect(changed.pose.offset).toBeCloseTo(at + 35, 1)
    }
    expect(directions.size).toBe(2)
  })

  test('à Pont Neuf un cap nul à l’arrêt suit la voie sans valider le quai contradictoire', () => {
    const duty = tt.day(day).find((r) => r.line === 'M2' && r.visits[1]?.station.name === 'Sambre')!
    const rail = rails.tracks[duty.trip.pattern]
    const tirou = duty.visits[2]
    expect(tirou.station.name).toBe('Tirou')
    const offset = rail.offsets[tirou.index] - 56
    const centre = rail.path.at(offset)
    const heading = rail.path.bearingAt(offset, 8)
    const position = move(centre, heading - 90, 6)
    const observation = {
      ...vehicle(tirou),
      trip: duty.trip.id,
      stop: duty.visits[7].platform,
      coord: position,
      bearing: 0,
      status: 0,
      speed: 0,
    }
    const train: Train = {
      key: duty.key,
      line: duty.line,
      run: duty,
      position,
      observation,
      ...trainFix(tt, duty, observation),
    }
    expect(train.inconsistent).toBeTrue()
    const original = structuredClone(observation)
    const drawing = trainDrawing(train, rails, observation.time, true)
    expect(drawing.pose.rail).toBeUndefined()
    expect(estimatedPlatform(train, drawing)).toBeUndefined()
    expect(distance(drawing.pose.coord, centre)).toBeLessThan(0.1)
    for (const lane of [0, 0.22]) {
      const model = articulation(drawing.pose, 1.3, lane)
      for (const angle of [model.front, model.heading, model.rear])
        expect(Math.abs(turnAngle(heading, angle))).toBeLessThan(1)
    }
    const next = trainDrawing(train, rails, observation.time + 2, true, drawing)
    expect(next.pose).toBe(drawing.pose)
    expect(train.observation).toEqual(original)
    expect(train.bearing).toBe(0)
    for (const [gap, speed] of [
      [35, 0],
      [6, 9],
    ]) {
      const coord = move(centre, heading - 90, gap)
      const off = targetPose(
        { ...train, position: coord, observation: { ...observation, coord, speed } },
        rails,
      )
      expect(off.coord).toEqual(coord)
      expect(off.displayRail).toBeUndefined()
    }
  })
  test('à 21 m du quai le capteur peut déjà nommer le suivant, la rame ne franchit pas le quai', () => {
    const arriving = { ...observed(-21, time, 10.3), current: leernes, next: visit('Paradis') }
    const fix = structuredClone(arriving.observation)
    const measured = targetPose(arriving, rails)
    expect(measured.offset).toBeCloseTo(platform - 21, 1)
    expect(livePose(arriving, measured, time + 1).offset).toBeLessThan(platform)
    for (const d of [6, 30, 46]) expect(livePose(arriving, measured, time + d).offset).toBe(platform)
    expect(arriving.observation).toEqual(fix)
  })
  test('le tableau de bord distingue l’approche du quai, la pause estimée et le départ', () => {
    const near = rideProgress(tt, ride, time, undefined, { ...vehicle(leernes), time })
    const approach = rideDisplay(track, near, platform - 21)
    expect(approach.station.name).toBe('Leernes')
    expect(approach.distance).toBeCloseTo(21)
    expect(approach.stop).toBeUndefined()
    const departure = rideDisplay(track, near, platform + 35)
    expect(departure.station.name).toBe('Paradis')
    expect(departure.stop).toBeUndefined()
    const train = observed(-75, time, 10)
    const between = rideProgress(tt, ride, time + 20, undefined, train.observation)
    expect(between.observed).toBe(true)
    expect(rideDisplay(track, between, platform).estimatedStop).toBe(leernes)
    expect(rideDisplay(track, between, platform - 55, leernes).estimatedStop).toBeUndefined()
    const drawing = trainDrawing(train, rails, time + 20, true)
    const estimate = rideDisplay(track, between, drawing.pose.offset, estimatedPlatform(train, drawing))
    expect(estimate.estimatedStop).toBe(leernes)
    expect(estimate.distance).toBe(0)
    expect(journeyNotice(ride, between, 'all')).toBeUndefined()
  })
  test('un relevé à l’arrêt est centré sur le quai sans modifier la mesure', () => {
    const train = { ...observed(11, time), current: leernes }
    const raw = structuredClone(train.position)
    for (const animate of [true, false]) {
      const target = trainDrawing(train, rails, time + 7, animate)
      expect(target.pose.offset).toBe(platform)
      expect(estimatedPlatform(train, target)).toBeUndefined()
      expect(train.observation?.coord).toEqual(raw)
      expect(train.position).toEqual(raw)
    }
  })
  test('un saut entre deux relevés proches marque le quai une seule fois sans affecter le suivi', () => {
    const prior = trainDrawing(observed(-68, time - 15), rails, time, true)
    const fresh = observed(85, time + 1, 7)
    const held = trainDrawing(fresh, rails, time + 1, true, prior)
    expect(held.pause?.visit).toBe(leernes)
    expect(held.pose.offset).toBe(platform)
    expect(held.base.offset).toBeGreaterThan(platform)
    const p = rideProgress(tt, ride, time + 1, undefined, fresh.observation)
    expect(p.current).toBeUndefined()
    expect(rideDisplay(track, p, held.pose.offset, estimatedPlatform(fresh, held)).estimatedStop).toBe(
      leernes,
    )
    expect(journeyNotice(ride, p, 'all')).toBeUndefined()
    const still = trainDrawing(fresh, rails, time + 3, true, held)
    expect(still.pose.offset).toBe(platform)
    const resumed = trainDrawing(fresh, rails, time + 4, true, still)
    expect(resumed.pose.offset).toBeGreaterThan(platform + 85)
    expect(resumed.pause).toBeUndefined()
  })
  test('ne rejoue ni un arrêt supprimé, ni une reprise d’onglet, ni un bond lointain', () => {
    const prior = trainDrawing(observed(-68, time - 15), rails, time, true)
    const fresh = observed(85, time + 1, 7)
    const cancelled = { ...fresh, run: patch(leernes, { skipped: true }) }
    for (const drawing of [
      trainDrawing(cancelled, rails, time + 1, true, prior),
      trainDrawing(fresh, rails, time + 20, true, prior),
      trainDrawing(fresh, rails, time + 1, false, prior),
      trainDrawing(observed(475, time + 1), rails, time + 1, true, prior),
    ]) {
      expect(drawing.pose.offset).toBeGreaterThan(platform)
      expect(drawing.pause).toBeUndefined()
    }
  })
})

function details(train: Train, drawing: Drawing) {
  const action = () => {}
  return renderToStaticMarkup(
    createElement(RunPanel, {
      tt,
      ride,
      train,
      at: drawing.time,
      now: drawing.time,
      preview: false,
      estimatedStop: estimatedPlatform(train, drawing),
      back: action,
      board: action,
      chooseRide: action,
      cabin: action,
      testVoice: action,
      focus: action,
    }),
  )
}

describe('Détail de la rame', () => {
  test('la fiche et sa liste marquent le quai pendant la pause, puis passent au suivant', () => {
    const prior = trainDrawing(observed(-68, time - 15), rails, time, true)
    const fresh = observed(85, time + 1, 7)
    const held = trainDrawing(fresh, rails, time + 1, true, prior)
    const html = details(fresh, held)
    expect(html).toContain('Arrêt estimé · Leernes')
    expect(html).toContain('Tester le guide vocal')
    expect(html).toContain('Essai vocal')
    expect(html.match(/aria-current="step".*?<\/button>/)?.[0]).toContain('Leernes')
    const resumed = trainDrawing(fresh, rails, time + 5, true, held)
    const moved = details(fresh, resumed)
    expect(moved).not.toContain('Arrêt estimé')
    expect(moved).toContain('Prochain arrêt · Paradis')
  })

  test('une arrivée projetée est estimée, une position contradictoire ne valide aucun quai', () => {
    const near = { ...observed(-21, time, 10), current: leernes, next: visit('Paradis') }
    const arrival = trainDrawing(near, rails, time + 7, true)
    expect(details(near, arrival)).toContain('Arrêt estimé · Leernes')
    const conflict = { ...near, inconsistent: true }
    const html = details(conflict, trainDrawing(conflict, rails, time + 7, true))
    expect(html).toContain('Position et arrêt TEC incohérents')
    expect(html).not.toContain('aria-current="step"')
    expect(html).not.toContain('Arrêt estimé')
  })
})
