import { useState } from 'react'
import { BellRing, MapPin, Navigation } from 'lucide-react'
import { tr } from '../../shared/i18n'
import { clock } from '../../shared/time'
import { serviceProgress, courseOf, type TripResult } from '../../shared/transit'
import { android, isAndroid, transitCommand, useAndroid, type NativeTrip } from '../android'
import type { Preferences } from '../preferences'
import { ChoiceField } from '../components/ChoiceField'
import { Modal, useModal } from '../components/Modal'
import { AndroidResume } from '../components/AndroidControls'

import type { SegmentChoice } from '../../shared/segment'
type Props = { trip: TripResult; selection: SegmentChoice; now: number; preferences: Preferences }

export function followingOnDevice(trip: TripResult, active?: NativeTrip) {
  const ride = active?.ride
  return ride?.operator === trip.line.operator && ride.trip === trip.ref && ride.date === trip.day
    ? ride
    : undefined
}
// Presentation only. Reconstruct the quantised leg on the displayed shape.
// A shared hint may never confirm a departure, arrival or boarding.
export function sharedOffset(trip: TripResult, active: NativeTrip | undefined, at: number) {
  const ride = followingOnDevice(trip, active)
  const step = active?.assistedStep
  if (
    !ride ||
    !active?.assistedAt ||
    active.source !== 'PEERS' ||
    active.stage !== 'RIDE' ||
    active.away ||
    active.assistedAt > at + 3 ||
    at - active.assistedAt > 18 ||
    step == null ||
    !Number.isInteger(step) ||
    step < ride.from * 64 ||
    step >= ride.to * 64 ||
    ride.to >= trip.calls.length
  )
    return
  const i = Math.floor(step / 64)
  const lengths = courseOf(trip.path).lengths
  const a = lengths[trip.offsets[i]],
    b = lengths[trip.offsets[i + 1]]
  if (!Number.isFinite(a + b) || b < a) return
  return a + (b - a) * ((step % 64) / 64)
}
// A private guidance marker follows the rider's section, which may start
// well past the first stop. It never becomes a public vehicle observation.
export function rideOffset(trip: TripResult, active: NativeTrip | undefined, at: number) {
  const ride = followingOnDevice(trip, active)
  if (
    !ride ||
    !active ||
    active.away ||
    (active.stage !== 'RIDE' && active.stage !== 'ALIGHT') ||
    active.source === 'WAIT' ||
    active.source === 'STALE' ||
    !(ride.from >= 0 && ride.from < ride.to && ride.to < trip.calls.length)
  )
    return
  if (active.source === 'PEERS') return sharedOffset(trip, active, at)
  const lengths = courseOf(trip.path).lengths
  const start = lengths[trip.offsets[ride.from]],
    end = lengths[trip.offsets[ride.to]]
  if (!Number.isFinite(start + end) || end <= start) return
  const stop = active.current
  if (stop != null && stop >= ride.from && stop <= ride.to) return lengths[trip.offsets[stop]]
  const fraction = active.progress / 1000
  if (fraction >= 0 && fraction <= 1) return start + fraction * (end - start)
}

