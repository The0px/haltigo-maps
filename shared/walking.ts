import type { Fix } from './tracking'
import { distance, track } from './geo'
import { stepText } from './journey'
import type { Walk } from './types'
import { meters } from './time'

export function walkProgress(walk: Walk, now: number, fix?: Fix) {
  if (!fix) return { source: 'waiting', message: 'Recherche de ta position…' } as const
  const accuracy = Math.round(fix.accuracy)
  if (now - fix.time > 18 || fix.time > now + 3)
    return { source: 'stale', message: 'Signal GPS perdu. En attente d’une nouvelle position.' } as const
  if (fix.accuracy > 60 || fix.accuracy <= 0)
    return {
      source: 'poor',
      message: 'Position imprécise (± ' + accuracy + ' m). La marche sera actualisée dès que possible.',
    } as const
  const path = track(walk.path)
  const projected = path.project(fix.coord)
  if (projected.distance > Math.max(35, fix.accuracy * 1.35))
    return { source: 'off-route', message: 'Tu as quitté le chemin. Nouveau calcul en cours…' } as const
  const remaining = Math.max(0, path.total - projected.offset)
  const atStation =
    distance(walk.path.at(-1)!, fix.coord) < Math.max(15, Math.min(fix.accuracy, 28)) && remaining < 40
  const duration = atStation ? 0 : Math.ceil((walk.duration * remaining) / Math.max(1, path.total))
  let index = 0,
    untilTurn = -projected.offset
  for (const [i, step] of walk.steps.entries()) {
    untilTurn += step.distance
    index = i
    if (untilTurn > 4) break
  }
  const next = walk.steps[index + 1]
  const turn = next ? stepText(next) : ''
  const message = atStation
    ? 'Tu es près de la station. Vérifie le quai.'
    : next && next.type !== 'arrive'
      ? 'Dans ' + meters(untilTurn) + ', ' + turn.charAt(0).toLowerCase() + turn.slice(1)
      : 'Continue vers la station'
  return {
    source: 'gps',
    accuracy,
    message,
    remaining: atStation ? 0 : remaining,
    duration,
    index,
    atStation,
  } as const
}
export type WalkProgress = ReturnType<typeof walkProgress>
