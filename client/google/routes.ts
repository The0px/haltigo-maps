import type { FeatureCollection, LineString } from 'geojson'
import type { Coord } from '../../shared/types'
import { world, type Ground, type Pixel } from './camera'

// Only Haltigo transit and footpath data enters this canvas. The Google
// map underneath retains its own renderer, labels and attribution.
type Fields = Record<string, string | number | boolean>
type Stroke = {
  id: string
  source: string
  minzoom?: number
  paint: Record<string, unknown>
  filter?: unknown
}
type Line = { points: Pixel[]; fields: Fields; left: number; right: number; top: number; bottom: number }
function prepare(data: FeatureCollection<LineString>): Line[] {
  return data.features.flatMap((f) => {
    if (f.geometry.coordinates.length < 2) return []
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity
    const points = f.geometry.coordinates.map((c) => {
      const p = world(c as Coord)
      left = Math.min(p.x, left)
      right = Math.max(p.x, right)
      top = Math.min(p.y, top)
      bottom = Math.max(p.y, bottom)
      return p
    })
    return [{ points, left, right, top, bottom, fields: f.properties ?? {} }]
  })
}
// Interpret the small, shared set of line paint expressions used by
// attachRails and the national network. Keep their colours in one place.
function value(v: unknown, fields: Fields): unknown {
  if (!Array.isArray(v)) return v
  switch (v[0]) {
    case 'get':
      return fields[v[1]]
    case '+':
      return Number(value(v[1], fields)) + Number(value(v[2], fields))
    case 'case':
      return value(value(v[1], fields) ? v[2] : v[3], fields)
    case '==':
      return value(v[1], fields) === value(v[2], fields)
  }
}
function pathFor(points: Pixel[], offset: number) {
  const path = new Path2D()
  let last: Pixel | undefined
  for (let i = 0; i < points.length; i++) {
    const p = points[i],
      a = points[Math.max(0, i - 1)],
      b = points[Math.min(points.length - 1, i + 1)]
    if (last && i < points.length - 1 && Math.abs(p.x - last.x) + Math.abs(p.y - last.y) < 0.65) continue
    const k = offset / (Math.hypot(b.x - a.x, b.y - a.y) || 1)
    const x = p.x - (b.y - a.y) * k,
      y = p.y + (b.x - a.x) * k
    if (!last || Math.abs(last.x - p.x) + Math.abs(last.y - p.y) > 150000) path.moveTo(x, y)
    else path.lineTo(x, y)
    last = p
  }
  return path
}
export class Lines {
  readonly layers = new Map<string, Stroke>()
  readonly hidden = new Set<string>()
  readonly sources = new Map<
    string,
    { setData: (data: FeatureCollection<LineString>) => void; lines: Line[] }
  >()
  private dirty = true
  private previous?: Ground
  constructor(
    private canvas: HTMLCanvasElement,
    private refresh: () => void,
  ) {}
  invalidate() {
    this.dirty = true
    this.refresh()
  }
  add(id: string, collection: FeatureCollection<LineString>) {
    const src = {
      lines: prepare(collection),
      setData: (data: FeatureCollection<LineString>) => {
        src.lines = prepare(data)
        this.invalidate()
      },
    }
    this.sources.set(id, src)
    this.invalidate()
  }
  draw(ground: Ground) {
    if (!this.dirty && this.previous === ground) return
    this.dirty = false
    this.previous = ground
    const { width, height, zoom } = ground.frame
    if (!(width > 0 && height > 0)) return
    const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3000000 / (width * height)))
    const canvas = this.canvas
    const w = Math.round(width * density),
      h = Math.round(height * density)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    const margin = 48
    const box = [
      [-margin, -margin],
      [width + margin, -margin],
      [-margin, height + margin],
      [width + margin, height + margin],
    ].map((p) => world(ground.unproject(p as Coord)))
    const left = Math.min(...box.map((p) => p.x)),
      right = Math.max(...box.map((p) => p.x))
    const top = Math.min(...box.map((p) => p.y)),
      bottom = Math.max(...box.map((p) => p.y))
    const cache = new Map<Line, { points: Pixel[]; paths: Map<number, Path2D> }>()
    for (const layer of this.layers.values()) {
      if (this.hidden.has(layer.id) || zoom < (layer.minzoom ?? 0)) continue
      for (const line of this.sources.get(layer.source)?.lines ?? []) {
        if (line.right < left || line.left > right || line.bottom < top || line.top > bottom) continue
        const { fields } = line
        if (layer.filter && !value(layer.filter, fields)) continue
        const paint = (name: string) => value(layer.paint['line-' + name], fields)
        const offset = Number(paint('offset') ?? 0)
        let record = cache.get(line)
        if (!record) {
          record = { points: line.points.map((p) => ground.pixel(p)), paths: new Map() }
          cache.set(line, record)
        }
        let path = record.paths.get(offset)
        if (!path) {
          path = pathFor(record.points, offset)
          record.paths.set(offset, path)
        }
        const dash = layer.paint['line-dasharray'] as number[] | undefined
        ctx.strokeStyle = String(paint('color'))
        ctx.lineWidth = Number(paint('width') ?? 5)
        ctx.globalAlpha = Number(paint('opacity') ?? 1)
        ctx.setLineDash(dash?.map((d) => d * ctx.lineWidth) ?? [])
        ctx.stroke(path)
      }
    }
  }
}