export function boardingOptions(trip: TripResult, now: number, selection: SegmentChoice) {
  const calls = trip.calls
  const last = calls.findLastIndex((c) => c.alight && c.status !== 'skipped' && c.arrival >= now - 90)
  const progress = serviceProgress(trip, now)
  const initial =
    selection.start ??
    selection.index ??
    (progress?.index ? progress.index - (progress.atStop ? 0 : 1) : 0)
  const options = calls.flatMap((c, i) =>
    i < last && c.board && c.departure >= now - 5400
      ? [{ value: i, label: c.stop.name, detail: clock(c.departure) }]
      : [],
  )
  const chosen =
    options.find((o) => o.value === initial) ?? options.find((o) => o.value >= initial) ?? options.at(-1)
  return {
    options,
    from: chosen?.value ?? -1,
    to:
      selection.end &&
      chosen &&
      selection.end > chosen.value &&
      selection.end <= last &&
      calls[selection.end].alight
        ? selection.end
        : last,
  }
}
function Setup({ trip, now, preferences, selection, close }: Props & { close: () => void }) {
  const modal = useModal(close)
  const defaults = boardingOptions(trip, now, selection)
  const [from, setFrom] = useState(defaults.from)
  const [to, setTo] = useState(defaults.to)
  const [failed, fail] = useState(false)
  const calls = trip.calls
  const exits = calls.flatMap((c, i) =>
    i > from && c.alight && c.arrival >= now - 90
      ? [{ value: i, label: c.stop.name, detail: clock(c.arrival) }]
      : [],
  )
  const usable = defaults.options.some((x) => x.value === from) && exits.some((x) => x.value === to)
  const early = usable && calls[from].departure > now + 3600
  function start(aboard: boolean) {
    if (!usable || early) return
    if (!android(transitCommand(trip, from, to, preferences, aboard))) return fail(true)
    void modal.cancel()
  }
  return (
    <Modal title={tr('Arrêts et notifications')} icon={BellRing} control={modal}>
      <div className="preference-block">
        <h3>
          {trip.line.name} · {trip.destination}
        </h3>
        <p>
          {tr(
            'Vérifie ton arrêt de descente. Le suivi continue écran verrouillé si la localisation est autorisée.',
          )}
        </p>
        <label>{tr('Mon arrêt de départ')}</label>
        <ChoiceField
          label={tr('Mon arrêt de départ')}
          value={from}
          options={defaults.options}
          onChange={(i) => {
            setFrom(i)
            if (i >= to) setTo(trip.calls.findLastIndex((c) => c.alight))
          }}
        />
        <label>{tr('Mon arrêt de descente')}</label>
        <ChoiceField label={tr('Mon arrêt de descente')} value={to} options={exits} onChange={setTo} />
        {(failed || !usable || early) && (
          <p role="status" className="note">
            {tr(
              early
                ? 'Tu peux démarrer le suivi une heure avant le départ.'
                : 'Départ indisponible. Vérifie la connexion et les horaires.',
            )}
          </p>
        )}
        <button className="primary" disabled={!usable || early} onClick={() => start(false)}>
          <Navigation size={17} />
          {tr('Démarrer')}
        </button>
        {usable && now >= calls[from].departure - 180 && (
          <button className="soft-btn" onClick={() => start(true)}>
            {tr('Je suis à bord')}
          </button>
        )}
      </div>
    </Modal>
  )
}

export function TransitTracking(props: Props) {
  const device = useAndroid()
  const [setting, set] = useState(false)
  if (!isAndroid()) return null
  const { trip, now, selection } = props
  const active = device?.trip
  const ride = followingOnDevice(trip, active)
  if (device?.tracking) {
    return (
      <>
        <AndroidResume />
        {ride && active?.stage === 'RIDE' && (
          <ChoiceField<number>
            label={tr('Indiquer mon arrêt')}
            icon={MapPin}
            value={-1}
            options={trip.calls.flatMap((call, i) =>
              i >= ride.from && i <= ride.to && call.status !== 'skipped'
                ? [{ value: i, label: call.stop.name, detail: clock(call.arrival) }]
                : [],
            )}
            onChange={(index) => android({ type: 'correct', key: ride.key, index })}
          />
        )}
      </>
    )
  }
  if (boardingOptions(trip, now, selection).from === -1) return null
  return (
    <>
      <button className="primary be-full" disabled={device?.starting} onClick={() => set(true)}>
        <BellRing size={18} />
        {tr(device?.starting ? 'Démarrage du suivi…' : 'Suivre ma course')}
      </button>
      {setting && <Setup {...props} close={() => set(false)} />}
    </>
  )
}
