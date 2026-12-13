import type { Database } from 'bun:sqlite'
import { privateDatabase } from './storage'
import type { Polling } from '../shared/types'

const day = 86_400_000
const minute = 60_000
type Scope = Polling['scope']
type Pause = { status: 429 | 403; until: number }

// The VPS and the Mac have independent storage but share one Standard key.
// A new ledger leaves additional room for calls made before it was created.
const limits = {
  vps: { firstDay: 6000, daily: 8500, minute: 60, staticReserve: 4 },
  local: { firstDay: 1750, daily: 2500, minute: 30, staticReserve: 4 },
  anonymous: { firstDay: 98, daily: 98, minute: 8, staticReserve: 2 },
}

function intervals(scope: Scope, left: number) {
  if (scope === 'anonymous') return { positions: 2400, updates: 2400, alerts: 3600 }
  if (scope === 'local' && left <= 1100) return { positions: 120, updates: 360, alerts: 720 }
  if (scope === 'vps' && left <= 2500) return { positions: 40, updates: 160, alerts: 400 }
  if (left <= (scope === 'vps' ? 3500 : 1250)) return { positions: 15, updates: 60, alerts: 180 }
  return { positions: 5, updates: 30, alerts: 90 }
}

export class TecQuota {
  private db: Database
  private opened: number

  constructor(
    path: string,
    private scope: Scope,
    private now = Date.now,
  ) {
    const db = (this.db = privateDatabase(path))
    db.exec(`
      CREATE TABLE IF NOT EXISTS calls (at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS calls_by_time ON calls(at);
      CREATE TABLE IF NOT EXISTS quota (
        id INTEGER PRIMARY KEY, opened INTEGER NOT NULL, status INTEGER, until INTEGER
      );
    `)
    db.run('INSERT OR IGNORE INTO quota(id, opened) VALUES (1, ?)', [now()])
    this.opened = db.query<{ opened: number }, []>('SELECT opened FROM quota WHERE id=1').get()!.opened
  }

  private count(now: number) {
    const cap = limits[this.scope]
    const limit = now - this.opened < day ? cap.firstDay : cap.daily
    const used = this.db
      .query<{ n: number }, [number]>('SELECT count(*) AS n FROM calls WHERE at>?')
      .get(now - day)!.n
    return { used, limit }
  }

  private paused(now: number) {
    return this.db
      .query<Pause, [number]>('SELECT status, until FROM quota WHERE id=1 AND until>?')
      .get(now)
  }

  status(): Polling {
    const now = this.now()
    const { used, limit } = this.count(now)
    const left = limit - used
    const pause = this.paused(now)
    const paused =
      pause?.status === 403
        ? 'access'
        : pause || left <= limits[this.scope].staticReserve
          ? 'quota'
          : undefined
    return { scope: this.scope, used, limit, ...intervals(this.scope, left), paused }
  }

  // Reserve before doing any I/O. Timeouts and conditional requests count too.
  reserve(archive: boolean): Pause | undefined {
    return this.db
      .transaction((): Pause | undefined => {
        const now = this.now()
        const pause = this.paused(now)
        if (pause) return pause
        const cap = limits[this.scope]
        this.db.run('DELETE FROM calls WHERE at<=?', [now - day])
        const { used, limit } = this.count(now)
        const allowed = archive ? limit : limit - cap.staticReserve
        if (used >= allowed) {
          const { at } = this.db
            .query<{ at: number }, [number]>('SELECT at FROM calls ORDER BY at LIMIT 1 OFFSET ?')
            .get(used - allowed)!
          const reset = limit < cap.daily ? Math.min(at + day, this.opened + day) : at + day
          return { status: 429, until: reset }
        }
        const recent = this.db
          .query<{ at: number }, [number, number]>(
            'SELECT at FROM calls WHERE at>? ORDER BY at DESC LIMIT 1 OFFSET ?',
          )
          .get(now - minute, cap.minute - 1)
        if (recent) return { status: 429, until: recent.at + minute }
        this.db.run('INSERT INTO calls(at) VALUES (?)', [now])
      })
      .immediate()
  }

  pause({ status, until }: Pause) {
    this.db.run('UPDATE quota SET status=?, until=? WHERE id=1 AND (until IS NULL OR until<?)', [
      status,
      until,
      until,
    ])
  }

  close() {
    this.db.close()
  }
}
