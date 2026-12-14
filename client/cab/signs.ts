import { tr, locale } from '../../shared/i18n'
import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
} from 'three'
import { color, headsign, type Run, type Timetable } from '../../shared/metro'
import { clock } from '../../shared/time'
import { point, type Frame } from '../city/space'

export type Board = {
  index: number
  at: Frame
  x: number
  y: number
  turn: number
  width: number
  height?: number
  face?: 'name' | 'lines' | 'led' | 'exit' | 'ivory' | 'colour'
  opposite?: boolean
}
export type PlatformTime = { run: Run; tt: Timetable; at: number }
type Context = CanvasRenderingContext2D
const white = '#fffcf2'

export function platformLines({ run, tt }: PlatformTime, index: number, opposite = false) {
  const { station, platform } = run.visits[index]
  const onSide = (id: string) => (id === platform) !== opposite
  const lines = new Map<string, string>()
  for (const p of tt.data.patterns) {
    if (
      !p.stops.some(
        (id, i) => tt.data.platforms[id].station === station.id && onSide(id) && !p.noBoard.includes(i),
      )
    )
      continue
    const name = headsign(p)
      .replace(/^Gilly /, '')
      .replace(/^(Anderlues|Gosselies) .+$/, '$1')
    if (!lines.has(p.line)) lines.set(p.line, name)
  }
  return [...lines.entries()].sort()
}

type DepartureRow = { line: string; destination: string; time: string }
// Both faces use the same local timetable snapshot. Split by the actual
// TEC platform id so an M2 and an M4 can share the same side of the island.
export function platformInfo({ run, tt, at }: PlatformTime, index: number) {
  const { station, platform } = run.visits[index]
  const current: DepartureRow[] = [],
    opposite: DepartureRow[] = []
  for (const { run, visit } of tt.nextAt(station.id, at, undefined, 6)) {
    if (visit.departure - at >= 90 * 60) break
    if (run.cancelled || visit.skipped || !visit.board) continue
    const rows = visit.platform === platform ? current : opposite
    if (rows.length < 2)
      rows.push({ line: run.line, destination: headsign(run.pattern), time: clock(visit.departure) })
    if (current.length === 2 && opposite.length === 2) break
  }
  return { current, opposite }
}

