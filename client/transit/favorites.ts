import type { BoardResult, LineInfo, TransitStop } from '../../shared/transit'

interface SavedDeparture {
  line: LineInfo
  destination: string
  number?: string
  time: number
}
export type SavedStop = TransitStop & { saved?: { at: number; departures: SavedDeparture[] } }

// Deliberately omit the passenger's location, live delays, platform changes,
// journey identifiers and alerts. Only explicitly starred stops use storage.
export function saveStop(stop: TransitStop, board: BoardResult | undefined, at: number): SavedStop {
  if (!board || board.stop.id !== stop.id) return { ...stop, saved: undefined }
  const departures = board.departures
    .filter(
      (c) =>
        c.board &&
        c.status !== 'cancelled' &&
        c.status !== 'skipped' &&
        c.scheduled >= at &&
        c.scheduled <= at + 86400,
    )
    .map(({ line, destination, number, scheduled }) => ({ line, destination, number, time: scheduled }))
    .sort((a, b) => a.time - b.time)
    .slice(0, 32)
  return { ...board.stop, saved: { at, departures } }
}
export function savedDepartures(stop: SavedStop | undefined, now: number) {
  const copy = stop?.saved
  if (!copy || copy.at > now + 90 || now - copy.at > 86400) return
  const departures = copy.departures.filter((d) => d.time >= now)
  return departures.length ? { at: copy.at, departures } : undefined
}
