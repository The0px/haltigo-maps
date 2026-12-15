import { mkdir, stat, unlink, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { operators, type Operator } from '../../shared/transit'
import { nowSeconds } from '../../shared/time'
import { tec } from '../bmc'
import { PublicError } from '../places'
import { networksFor, parseQuery } from './query'
import { feeds, feedPath, feedRoot } from './schema'
import type { Channel } from './realtime'
import type { Task } from './worker'

type Pending = { done: (v: unknown) => void; fail: (e: Error) => void; timer: Timer }
const unavailable = () => new PublicError('Le service est momentanément indisponible.', 503)
const hour = 3600000
export class NationalService {
  private worker?: Worker
  private seq = 0
  private pending = new Map<number, Pending>()
  private inactive?: Timer
  private syncing = false
  private checkAfter = 0
  private failureCount = new Map<Operator, number>()
  private retryAt = new Map<Operator, number>()
  private snapshots = new Map<Channel, Uint8Array>()
  private sent = new WeakSet<Uint8Array>()
  constructor(
    private live: (map: boolean) => Promise<unknown>,
    private refreshMetro: (archive: string, published: number) => Promise<void>,
  ) {}
  remember = (channel: Channel, bytes: Uint8Array) => {
    this.snapshots.set(channel, bytes)
  }
  private send(task: Task) {
    if (!this.worker) {
      const worker = (this.worker = new Worker(new URL('./worker.ts', import.meta.url).href, {
        smol: true,
      }))
      worker.onmessage = ({ data: { id, value, error } }) => {
        const p = this.pending.get(id)
        if (!p) return
        this.pending.delete(id)
        clearTimeout(p.timer)
        if (error) p.fail(unavailable())
        else if (value === undefined) p.fail(new PublicError('Arrêt inconnu.', 404))
        else p.done(value)
      }
      worker.onerror = () => {
        if (worker === this.worker) this.close()
      }
    }
    clearTimeout(this.inactive)
    this.inactive = setTimeout(() => this.close(), 15 * 60_000).unref()
    this.worker.postMessage(task)
  }
  close() {
    clearTimeout(this.inactive)
    this.worker?.terminate()
    this.worker = undefined
    this.sent = new WeakSet()
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.fail(unavailable())
    }
    this.pending.clear()
  }
  async handle(body: unknown) {
    const now = nowSeconds()
    const query = parseQuery(body, now)
    const agencies = networksFor(query, now)
    if (this.pending.size >= 24) throw unavailable()
    if (agencies.includes('tec')) {
      const map = query.action === 'area'
      // The first TEC map has no previous observations to draw while the
      // national position feed downloads. Do not retry or charge a second call.
      const waitMs = map && !this.snapshots.has('positions') ? 3200 : 1850
      await Promise.race([this.live(map).catch(() => {}), Bun.sleep(waitMs)])
      for (const [channel, bytes] of this.snapshots) {
        if (this.sent.has(bytes)) continue
        this.send({ kind: 'tec', channel, bytes })
        this.sent.add(bytes)
      }
    }
    if (this.pending.size >= 24) throw unavailable()
    const id = ++this.seq
    return new Promise((done, fail) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        fail(unavailable())
      }, 12000)
      this.pending.set(id, { done, fail, timer })
      this.send({ kind: 'query', id, query, agencies, until: Date.now() + 10000 })
    })
  }
  async sync() {
    if (this.syncing || Date.now() < this.checkAfter) return
    this.syncing = true
    try {
      await mkdir(feedRoot, { recursive: true })
      for (const id of operators) {
        if (Date.now() < (this.retryAt.get(id) ?? 0)) continue
        try {
          if (await this.update(id)) {
            if (id === 'tec') this.sent = new WeakSet()
            if (this.worker) this.send({ kind: 'replace', agency: id })
          }
          this.failureCount.delete(id)
          this.retryAt.delete(id)
        } catch {
          // One temporary outage at startup should not hide a network for a
          // whole hour. Back off independently, including on an empty volume.
          const count = Math.min((this.failureCount.get(id) ?? 0) + 1, 4)
          this.failureCount.set(id, count)
          this.retryAt.set(id, Date.now() + Math.min(hour, 600_000 * 2 ** (count - 1)))
          console.warn('Using last available timetable', id)
        }
      }
      this.checkAfter = Math.min(Date.now() + hour, ...this.retryAt.values())
    } catch {
      this.checkAfter = Date.now() + 600_000
      console.warn('Timetable storage unavailable')
    } finally {
      this.syncing = false
    }
  }
  private async update(id: Operator) {
    const path = feedPath(id)
    const stamp = (await stat(path).catch(() => undefined))?.mtimeMs
    if (stamp && Date.now() - stamp < 20 * hour) return false
    const tag = path + '.etag'
    const previous = stamp
      ? await Bun.file(tag)
          .text()
          .catch(() => undefined)
      : undefined
    const response = await tec.request('static', previous, feeds[id])
    if (response.status === 304 && stamp) {
      await utimes(path, new Date(), new Date())
      return false
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw unavailable()
    }
    const published = (Date.parse(response.headers.get('last-modified') ?? '') || Date.now()) / 1000
    const file = join(feedRoot, id + '-download.zip')
    try {
      const writer = Bun.file(file).writer()
      try {
        let bytes = 0
        for await (const part of response.body) {
          bytes += part.byteLength
          if (bytes > 450 * 1024 * 1024) throw unavailable()
          writer.write(part)
        }
      } finally {
        await writer.end()
      }
      if (id === 'tec')
        await this.refreshMetro(file, published).catch(() =>
          console.warn('Keeping the previous Charleroi timetable'),
        )
      const processFeed = Bun.spawn(
        [
          process.execPath,
          '--smol',
          join(import.meta.dir, 'import.ts'),
          id,
          file,
          String(Math.floor(published)),
        ],
        { stdout: 'inherit', stderr: 'ignore' },
      )
      if (await processFeed.exited) throw unavailable()
      await Bun.write(tag, response.headers.get('etag') ?? '')
      return true
    } finally {
      await unlink(file).catch(() => {})
    }
  }
}
