import { isLanguage, translator, type Language } from '../shared/i18n'
import type { Database } from 'bun:sqlite'
import { privateDatabase } from './storage'
import { generateVAPIDKeys, type PushSubscription, type VapidKeys } from 'web-push'
import { requiresPreview } from '../shared/journey'
import type { Timetable } from '../shared/metro'
import {
  identifyRide,
  resolveRide,
  testDelay,
  type PushMessage,
  type RideRef,
  type WatchInfo,
} from '../shared/notifications'
import { nowSeconds } from '../shared/time'
import { PublicError } from './places'
import { decideStop, startCursor, type Cursor } from './stopAlerts'
import { deviceId, parseSubscription, webPushSender, type Sender } from './webPush'

type Pending = { message: PushMessage; after: number; until: number; attempts: number; done: boolean }
type Job = {
  id: string
  language?: Language
  subscription: PushSubscription
  expires: number
  pending?: Pending
} & ({ kind: 'test' } | { kind: 'ride'; info: WatchInfo; cursor: Cursor })

type Command = {
  language?: unknown
  action?: string
  id?: string
  ride?: RideRef
  mode?: string
  index?: number
  subscription?: unknown
}
type Row = { payload: string }
const invalid = () => new PublicError('Demande de notification invalide.')
function testMessage(language: Language): PushMessage {
  const tr = translator(language)
  return {
    title: tr('Haltigo Maps · Test réussi'),
    body: tr('Les alertes sont bien arrivées sur cet appareil. Bon trajet !'),
    language,
    test: true,
  }
}

export class PushService {
  private db: Database
  private send: Sender
  private busy = false
  readonly publicKey: string

  constructor(
    path: string,
    origin: string,
    private timetable: () => Promise<Timetable>,
    deliver?: Sender,
    private clock: () => number = nowSeconds,
  ) {
    const db = (this.db = privateDatabase(path))
    db.exec(`
      CREATE TABLE IF NOT EXISTS vapid (id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, device TEXT NOT NULL, kind TEXT NOT NULL, expires INTEGER NOT NULL,
        payload TEXT NOT NULL, UNIQUE(device,kind)
      );
    `)
    const keys: VapidKeys = db
      .transaction(() => {
        const row = db.query<Row, []>('SELECT payload FROM vapid WHERE id=1').get()
        if (row) return JSON.parse(row.payload)
        const created = generateVAPIDKeys()
        db.run('INSERT INTO vapid VALUES (1,?)', [JSON.stringify(created)])
        return created
      })
      .immediate()
    this.publicKey = keys.publicKey
    this.send = deliver ?? webPushSender(keys, origin)
    this.clean()
  }
  close() {
    this.db.close()
  }
  private clean() {
    this.db.run('DELETE FROM jobs WHERE expires<=?', [this.clock()])
  }
  private find(id: string): Job | undefined {
    const row = this.db
      .query<Row, [string, number]>('SELECT payload FROM jobs WHERE id=? AND expires>?')
      .get(id, this.clock())
    return row ? JSON.parse(row.payload) : undefined
  }
  private add(job: Job) {
    this.clean()
    const device = deviceId(job.subscription)
    const count = this.db.query<{ n: number }, []>('SELECT count(*) AS n FROM jobs').get()!.n
    if (count >= 32) throw new PublicError('Trop de suivis simultanés. Réessaie plus tard.', 429)
    if (
      job.kind === 'test' &&
      this.db.query("SELECT 1 FROM jobs WHERE device=? AND kind='test'").get(device)
    )
      throw new PublicError('Un essai est déjà en cours. Verrouille ton écran.', 429)
    this.db.run(
      `INSERT INTO jobs(id,device,kind,expires,payload) VALUES(?,?,?,?,?)
      ON CONFLICT(device,kind) DO UPDATE SET id=excluded.id,expires=excluded.expires,payload=excluded.payload`,
      [job.id, device, job.kind, job.expires, JSON.stringify(job)],
    )
  }
  private save(job: Job) {
    this.db.run('UPDATE jobs SET payload=? WHERE id=?', [JSON.stringify(job), job.id])
  }
  private remove(id: string) {
    this.db.run('DELETE FROM jobs WHERE id=?', [id])
  }

