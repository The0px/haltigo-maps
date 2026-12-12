import type { Fix } from './tracking'
import { distance, track } from './geo'
import { stepText } from './journey'
import type { Coord, Walk, WalkingPace } from './types'
import { meters } from './time'

export const paceAdjustment: Record<WalkingPace, number> = { relaxed: 25, normal: 0, brisk: -15 }
export function isWalkingPace(value: unknown): value is WalkingPace {
  return typeof value === 'string' && Object.hasOwn(paceAdjustment, value)
}

export function walkProgress(walk: Walk | undefined, now: number, fix?: Fix, station?: Coord) {
  if (!fix) return { source: 'waiting', message: 'Recherche de ta position…' } as const
  const accuracy = Math.round(fix.accuracy)
  if (now - fix.time > 18 || fix.time > now + 3)
    return { source: 'stale', message: 'Signal GPS perdu. En attente d’une nouvelle position.' } as const
  if (fix.accuracy > 60 || fix.accuracy <= 0)
    return {
      source: 'poor',
      message: 'Position imprécise (± ' + accuracy + ' m). La marche sera actualisée dès que possible.',
    } as const
  const radius = Math.max(19, Math.min(fix.accuracy, 28))
  const arrived = {
    source: 'gps',
    accuracy,
    message: 'Tu es près de la station. Vérifie le quai.',
    remaining: 0,
    duration: 0,
    index: walk?.steps.length ?? 0,
    atStation: true,
  } as const
  // The mapped footpath can end at an entrance a little way from the underground platform.
  if (station && distance(station, fix.coord) <= radius) return arrived
  if (!walk) return { source: 'off-route', message: 'Calcul du chemin depuis ta position…' } as const
  const path = track(walk.path)
  const projected = path.project(fix.coord)
  if (projected.distance > Math.max(35, fix.accuracy * 1.35))
    return { source: 'off-route', message: 'Tu as quitté le chemin. Nouveau calcul en cours…' } as const
  const remaining = Math.max(0, path.total - projected.offset)
  if (distance(walk.path.at(-1)!, fix.coord) <= radius && remaining < 40) return arrived
  const duration = Math.max(1, Math.ceil((walk.duration * remaining) / Math.max(1, path.total)))
  let index = 0,
    untilTurn = -projected.offset
  for (const [i, step] of walk.steps.entries()) {
    untilTurn += step.distance
    index = i
    if (untilTurn > 4) break
  }
  const next = walk.steps[index + 1]
  const turn = next ? stepText(next) : ''
  const message =
    next && next.type !== 'arrive'
      ? 'Dans ' + meters(untilTurn) + ', ' + turn.charAt(0).toLowerCase() + turn.slice(1)
      : 'Continue vers la station'
  return {
    source: 'gps',
    accuracy,
    message,
    remaining,
    duration,
    index,
    atStation: false,
  } as const
}
export type WalkProgress = ReturnType<typeof walkProgress>
