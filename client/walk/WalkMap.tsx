import { memo, useMemo, useEffect, useState } from 'react'
import { clamp } from '../../shared/geo'
import type { streetPlan } from '../cab/scenery'
import type { Coord } from '../../shared/types'
import type { WalkCourse } from '../../shared/walking'
import { location } from '../city/space'
import { streets, walkHeading } from './course'

function layout(course: WalkCourse, origin?: Coord, goal?: Coord) {
  const { path } = course
  const streetsByKind = streets(course.walk)
  const segments = (lines: number[][]) =>
    lines
      .map(
        ([x, z, u, v]) =>
          'M' + x.toFixed(1) + ' ' + z.toFixed(1) + 'L' + u.toFixed(1) + ' ' + v.toFixed(1),
      )
      .join('')
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  const line = path.coords
    .map((coord) => {
      const [x, z] = location(coord)
      left = Math.min(x, left)
      right = Math.max(x, right)
      top = Math.min(z, top)
      bottom = Math.max(z, bottom)
      return x.toFixed(2) + ',' + z.toFixed(2)
    })
    .join(' ')
  for (const point of [origin, goal]) {
    if (!point) continue
    const [x, z] = location(point)
    left = Math.min(x, left)
    right = Math.max(x, right)
    top = Math.min(z, top)
    bottom = Math.max(z, bottom)
  }
  const w = Math.max(50, right - left),
    h = Math.max(50, bottom - top)
  const unit = Math.max(w, h) / 270
  const viewBox = [
    (left + right - w) / 2 - 28 * unit,
    (top + bottom - h) / 2 - 28 * unit,
    w + 56 * unit,
    h + 56 * unit,
  ].join(' ')
  const labels: { name: string; x: number; z: number; angle: number }[] = []
  for (const [index, step] of course.walk.steps.entries()) {
    const start = course.offsets[index],
      end = course.offsets[index + 1] ?? path.total
    if (!step.name || step.name.length > 30 || end - start < (step.name.length * 4.8 + 12) * unit)
      continue
    const mid = (start + end) / 2
    const [x, z] = location(path.at(mid))
    if (labels.some((l) => l.name === step.name || Math.hypot(l.x - x, l.z - z) < unit * 105)) continue
    const a = path.bearingAt(mid, (end - start) * 0.25)
    labels.push({ name: step.name, x, z, angle: a < 0 ? a + 90 : a - 90 })
    if (labels.length >= 6) break
  }
  return {
    labels,
    roads: segments(streetsByKind.roads),
    paths: segments(streetsByKind.paths),
    line,
    viewBox,
    unit,
  }
}

const Streets = memo(function Streets({ plan }: { plan: ReturnType<typeof layout> }) {
  return (
    <>
      <path d={plan.roads} stroke="#cdd4db" strokeWidth={8} />
      <path d={plan.roads} stroke="#fff" strokeWidth={6.6} />
      <path d={plan.paths} stroke="#fff" strokeWidth={2.2} />
    </>
  )
})

const Blocks = memo(function Blocks({ east, south }: { east: number; south: number }) {
  const [shapes, setShapes] = useState<ReturnType<typeof streetPlan>>()
  useEffect(() => {
    let visible = true
    void import('../cab/scenery')
      .then(async ({ loadScenery, streetPlan }) => {
        await loadScenery()
        if (visible) setShapes(streetPlan(east, south))
      })
      .catch(() => {})
    return () => {
      visible = false
    }
  }, [east, south])
  if (!shapes) return null
  return (
    <>
      <path d={shapes.green} fill="#bcdfb6" />
      <path d={shapes.water} fill="#99d4f1" />
      <path d={shapes.plaza} fill="#e7dfd2" />
      <path d={shapes.buildings} stroke="#cccfcf" strokeWidth={0.32} fill="#dcdddc" />
    </>
  )
})