  async handle(input: unknown) {
    const {
      action,
      id,
      subscription,
      mode,
      ride: ref,
      index,
      language: requested,
    } = (input ?? {}) as Command
    const language = isLanguage(requested) ? requested : 'fr'
    if (action === 'test') {
      const after = this.clock() + testDelay
      this.add({
        id: crypto.randomUUID(),
        kind: 'test',
        subscription: parseSubscription(subscription),
        expires: after + 45,
        pending: { message: testMessage(language), after, until: after + 45, done: true, attempts: 0 },
      })
      return { after }
    }
    if (typeof id !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id))
      throw invalid()
    if (action === 'stop') {
      this.remove(id)
      return { stopped: true }
    }
    if (action === 'status' || action === 'claim') {
      const job = this.find(id)
      if (!job || job.kind !== 'ride') return { active: null, display: false }
      if (action === 'status') return { active: job.info }
      // When the foreground can confirm the stop first, let it display the
      // alert locally. Only an index is sent, never the phone's GPS fix.
      if (
        index == null ||
        !Number.isInteger(index) ||
        index < job.info.ride.from ||
        index > job.info.ride.to
      )
        throw invalid()
      if (index <= job.cursor.last) return { display: false }
      if (index === job.info.ride.to) this.remove(id)
      else {
        job.cursor.last = index
        delete job.pending
        this.save(job)
      }
      return { display: true }
    }
    if (action !== 'start' || (mode !== 'all' && mode !== 'arrival')) throw invalid()
    const target = parseSubscription(subscription)
    const tt = await this.timetable()
    const now = this.clock()
    const ride = resolveRide(tt, ref)
    const old = this.find(id)
    if (
      !ride ||
      !ride.from.board ||
      !ride.to.alight ||
      ride.run.cancelled ||
      (!old && requiresPreview(ride, now, false))
    )
      throw new PublicError('Les alertes nécessitent un trajet en direct encore desservi.', 409)
    const rideId = identifyRide(ride)
    if (old) {
      if (
        old.kind !== 'ride' ||
        old.subscription.endpoint !== target.endpoint ||
        JSON.stringify(old.info.ride) !== JSON.stringify(rideId)
      )
        throw invalid()
      old.info.mode = mode
      old.language = language
      old.subscription = target
      this.save(old)
      return { active: old.info }
    }
    const expires = Math.min(now + 3 * 3600, ride.to.arrival + 1800)
    const info = { ride: rideId, mode, expires } satisfies WatchInfo
    this.add({
      kind: 'ride',
      language,
      id,
      info,
      subscription: target,
      expires,
      cursor: startCursor(ride),
    })
    return { active: info }
  }

  // Reserve a delivery before awaiting the push service. A concurrent phone
  // fix or cancellation cannot re-create the row or send the same stop twice.
  private async deliver(job: Job) {
    const now = this.clock()
    const p = job.pending
    if (!p || now < p.after) return
    if (p.until <= now || p.attempts >= 3) {
      if (p.done) this.remove(job.id)
      else {
        delete job.pending
        this.save(job)
      }
      return
    }
    p.attempts++
    p.after = now + 8 * p.attempts
    this.save(job)
    const result = await this.send(job.subscription, p.message, p.until - now).catch(() => 'retry')
    const latest = this.find(job.id)
    if (!latest || latest.pending?.until !== p.until || latest.pending?.after !== p.after) return
    if (result === 'invalid' || (result === 'sent' && p.done)) this.remove(job.id)
    else if (result === 'sent') {
      delete latest.pending
      this.save(latest)
    }
  }
  async tick() {
    if (this.busy) return
    this.busy = true
    try {
      this.clean()
      const rows = this.db.query<{ id: string; kind: string }, []>('SELECT id,kind FROM jobs').all()
      if (!rows.length) return
      // A test is independent of the transit feed and still works after service hours.
      const tests = rows
        .filter((r) => r.kind === 'test')
        .map(({ id }) => {
          const job = this.find(id)
          return job && this.deliver(job)
        })
      const watches = rows.filter((r) => r.kind === 'ride')
      await Promise.all(tests)
      if (!watches.length) return
      const tt = await this.timetable()
      const now = this.clock()
      const trains = new Map(tt.trains(now, false).map((t) => [t.key, t]))
      await Promise.all(
        watches.map(async ({ id }) => {
          const job = this.find(id)
          if (!job || job.kind !== 'ride') return
          const ride = resolveRide(tt, job.info.ride)
          if (!ride) return this.remove(id)
          if (!job.pending?.done) {
            const step = decideStop(
              tt,
              ride,
              trains.get(ride.run.key),
              job.info.mode,
              job.cursor,
              now,
              job.language,
            )
            if (step.done && !step.message) return this.remove(id)
            if (step.message)
              job.pending = {
                message: { ...step.message, language: job.language ?? 'fr' },
                done: !!step.done,
                after: now,
                until: now + 40,
                attempts: 0,
              }
            if (step.last !== job.cursor.last || step.delay !== job.cursor.delay || step.message) {
              job.cursor = { last: step.last, delay: step.delay }
              this.save(job)
            }
          }
          await this.deliver(job)
        }),
      )
    } finally {
      this.busy = false
    }
  }
}
