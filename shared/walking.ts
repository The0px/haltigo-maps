import { tr } from './i18n'
import type { Fix } from './tracking'
import { clamp, distance, track } from './geo'
import { stepText } from './journey'
import type { Coord, Step, Walk, WalkingPace } from './types'
import { meters } from './time'

export const paceAdjustment: Record<WalkingPace, number> = { relaxed: 25, normal: 0, brisk: -15 }
export function isWalkingPace(value: unknown): value is WalkingPace {
  return typeof value === 'string' && Object.hasOwn(paceAdjustment, value)
}

// The directions API rounds step lengths independently from the shape.
// Anchor each instruction to the same metre scale as the map and camera.
export function walkCourse(walk: Walk) {
  const path = track(walk.path)
  const sum = walk.steps.reduce((total, step) => total + step.distance, 0)
  let length = 0
  const offsets = walk.steps.map((step) => {
    const start = step.type === 'arrive' ? path.total : (length / (sum || 1)) * path.total
    length += step.distance
    return start
  })
  return { path, offsets, walk }
}

export type WalkCourse = ReturnType<typeof walkCourse>

export function stepHeading(step?: Step) {
  if (!step || step.type === 'arrive') return 'end'
  if (step.type.includes('roundabout')) return 'roundabout'
  if (step.modifier === 'uturn') return 'uturn'
  if (step.type === 'new name') return 'straight'
  return step.modifier ?? 'straight'
}

export function walkReading({ path, offsets, walk }: WalkCourse, offset: number) {
  offset = clamp(offset, 0, path.total)
  const remaining = path.total - offset
  const duration = Math.ceil((walk.duration * remaining) / Math.max(1, path.total))
  let index = 0
  // Keep the turn visible until the user actually reaches it.
  while (index + 1 < offsets.length && offsets[index + 1] <= offset + 0.1) index++
  const next = walk.steps[index + 1]
  const untilTurn = Math.max(0, (offsets[index + 1] ?? path.total) - offset)
  return { offset, remaining, duration, index, untilTurn, next }
}

export function walkProgress(
  walk: Walk | undefined,
  now: number,
  fix?: Fix,
  target?: Coord,
  destination = false,
) {
  if (!fix) return { source: 'waiting', message: tr('Recherche de ta position…') } as const
  const accuracy = Math.round(fix.accuracy)
  if (now - fix.time > 18 || fix.time > now + 3)
    return {
      source: 'stale',
      message: tr('Signal GPS perdu. En attente d’une nouvelle position.'),
    } as const
  if (!Number.isFinite(fix.accuracy) || fix.accuracy > 60 || fix.accuracy <= 0)
    return {
      source: 'poor',
      message:
        tr('Position imprécise (±') +
        ' ' +
        accuracy +
        (' ' + tr('m). La marche sera actualisée dès que possible.')),
    } as const
  const radius = destination ? 12 : Math.max(19, Math.min(fix.accuracy, 28))
  const course = walk && walkCourse(walk)
  const path = course?.path
  const projected = path?.project(fix.coord)
  const arrived = {
    source: 'gps',
    accuracy,
    message:
      (walk?.endGap ?? 0) > 30
        ? tr('Fin du chemin. Vérifie l’accès sur place.')
        : destination
          ? tr('Tu es près de ta destination.')
          : tr('Tu es près de la station. Vérifie le quai.'),
    offset: path?.total ?? 0,
    remaining: 0,
    duration: 0,
    index: walk?.steps.length ?? 0,
    atStation: true,
  } as const
  // The mapped footpath can end at an entrance a little way from the underground platform.
  if (target && distance(target, fix.coord) <= radius) return arrived
  if (!course || !path || !projected)
    return { source: 'off-route', message: tr('Calcul du chemin depuis ta position…') } as const
  const atEnd = path.total - projected.offset < 0.1
  const gap = walk?.startGap ?? 0
  if (
    projected.offset < 0.1 &&
    gap > 30 &&
    projected.distance > 30 &&
    projected.distance <= gap + fix.accuracy
  ) {
    return {
      source: 'approach',
      message:
        tr('Le chemin commence à') +
        ' ' +
        meters(projected.distance) +
        tr('. Rejoins le tracé indiqué sur le plan.'),
    } as const
  }
  if (projected.distance > (atEnd ? radius : Math.max(35, fix.accuracy * 1.35)))
    return {
      source: 'off-route',
      message: tr('Tu as quitté le chemin. Nouveau calcul en cours…'),
    } as const
  const reading = walkReading(course, projected.offset)
  const { remaining, untilTurn, next } = reading
  if (distance(path.coords.at(-1)!, fix.coord) <= radius && remaining < 40) return arrived
  const turn = next ? stepText(next) : ''
  const message =
    next && next.type !== 'arrive'
      ? tr('Dans {0}, {1}', meters(untilTurn), turn.charAt(0).toLowerCase() + turn.slice(1))
      : destination
        ? tr('Continue vers ta destination')
        : tr('Continue vers la station')
  return {
    source: 'gps',
    accuracy,
    message,
    ...reading,
    atStation: false,
  } as const
}
export type WalkProgress = ReturnType<typeof walkProgress>
