import type { Map as GlMap } from 'maplibre-gl'
import type { Coord } from '../../shared/types'
import { modelLength, type Trams } from './train'

export type MarkerRef = {
  id: string
  point: Coord
  el: HTMLElement
  kind: 'station' | 'train' | 'pin'
  priority: number
  label?: HTMLElement
  width: number
}
type Rect = { x: number; y: number; w: number; h: number }
function intersects(a: Rect, b: Rect) {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h
}
function placeLabel(label: HTMLElement, target: Rect, x: number, y: number) {
  label.style.transform = `translate(-50%,-50%) translate(${target.x - x}px,${target.y - y}px)`
}
const labelSizes = new Map<string, number>()
export function collectMarkers(root: HTMLElement, train?: string, station?: string, end?: string) {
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
    const ref = { el, id, kind, point, priority, label, width: 0 }
    if (kind === 'station' && label) {
      const key = `${innerWidth <= 760}-${id}-${priority}`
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
export function layoutMarkers(map: GlMap, trams: Trams | undefined, marks: MarkerRef[]) {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  const zoom = map.getZoom(),
    phone = w <= 760
  const busy: Rect[] = [],
    dots: Rect[] = [],
    vehicles: Rect[] = []
  if (phone) busy.push({ x: w - 31, y: h - (map.getPadding().bottom ?? 0) - 68, w: 52, h: 160 })
  const stationLabels: { m: MarkerRef; x: number; y: number; main: boolean; occupied: boolean }[] = []
  const fits = (r: Rect) =>
    r.x - r.w / 2 > 4 &&
    r.x + r.w / 2 < w - 4 &&
    r.y - r.h / 2 > 3 &&
    r.y + r.h / 2 < h - 3 &&
    !busy.some((b) => intersects(r, b))
  for (const m of marks) {
    const pose = m.kind === 'train' ? trams?.pose(m.id) : undefined
    const { x, y } = map.project(pose?.coord ?? m.point)
    const hidden = x < -90 || x > w + 90 || y < -90 || y > h + 90
    const el = m.el
    el.hidden = hidden
    if (hidden) continue
    el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`
    if (m.kind === 'pin') {
      busy.push({ x, y: y - 12, w: 43, h: 58 })
      continue
    }
    if (m.kind === 'train') {
      const size = phone ? 34 : 43
      const angle = (((pose?.bearing ?? 0) - map.getBearing()) * Math.PI) / 180
      const length = modelLength(zoom, phone) * (m.priority === 6 ? 1.19 : 1)
      const dx = Math.abs(length * Math.sin(angle)) / 2
      const dy = Math.abs(length * Math.cos(angle) * Math.cos((map.getPitch() * Math.PI) / 180)) / 2
      const body = { x, y: y - 7, w: 2 * dx + 21, h: 2 * dy + (phone ? 24 : 31) }
      const options = [
        [0, -dy - (phone ? 33 : 39)],
        [dx + size / 2 + 14, -10],
        [-dx - size / 2 - 14, -10],
        [0, dy + 25],
      ].map(([ax, ay]) => ({ x: x + ax, y: y + ay, w: size, h: phone ? 23 : 28 }))
      const slot = options.find(fits)
      m.label!.hidden = !slot && m.priority < 6
      if (!m.label!.hidden) {
        const target = slot ?? options[0]
        placeLabel(m.label!, target, x, y)
        busy.push(target)
      }
      busy.push(body)
      vehicles.push({ x, y, w: Math.min(body.w, 45), h: Math.min(body.h, 35) })
      continue
    }
    const main = m.priority > 1
    const dot = { x, y, w: main ? 24 : 15, h: main ? 24 : 15 }
    if (!main && dots.some((b) => intersects(b, dot))) {
      el.hidden = true
      continue
    }
    const occupied = vehicles.some((b) => intersects(b, dot))
    el.classList.toggle('occupied', occupied)
    el.classList.toggle('distant', zoom < 12.9)
    if (!occupied) dots.push(dot)
    stationLabels.push({ m, x, y, main, occupied })
  }
  for (const { m, x, y, main, occupied } of stationLabels) {
    const width = m.width
    const label = m.label!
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
    label.hidden = (!choice && !main) || (zoom < 11.8 && !main && m.el.dataset.hub !== 'true')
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