export function nameBoard(
  ctx: Context,
  line: string,
  title: string,
  nameOnly: boolean,
  livery?: { backgroundColor: string; color: string },
) {
  ctx.fillStyle = nameOnly ? '#fafcff' : white
  ctx.fillRect(0, 0, 1024, 192)
  if (!nameOnly) {
    ctx.fillStyle = livery?.backgroundColor ?? color(line)
    ctx.fillRect(0, 0, 206, 192)
    ctx.fillStyle = '#273b57'
    ctx.fillRect(206, 181, 818, 11)
    ctx.fillStyle = livery?.color ?? (line === 'M3' ? '#11223d' : '#fff')
    ctx.font = '800 95px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(line, 103, 129, 174)
  }
  ctx.textAlign = 'center'
  ctx.fillStyle = nameOnly ? '#252735' : '#1b293e'
  ctx.font = nameOnly ? '500 122px Inter, sans-serif' : '680 87px Inter, sans-serif'
  ctx.fillText(
    title.toLocaleUpperCase(locale()),
    nameOnly ? 512 : 614,
    nameOnly ? 138 : 129,
    nameOnly ? 922 : 765,
  )
}
function direction(ctx: Context, lines: ReturnType<typeof platformLines>) {
  ctx.fillStyle = '#192e86'
  ctx.fillRect(0, 0, 1024, 280)
  ctx.strokeStyle = '#c9dbeb'
  ctx.lineWidth = 7
  ctx.strokeRect(4, 4, 1016, 272)
  const n = Math.max(lines.length, 1)
  for (const [i, [line, destination]] of lines.entries()) {
    const y = 140 + (i - (n - 1) / 2) * 82
    ctx.fillStyle = color(line)
    ctx.beginPath()
    ctx.arc(79, y, 36, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = line === 'M3' ? '#17233b' : white
    ctx.textAlign = 'center'
    ctx.font = '600 55px Inter, sans-serif'
    ctx.fillText(line.replace(/^M/, ''), 79, y + 20, 57)
    ctx.fillStyle = white
    ctx.textAlign = 'left'
    ctx.font = '550 62px Inter, sans-serif'
    ctx.fillText(destination.toLocaleUpperCase(locale()), 146, y + 21, 795)
  }
}
function departures(ctx: Context, rows: DepartureRow[], preview: boolean) {
  ctx.fillStyle = '#101721'
  ctx.fillRect(0, 0, 1024, 312)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#d3d9d4'
  ctx.font = '600 31px Inter, sans-serif'
  ctx.fillText(tr('LIGNE'), 24, 52)
  ctx.fillText(tr('DESTINATION'), 162, 52)
  ctx.fillText(preview ? tr('APERÇU') : tr('DÉPART'), 824, 52)
  ctx.fillStyle = '#fbffe7'
  ctx.font = 'bold 69px monospace'
  if (!rows.length) ctx.fillText('—', 26, 167)
  rows.forEach(({ line, destination, time }, i) => {
    const y = 160 + i * 97
    ctx.fillText(line, 28, y, 102)
    const label = destination
      .replace(/^Gosselies Faubourg de Bruxelles$/, 'Gosselies Fbg')
      .replace(/^Gilly Soleilmont$/, 'Soleilmont')
    ctx.fillText(label.toLocaleUpperCase(locale()), 162, y, 614)
    ctx.fillText(time, 812, y, 184)
  })
  ctx.fillStyle = '#111f3444'
  for (let x = 0; x < 1024; x += 7) ctx.fillRect(x, 70, 1.28, 242)
  for (let y = 70; y < 312; y += 7) ctx.fillRect(0, y, 1024, 1.28)
}

// An original non-repeating ribbon in the two palettes of the Waterloo
// platforms. The artwork is generated locally, without importing photographs.
function gallery(ctx: Context, vivid: boolean) {
  const palette = vivid
    ? ['#de4e31', '#e59849', '#1f604c', '#628fce', '#ad3424', '#eee5c6', '#29343c']
    : ['#1b1b20', '#836145', '#c1ad8d', '#392624', '#fdf7e5', '#a49882', '#282223']
  const bg = vivid ? '#e7d5ad' : '#f8f3df'
  const w = 2560,
    h = 192
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  const fill = (c: string, x: number, y: number, a: number, b: number) => {
    ctx.fillStyle = c
    ctx.fillRect(x, y, a, b)
  }
  function disk(x: number, y: number, r: number, c: string) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  let x = 0
  for (const [j, kind] of [...'arcqbaqrbcaraqbcr'].entries()) {
    const span = [176, 108, 155, 205, 141, 116, 169][j % 7]
    const c = (i: number) => palette[(3 * j + i) % palette.length]
    ctx.save()
    ctx.translate(x, 0)
    if (j % 2 === 1) {
      ctx.translate(span, h)
      ctx.rotate(Math.PI)
    }
    ctx.beginPath()
    ctx.rect(0, 0, span, h)
    ctx.clip()
    fill(vivid ? c(1) : bg, 0, 0, span, h)
    if (kind === 'a') {
      disk(span / 2, 125, 124, c(0))
      disk(span / 2, 125, 100, bg)
      disk(span / 2, 125, 70, c(1))
      disk(span / 2, 125, 50, c(3))
      fill(c(6), 0, 100, span, 9)
    } else if (kind === 'q') {
      fill(c(2), 0, 45, span, 147)
      fill(bg, 10, 57, span - 20, 135)
      fill(c(0), 25, 69, span - 50, 98)
      fill(c(4), 36, 79, span - 72, 77)
      fill(c(6), 45, 89, span - 90, 55)
      fill(c(3), span - 19, 0, 19, 45)
    } else if (kind === 'b') {
      ctx.transform(1, 0, -0.75, 1, 69, 0)
      fill(c(4), 0, 0, span * 0.49, h)
      fill(c(2), span * 0.48, 0, 24, h)
      fill(c(0), span * 0.63, 0, 14, h)
    } else if (kind === 'c') {
      disk(span, 98, 101, c(0))
      disk(span, 98, 88, bg)
      fill(c(3), span / 2 - 5, 0, 11, 101)
      fill(c(3), span / 2 - 5, 97, span, 9)
      fill(c(4), span / 2 + 6, 0, span, 97)
    } else {
      fill(c(5), 0, 0, span / 2, 192)
      disk(0, 0, span * 0.78, c(2))
      disk(0, 0, span * 0.42, bg)
      fill(c(0), 0, 152, span * 0.64, 14)
    }
    ctx.restore()
    x += span
  }
  const shadow = ctx.createLinearGradient(0, 0, 0, 192)
  shadow.addColorStop(0, '#0000001f')
  shadow.addColorStop(0.12, '#fff4d624')
  shadow.addColorStop(0.95, '#180f171a')
  shadow.addColorStop(1, '#180f1747')
  fill('#00000011', 0, 0, w, 1)
  ctx.fillStyle = shadow
  ctx.fillRect(0, 0, w, h)
}

// Batch every repeat of a sign, including its reverse, into one draw.
// The two directions need distinct textures only for service information.
export function boardGroups(boards: Board[]) {
  const groups = new Map<string, Board[]>()
  for (const board of boards) {
    const { index, face, opposite } = board
    const separate = (face === 'lines' || face === 'led') && opposite
    const key = [index, face, separate ? 1 : 0].join('/')
    let group = groups.get(key)
    if (!group) groups.set(key, (group = []))
    group.push(board)
  }
  return [...groups.values()]
}

export function signGeometry(boards: Board[]) {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  for (const { at, x, y, turn, width, height = (width * 192) / 1024 } of boards) {
    const angle = -Math.atan2(at.sin, at.cos) + turn
    const s = Math.sin(angle),
      c = Math.cos(angle)
    const [u, v, w] = point(at, x, y)
    const i = positions.length / 3
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const offset = (a - 0.5) * width
      positions.push(u + s * 0.078 + c * offset, v + (b - 0.5) * height, w + c * 0.078 - s * offset)
      uv.push(a, b)
    }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  return geo
}

export function displayGroup(boards: Board[], info: PlatformTime, preview: boolean) {
  const updates = new Map<number, ((data: ReturnType<typeof platformInfo>) => void)[]>()
  const meshes = boardGroups(boards).map((group) => {
    const { index, face, opposite } = group[0]
    const canvas = document.createElement('canvas')
    const mural = face === 'colour' || face === 'ivory'
    canvas.width = mural ? 2560 : 1024
    canvas.height = face === 'led' ? 312 : face === 'lines' ? 280 : 192
    const ctx = canvas.getContext('2d', { alpha: false })!
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = mural ? 4 : 2
    if (mural) gallery(ctx, face === 'colour')
    else if (face === 'led') {
      let prev = ''
      const listeners = updates.get(index) ?? []
      listeners.push((data) => {
        const rows = opposite ? data.opposite : data.current
        const next = JSON.stringify(rows)
        if (prev === next) return
        prev = next
        departures(ctx, rows, preview)
        texture.needsUpdate = true
      })
      updates.set(index, listeners)
    } else if (face === 'lines') direction(ctx, platformLines(info, index, opposite))
    else if (face === 'exit') {
      nameBoard(ctx, '', 'SORTIE  •  BD SOLVAY  •  PBA', true)
      ctx.fillStyle = '#218267'
      ctx.fillRect(25, 150, 970, 18)
    } else nameBoard(ctx, info.run.line, info.run.visits[index].station.name, face === 'name')
    return new Mesh(signGeometry(group), new MeshBasicMaterial({ map: texture }))
  })
  let last: Timetable | undefined,
    tick = -1
  function refresh(state: PlatformTime) {
    if (!updates.size) return
    const now = Math.floor(state.at / 5)
    if (last === state.tt && tick === now) return
    tick = now
    last = state.tt
    for (const [index, listeners] of updates) {
      const data = platformInfo(state, index)
      for (const update of listeners) update(data)
    }
  }
  refresh(info)
  return { meshes, refresh }
}
