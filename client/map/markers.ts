import type { Map as GlMap } from 'maplibre-gl'
import type { Coord } from '../../shared/types'
import type { Trams } from './train'

export type MarkerRef = {
  id: string
  point: Coord
  el: HTMLElement
  kind: 'station' | 'train' | 'pin'
  priority: number
  label?: HTMLElement
  cars?: HTMLElement[]
  width: number
}
type Rect = { x: number; y: number; w: number; h: number }
// Measure overlays on layout changes only. Panning and live updates use these
// cached rectangles so names never compete with the map controls for space.
export function markerObstacles(container: HTMLElement, controls: Element[]): Rect[] {
  const box = container.getBoundingClientRect()
  return controls.flatMap((control) => {
    const rect = control.getBoundingClientRect()
    if (!rect.width || !rect.height) return []
    return [
      {
        x: rect.left - box.left + rect.width / 2,
        y: rect.top - box.top + rect.height / 2,
        w: rect.width + 10,
        h: rect.height + 10,
      },
    ]
  })
}
export function intersects(a: Rect, b: Rect) {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h
}
function hide(element: HTMLElement, hidden: boolean) {
  if (element.hidden !== hidden) element.hidden = hidden
}
const translate = ({ x, y }: { x: number; y: number }) =>
  `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`