// Keep the small map heading-up and the expanded overview north-up.
export function WalkMap({
  course,
  offset,
  overview,
  located,
  following = false,
  compass,
  origin,
  goal,
}: {
  origin?: Coord
  goal?: Coord
  course: WalkCourse
  offset: number
  overview: boolean
  located: boolean
  following?: boolean
  compass?: number
}) {
  const plan = useMemo(() => layout(course, origin, goal), [course, origin, goal])
  const { path } = course
  const [x, z] = location(path.at(offset))
  const [u, v] = location(goal ?? path.at(path.total))
  const [endX, endZ] = location(path.at(path.total))
  const [px, pz] = location(origin ?? path.at(0))
  const [a, b] = location(path.at(0))
  const heading = compass ?? walkHeading(path, offset)
  const unit = overview ? plan.unit : following ? 0.96 : 1
  const side = Math.max(15, unit * 8)
  const drawn = clamp(offset, 0, path.total)
  return (
    <svg
      className="walking-plan"
      viewBox={overview ? plan.viewBox : following ? '-93 -137 186 191' : '-52 -66 104 104'}
      aria-hidden="true"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g transform={overview ? undefined : 'rotate(' + -heading + ') translate(' + -x + ' ' + -z + ')'}>
        {following && <Blocks east={Math.round(x / 100) * 100} south={Math.round(z / 100) * 100} />}
        <Streets plan={plan} />
        <polyline points={plan.line} stroke="#fff" strokeWidth={8 * unit} />
        <polyline points={plan.line} stroke="#1769fc" strokeWidth={4.9 * unit} />
        {drawn > 0 && (
          <polyline
            points={plan.line}
            stroke="#8794a2"
            strokeWidth={4.5 * unit}
            pathLength={path.total}
            strokeDasharray={drawn + ' ' + (path.total + 1)}
          />
        )}
        <circle cx={a} cy={b} r={5 * unit} stroke="#202937" strokeWidth={2.5 * unit} fill="#fff" />
        {overview &&
          plan.labels.map(({ name, x, z, angle }) => (
            <text
              key={name}
              transform={'translate(' + x + ' ' + z + ') rotate(' + angle + ') scale(' + unit + ')'}
              y={-9}
              textAnchor="middle"
              fill="#404e66"
              fontSize={10}
              fontWeight={650}
              stroke="#ffffff"
              strokeWidth={3}
              paintOrder="stroke"
            >
              {name}
            </text>
          ))}
        {following &&
          plan.labels.map(
            ({ name, x: u, z: v }) =>
              Math.hypot(u - x, v - z) < 158 && (
                <text
                  key={name}
                  transform={'translate(' + u + ' ' + v + ') rotate(' + heading + ')'}
                  x={side}
                  textAnchor="start"
                  fill="#45516b"
                  fontSize={7.8}
                  fontWeight={650}
                  stroke="#ffffff"
                  strokeWidth={2.8}
                  paintOrder="stroke"
                >
                  {name}
                </text>
              ),
          )}
        {origin && (
          <circle cx={px} cy={pz} r={7 * unit} stroke="#fff" strokeWidth={2 * unit} fill="#155dff" />
        )}
        {goal && (
          <circle cx={endX} cy={endZ} r={5 * unit} stroke="#fff" strokeWidth={2 * unit} fill="#155dff" />
        )}
        <g transform={'translate(' + u + ' ' + v + ') scale(' + unit + ')'}>
          <path
            d="M0 0 C-2 -3 -9 -9 -9 -14 A9 9 0 1 1 9 -14 C9 -9 2 -3 0 0Z"
            fill="#ec4b46"
            stroke="white"
            strokeWidth={2}
          />
          <circle cy={-14} r={3.5} fill="#fff" />
        </g>
        {located && (
          <g transform={'translate(' + x + ' ' + z + ') rotate(' + heading + ') scale(' + unit + ')'}>
            {compass != null && (
              <path d="M0 0 L-17 -26 A31 31 0 0 1 17 -26Z" fill="#175fff" fillOpacity={0.24} />
            )}
            <circle r={overview ? 13 : 11} fill="#155dff" fillOpacity={0.17} />
            <path d="M0 -10 L7 7 L0 4 L-7 7Z" stroke="#fff" strokeWidth={2} fill="#1453e4" />
          </g>
        )}
      </g>
    </svg>
  )
}
