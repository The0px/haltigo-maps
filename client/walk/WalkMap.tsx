import { useMemo, useLayoutEffect, useRef, useState } from 'react'
import { clamp } from '../../shared/geo'
import type { streetPlan } from '../cab/scenery'
import type { Coord } from '../../shared/types'
import type { WalkCourse } from '../../shared/walking'
import { location } from '../city/space'
import { renderLoop } from '../render'
import type { WalkBearing } from './compass'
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
  const roads = segments(streetsByKind.roads)
  return {
    labels,
    strokes: [
      { d: roads, stroke: '#cdd4db', strokeWidth: 8 },
      { d: roads, stroke: '#fff', strokeWidth: 6.6 },
      { d: segments(streetsByKind.paths), stroke: '#fff', strokeWidth: 2.2 },
    ],
    line,
    viewBox,
    unit,
  }
}

type Plan = ReturnType<typeof layout>
const insetSheet = { metres: 176, pixels: 352, grid: 12 }
const followSheet = { metres: 620, pixels: 1364, grid: 50 }

// Cache a local square in one bounded texture. Rotating the phone or taking
// a step only moves it. Repaint when crossing a grid line or changing route.
function useRoadSheet(plan: Plan, x: number, z: number, overview: boolean, following: boolean) {
  const sheet = following ? followSheet : insetSheet
  const { grid, metres, pixels } = sheet
  const east = Math.round(x / grid) * grid
  const south = Math.round(z / grid) * grid
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, fallback] = useState(false)
  const vector = overview || failed
  useLayoutEffect(() => {
    if (vector) return
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || typeof Path2D === 'undefined') return fallback(true)
    const scale = pixels / metres
    function paint(context: CanvasRenderingContext2D, block?: ReturnType<typeof streetPlan>) {
      context.resetTransform()
      context.clearRect(0, 0, pixels, pixels)
      context.translate(pixels / 2, pixels / 2)
      context.scale(scale, scale)
      context.translate(-east, -south)
      context.lineCap = context.lineJoin = 'round'
      if (block) {
        for (const [data, color] of [
          [block.green, '#bcdfb6'],
          [block.water, '#99d4f1'],
          [block.plaza, '#e7dfd2'],
          [block.buildings, '#dcdddc'],
        ]) {
          if (!data) continue
          context.fillStyle = color
          context.fill(new Path2D(data))
        }
      }
      for (const { d, stroke, strokeWidth } of plan.strokes) {
        context.lineWidth = strokeWidth
        context.strokeStyle = stroke
        context.stroke(new Path2D(d))
      }
    }
    paint(ctx)
    if (!following) return
    let visible = true
    void import('../cab/scenery')
      .then(async ({ loadScenery, streetPlan }) => {
        await loadScenery()
        if (visible) paint(ctx, streetPlan(east, south))
      })
      .catch(() => {})
    return () => {
      visible = false
    }
  }, [plan, vector, following, east, south, metres, pixels])
  const shift = ' translate(' + ((east - x) * 100) / metres + '%, ' + ((south - z) * 100) / metres + '%)'
  return { canvas, vector, pixels, metres, shift }
}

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
  compass?: WalkBearing
}) {
  const plan = useMemo(() => layout(course, origin, goal), [course, origin, goal])
  const { path } = course
  const [x, z] = location(path.at(offset))
  const [u, v] = location(goal ?? path.at(path.total))
  const [endX, endZ] = location(path.at(path.total))
  const [px, pz] = location(origin ?? path.at(0))
  const [a, b] = location(path.at(0))
  const heading = compass?.angle ?? walkHeading(path, offset)
  const unit = overview ? plan.unit : following ? 0.96 : 1
  const side = Math.max(15, unit * 8)
  const drawn = clamp(offset, 0, path.total)
  const { canvas, vector, pixels, metres, shift } = useRoadSheet(plan, x, z, overview, following)
  const symbols = useRef<SVGSVGElement>(null)
  // The street view drives the inset. When the street is asleep, the full
  // map owns that clock instead. Do not start a second WebGL render loop.
  useLayoutEffect(() => {
    if (!compass || !(overview || following)) return
    const loop = renderLoop((now) => compass.advance(now))
    const unsubscribe = compass.wake(loop.request)
    return () => {
      unsubscribe()
      loop.cancel()
    }
  }, [compass, overview, following])
  useLayoutEffect(() => {
    const streets = canvas.current,
      pins = symbols.current!
    const rotate = (value: number) => {
      if (streets) streets.style.transform = 'rotate(' + -value + 'deg)' + shift
      pins.style.setProperty('--bearing', value + 'deg')
    }
    if (compass) return compass.listen(rotate)
    rotate(heading)
  }, [compass, canvas, vector, shift, heading])
  // The rotating sheet is finite, including for a cross-city trip. Keep
  // moving symbols separate so they never repaint the streets and buildings.
  const viewBox = overview ? plan.viewBox : [-metres / 2, -metres / 2, metres, metres].join(' ')
  const center = overview ? undefined : 'translate(' + -x + ' ' + -z + ')'
  return (
    <span className="walking-map-window" data-overview={overview || undefined} aria-hidden="true">
      {!vector && (
        <canvas
          ref={canvas}
          className="walking-plan"
          width={pixels}
          height={pixels}
          style={{ transform: 'rotate(' + -heading + 'deg)' + shift }}
        />
      )}
      <svg
        ref={symbols}
        className="walking-symbols"
        viewBox={viewBox}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g className={overview ? undefined : 'walking-rotor'}>
          <g transform={center}>
            {vector && plan.strokes.map((style, i) => <path key={i} {...style} />)}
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
            {origin && (
              <circle cx={px} cy={pz} r={7 * unit} stroke="#fff" strokeWidth={2 * unit} fill="#155dff" />
            )}
            {goal && (
              <circle
                cx={endX}
                cy={endZ}
                r={5 * unit}
                stroke="#fff"
                strokeWidth={2 * unit}
                fill="#155dff"
              />
            )}
            {following &&
              plan.labels.map(
                ({ name, x: u, z: v }) =>
                  Math.hypot(u - x, v - z) < 170 && (
                    <g key={name} transform={'translate(' + u + ' ' + v + ')'}>
                      <text
                        className="walking-upright"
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
                    </g>
                  ),
              )}
            <g transform={'translate(' + u + ' ' + v + ') scale(' + unit + ')'}>
              <g className={overview ? undefined : 'walking-upright'}>
                <path
                  d="M0 0 C-2 -3 -9 -9 -9 -14 A9 9 0 1 1 9 -14 C9 -9 2 -3 0 0Z"
                  fill="#ec4b46"
                  stroke="white"
                  strokeWidth={2}
                />
                <circle cy={-14} r={3.5} fill="#fff" />
              </g>
            </g>
          </g>
        </g>
        {located && (
          <g
            transform={
              overview ? 'translate(' + x + ' ' + z + ') scale(' + unit + ')' : 'scale(' + unit + ')'
            }
          >
            <g className={overview ? 'walking-upright' : undefined}>
              {compass != null && (
                <path d="M0 0 L-17 -26 A31 31 0 0 1 17 -26Z" fill="#175fff" fillOpacity={0.24} />
              )}
              <circle r={overview ? 13 : 11} fill="#155dff" fillOpacity={0.17} />
              <path d="M0 -10 L7 7 L0 4 L-7 7Z" stroke="#fff" strokeWidth={2} fill="#1453e4" />
            </g>
          </g>
        )}
      </svg>
    </span>
  )
}
