import { privateDatabase } from './storage'
import { mapDay, mapWindow, withinMapBudget, type MapCount, type MapUse } from '../shared/mapBudget'

// Debit before contacting the provider, even if a request later times out.
// Entries are anonymous, without a location, search string, IP or token.
export function serverMapBudget(path: string) {
  const db = privateDatabase(path)
  db.exec(`CREATE TABLE IF NOT EXISTS calls (service TEXT NOT NULL, stamp INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS recent ON calls(service, stamp)`)
  const prune = db.query('DELETE FROM calls WHERE stamp <= ?')
  const count = db.query<MapCount, [number, string, number]>(
    'SELECT COUNT(*) AS rolling, COUNT(*) FILTER (WHERE stamp > ?) AS day FROM calls WHERE service = ? AND stamp > ?',
  )
  const insert = db.query('INSERT INTO calls (service, stamp) VALUES (?,?)')
  function available(service: MapUse, now = Date.now()) {
    const used = count.get(now - mapDay, service, now - mapWindow)
    return !!used && withinMapBudget(service, 'server', used)
  }
  const reserve = db.transaction((service: MapUse, now: number) => {
    prune.run(now - mapWindow)
    if (!available(service, now)) return false
    insert.run(service, now)
    return true
  })
  return {
    available,
    take(service: MapUse, now = Date.now()) {
      try {
        return reserve.immediate(service, now)
      } catch {
        return false
      }
    },
    close: () => db.close(),
  }
}
