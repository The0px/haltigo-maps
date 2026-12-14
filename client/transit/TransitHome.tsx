import type { ReactNode } from 'react'
import { CornerUpRight, LocateFixed, X } from 'lucide-react'
import { tr } from '../../shared/i18n'
import { today } from '../../shared/time'
import type { AreaResult, BoardResult, RunInfo, TransitStop } from '../../shared/transit'
import type { Place } from '../../shared/types'
import { BoardCard } from '../components/Board'
import { JourneyTime, type TimeChoice } from '../components/JourneyTime'
import { RouteFields, PlaceIcon } from '../components/Planner'
import { Alerts, Loading, operatorLabel } from './common'
import { DepartureRow } from './Details'

export type Side = 'from' | 'to'
export type Location = TransitStop | Place
export type Form = Partial<Record<Side, Location>>
export const draftPlace = (place?: Location): Place | undefined =>
  place && 'operator' in place
    ? {
        name: place.name,
        coord: place.coord,
        detail: operatorLabel(place.operator),
        source: 'station',
        kind: 'transport',
      }
    : place

export function NetworkPlanner({
  form,
  update,
  search,
  gps,
  locate,
  find,
  timing,
  children,
}: {
  form: Form
  update: (f: Form) => void
  search: (side: Side) => void
  gps: boolean
  locate: () => void
  find: () => void
  timing: TimeChoice
  children: ReactNode
}) {
  function field(side: Side) {
    const from = side === 'from'
    const place = form[side]
    return (
      <div className="place-input">
        <PlaceIcon origin={from} />
        <button
          className="place-choice"
          aria-label={tr(from ? 'Point de départ' : 'Destination') + (place ? ' · ' + place.name : '')}
          data-empty={!place || undefined}
          onClick={() => search(side)}
        >
          {place?.name ?? tr(from ? 'Adresse de départ' : 'Où vas-tu ?')}
        </button>
        {place ? (
          <button
            className="clear-input"
            aria-label={tr(from ? 'Effacer le départ' : 'Effacer l’arrivée')}
            onClick={() => update({ ...form, [side]: undefined })}
          >
            <X size={16} />
          </button>
        ) : (
          from && (
            <button
              aria-label={tr('Utiliser ma position comme départ')}
              title={tr('Ma position')}
              disabled={gps}
              className="clear-input gps-quick"
              onClick={locate}
            >
              <LocateFixed size={19} />
            </button>
          )
        )}
      </div>
    )
  }
  return (
    <div className="planner">
      <RouteFields
        from={field('from')}
        to={field('to')}
        swap={() => update({ from: form.to, to: form.from })}
      />
      <JourneyTime choice={timing} />
      <div className="line-picker">
        <span>{tr('Ligne')}</span>
        {children}
      </div>
      <div className="plan-button">
        <button
          className="primary"
          onClick={() => (!form.from ? search('from') : !form.to ? search('to') : find())}
        >
          <CornerUpRight size={19} strokeWidth={2.5} />
          {tr('Calculer l’itinéraire')}
        </button>
      </div>
    </div>
  )
}

type Load = { error?: string; loading: boolean; retry: () => void }
export function NearbyBoard({
  stop,
  state,
  now,
  favorite,
  toggle,
  select,
  timetable,
  trip,
}: {
  stop?: TransitStop
  state: Load & { value?: BoardResult }
  now: number
  favorite: boolean
  toggle: () => void
  select: () => void
  timetable: () => void
  trip: (d: RunInfo) => void
}) {
  const departures =
    state.value?.departures
      .filter((d) => d.board && d.status !== 'cancelled' && d.status !== 'skipped')
      .slice(0, 3) ?? []
  return (
    <BoardCard
      station={stop ?? { name: tr('Gare, arrêt ou ligne') }}
      day={departures[0] && today(departures[0].departure)}
      now={now}
      favorite={favorite}
      toggleFavorite={stop ? toggle : undefined}
      selectStation={select}
      showSchedule={stop ? timetable : select}
    >
      <Loading state={state} />
      {departures.map((d) => (
        <DepartureRow v={d} key={d.day + d.ref + d.index} now={now} choose={() => trip(d)} />
      ))}
      {!departures.length && !state.loading && !state.error && (
        <p className="hint">
          {tr(stop ? 'Aucun départ publié pour cette sélection.' : 'Aucun arrêt pour ce filtre.')}
        </p>
      )}
    </BoardCard>
  )
}

export function AreaTraffic({ state }: { state: Load & { value?: AreaResult } }) {
  const regions = state.value?.traffic ?? []
  return (
    <>
      <Loading state={state} />
      {state.value && (
        <>
          <h3>{tr('Autour de la carte')}</h3>
          {regions.map((feed) => (
            <section key={feed.operator} className="be-traffic">
              <h3>{operatorLabel(feed.operator)}</h3>
              {feed.alerts.length ? (
                <Alerts data={feed} expanded />
              ) : (
                <p className="be-notice">
                  {tr(
                    feed.alertsTime
                      ? 'Aucune perturbation signalée dans cette zone.'
                      : 'Les perturbations ne sont pas disponibles pour le moment.',
                  )}
                </p>
              )}
            </section>
          ))}
          {!regions.length && <p className="be-notice">{tr('Aucun arrêt à proximité.')}</p>}
        </>
      )}
    </>
  )
}