// During steady travel only move the train hit targets. Station labels,
// car outlines and collision boxes are updated on the slower layout pass.
export function moveVehicles(map: GlMap, trams: Trams, marks: MarkerRef[]) {
  for (const m of marks) {
    if (m.kind !== 'train' || m.el.hidden) continue
    const coord = trams.position(m.id)
    if (!coord) continue
    const point = map.project(coord)
    m.el.style.transform = translate(point)
  }
}
function placeLabel(label: HTMLElement, target: Rect, x: number, y: number) {
  label.style.transform = `translate(-50%,-50%) translate(${(target.x - x).toFixed(1)}px,${(target.y - y).toFixed(1)}px)`
}
const labelSizes = new Map<string, number>()
export function collectMarkers(root: HTMLElement, train?: string, station?: string, end?: string) {
  const phone = document.documentElement.hasAttribute('data-phone')
  const refs: MarkerRef[] = []
  const pending: { key: string; ref: MarkerRef }[] = []
  for (const el of root.querySelectorAll<HTMLElement>('[data-mark]')) {
    const kind = el.dataset.mark as MarkerRef['kind']
    const id = el.dataset.id!
    const point: Coord = [Number(el.dataset.x), Number(el.dataset.y)]
    const priority =
      kind === 'pin'
        ? 7
        : kind === 'train'
          ? id === train
            ? 6
            : 5
          : id === station
            ? 4
            : id === end
              ? 3
              : el.dataset.hub === 'true'
                ? 1
                : 0
    const label = el.querySelector<HTMLElement>('.stop-title,.vehicle-label') ?? undefined
    const ref: MarkerRef = { el, id, kind, point, priority, label, width: 0 }
    if (kind === 'train') ref.cars = Array.from(el.querySelectorAll<HTMLElement>('.car-target'))
    if (kind === 'station' && label) {
      const key = `${phone}-${id}-${priority}`
      ref.width = labelSizes.get(key) ?? 0
      if (!ref.width) {
        el.hidden = false
        label.hidden = false
        pending.push({ key, ref })
      }
    }
    refs.push(ref)
  }
  // Group layout reads so panning and live GPS updates don't measure every station again.
  for (const { key, ref } of pending) {
    ref.width = ref.label!.offsetWidth + 6
    if (ref.width > 6) labelSizes.set(key, ref.width)
  }
  return refs.sort((a, b) => b.priority - a.priority)
}
export function layoutMarkers(
  map: GlMap,
  trams: Trams | undefined,
  marks: MarkerRef[],
  stationLabelsEnabled = true,
  obstacles?: Rect[],
) {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  const zoom = map.getZoom(),
    phone = document.documentElement.hasAttribute('data-phone')
  const busy: Rect[] = obstacles?.slice() ?? [],
    dots: Rect[] = [],
    vehicles: Rect[] = []
  const pitch = (map.getPitch() * Math.PI) / 180
  const stationLabels: { m: MarkerRef; x: number; y: number; main: boolean; occupied: boolean }[] = []
  const fits = (r: Rect) =>
    r.x - r.w / 2 > 4 &&
    r.x + r.w / 2 < w - 4 &&
    r.y - r.h / 2 > 3 &&
    r.y + r.h / 2 < h - 3 &&
    !busy.some((b) => intersects(r, b))
  for (const m of marks) {
    const pose = m.kind === 'train' ? trams?.pose(m.id) : undefined
    if (m.kind === 'train' && trams && !pose) {
      hide(m.el, true)
      continue
    }
    const { x, y } = map.project(pose?.coord ?? m.point)
    const hidden = x < -90 || x > w + 90 || y < -90 || y > h + 90
    const el = m.el
    if (hidden) {
      hide(el, true)
      continue
    }
    if (m.kind !== 'station') hide(el, false)
    el.style.transform = translate({ x, y })
    if (m.kind === 'pin') {
      busy.push({ x, y: y - 12, w: 43, h: 58 })
      continue
    }
    if (m.kind === 'train') {
      const size = phone ? 34 : 43
      const a = map.project(pose?.front ?? m.point)
      const b = map.project(pose?.rear ?? m.point)
      // Project each half independently. The rear can still cover the station
      // while the front is already around the corner.
      const ends = [a, b]
      const unit = pose
        ? ends.reduce((n, p) => n + Math.hypot(p.x - x, (p.y - y) / Math.cos(pitch)), 0) / 23.2
        : 3
      const side = Math.max(6, 2.25 * unit)
      const halfHeight = side * Math.cos(pitch)
      const roof = 6.28 * unit * Math.sin(pitch)
      const left = Math.min(x, a.x, b.x) - x - side,
        right = Math.max(x, a.x, b.x) - x + side
      const top = Math.min(y, a.y, b.y) - y - halfHeight - roof,
        bottom = Math.max(y, a.y, b.y) - y + halfHeight
      for (const [i, p] of ends.entries()) {
        const dx = p.x - x,
          dy = p.y - y
        const rect = {
          x: x + dx / 2,
          y: y + (dy - roof) / 2,
          w: Math.abs(dx) + side * 2,
          h: Math.abs(dy) + 2 * halfHeight + roof,
        }
        busy.push(rect)
        vehicles.push(rect)
        const car = m.cars?.[i]
        if (!car) continue
        car.style.width = Math.ceil(Math.hypot(dx, dy) + side * 0.4) + 'px'
        car.style.height = Math.ceil(Math.max(26, 2 * side + roof * 0.6)) + 'px'
        car.style.transform = `translateY(calc(-50% - ${(roof * 0.4).toFixed(1)}px)) rotate(${Math.atan2(dy, dx).toFixed(3)}rad)`
      }
      const clearance = phone ? 17 : 21
      const options = [
        [0, top - clearance],
        [right + size / 2 + 7, -roof / 2],
        [left - size / 2 - 7, -roof / 2],
        [0, bottom + clearance],
      ].map(([ax, ay]) => ({ x: x + ax, y: y + ay, w: size, h: phone ? 23 : 28 }))
      const slot = options.find(fits)
      hide(m.label!, !slot && m.priority < 6)
      if (!m.label!.hidden) {
        const target = slot ?? options[0]
        placeLabel(m.label!, target, x, y)
        busy.push(target)
      }
      continue
    }
    const main = m.priority > 1
    const dot = { x, y, w: main ? 24 : 15, h: main ? 24 : 15 }
    if (!main && dots.some((b) => intersects(b, dot))) {
      hide(el, true)
      continue
    }
    hide(el, false)
    const occupied = vehicles.some((b) => intersects(b, dot))
    el.classList.toggle('occupied', occupied)
    el.classList.toggle('distant', zoom < 12.9)
    if (!occupied) dots.push(dot)
    stationLabels.push({ m, x, y, main, occupied })
  }
  for (const { m, x, y, main, occupied } of stationLabels) {
    const width = m.width
    const label = m.label!
    if (!main && !stationLabelsEnabled) {
      hide(label, true)
      continue
    }
    const offset = main ? 21 : zoom > 13.3 ? 14 : 11
    const sign = m.el.dataset.side === 'left' ? -1 : 1
    const boxes = [
      [sign * (offset + width / 2), -4],
      [0, -offset - 13],
      [0, offset + 13],
      [-sign * (offset + width / 2), -4],
      [0, phone ? 45 : 53],
      [0, phone ? -58 : -72],
      [sign * (width / 2 + 55), 0],
      [-sign * (width / 2 + 55), 0],
      [0, 78],
      [width / 2 + 90, 0],
      [-width / 2 - 90, 0],
    ].map(([dx, dy]) => ({ x: x + dx, y: y + dy, w: width, h: main ? 33 : 22 }))
    if (main) {
      const safeX = Math.max(width / 2 + 6, Math.min(w - width / 2 - 6, x))
      for (const dy of [-42, 42, -72, 74, -105, 106])
        boxes.push({ x: safeX, y: y + dy, w: width, h: 32 })
    }
    const choice = boxes
      .slice(0, main || occupied ? boxes.length : 4)
      .find((r) => fits(r) && !dots.some((b) => intersects(r, b)))
    hide(label, (!choice && !main) || (zoom < 11.8 && !main && m.el.dataset.hub !== 'true'))
    if (!label.hidden) {
      const fallback = boxes[occupied ? 4 : 0]
      const box = choice ?? {
        ...fallback,
        x: Math.max(width / 2 + 6, Math.min(w - width / 2 - 6, x)),
        y: y - 39,
      }
      placeLabel(label, box, x, y)
      busy.push({ ...box, w: box.w + 9, h: box.h + 4 })
    }
  }
}
