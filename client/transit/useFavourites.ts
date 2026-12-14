import { useMemo, useEffect } from 'react'
import { tr } from '../../shared/i18n'
import type { Station } from '../../shared/types'
import type { BoardResult, TransitStop } from '../../shared/transit'
import { useStored } from '../data'
import { mergeStops, localStation, saveStop, type SavedStop } from './favorites'

export function useFavourites(
  stations: Record<string, Station>,
  now: number,
  feedback: (msg: string) => void,
) {
  const [legacy, remember, legacyError] = useStored<string[]>('favorites', [])
  const [saved, save, saveError] = useStored<SavedStop[]>('transit-favourites', [])
  const all = useMemo(() => mergeStops(saved, legacy, stations), [saved, legacy, stations])
  const local = useMemo(() => all.flatMap((s) => localStation(s, stations)?.id ?? []), [all, stations])
  useEffect(() => {
    if (saveError || legacyError) feedback(tr('Impossible d’enregistrer ce favori sur cet appareil.'))
  }, [saveError, legacyError])
  useEffect(() => {
    if (!saved.some((s) => s.saved && now - s.saved.at > 86400)) return
    save((list) =>
      list.map((stop) =>
        stop.saved && now - stop.saved.at > 86400 ? { ...stop, saved: undefined } : stop,
      ),
    )
  }, [saved, Math.floor(now / 60)])
  function toggle(stop: TransitStop, board?: BoardResult) {
    const removing = all.some((s) => s.id === stop.id)
    const station = localStation(stop, stations)
    if (station)
      remember((ids) => (removing ? ids.filter((id) => id !== station.id) : [station.id, ...ids]))
    save((prev) =>
      removing
        ? prev.filter((s) => s.id !== stop.id)
        : [saveStop(stop, board, now), ...prev].slice(0, 40),
    )
  }
  function refresh(stop: SavedStop, board: BoardResult) {
    const latest = saveStop(stop, board, now)
    save((list) =>
      list.some((s) => s.id === latest.id)
        ? list.map((s) => (s.id === latest.id ? latest : s))
        : list.length < 40
          ? [latest, ...list]
          : list,
    )
  }
  return { all, local, toggle, refresh }
}
