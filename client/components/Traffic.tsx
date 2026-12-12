import { useState } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Info,
  Radio,
  TriangleAlert,
} from 'lucide-react'
import { clock, dayLabel, localTime, today } from '../../shared/time'
import { fresh, headsign, type Timetable } from '../../shared/metro'
import { concerns } from '../../shared/alerts'
import type { Line } from '../../shared/types'
import { Badge, Close, Header, Lines } from './Common'

export function TimeMenu({
  tt,
  now,
  at,
  close,
  select,
}: {
  tt: Timetable
  now: number
  at: number
  close: () => void
  select: (v: number | null) => void
}) {
  const [day, setDay] = useState(today(at))
  const [time, setTime] = useState(clock(at))
  return (
    <section className="time-menu card" aria-label="Choisir le départ">
      <header className="sub-heading">
        <h3>Heure de départ</h3>
        <Close onClick={close} />
      </header>
      <button className="soft-btn full-width" onClick={() => select(null)}>
        <Radio size={17} />
        En direct · {clock(now)}
      </button>
      <div className="date-direction">
        <label className="select-wrap">
          <CalendarDays size={16} />
          <input
            type="date"
            aria-label="Date de départ"
            value={day}
            min={tt.days[0]}
            max={tt.days.at(-1)}
            onChange={(e) => setDay(e.target.value)}
          />
        </label>
        <label className="select-wrap">
          <Clock3 size={16} />
          <input
            type="time"
            aria-label="Heure de départ"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
      </div>
      <button
        className="primary"
        disabled={!time || !day || day < tt.days[0] || day > tt.days.at(-1)!}
        onClick={() => select(localTime(day, time))}
      >
        Voir les horaires
      </button>
      <p className="hint">
        Les positions de l’aperçu sont calculées à partir des horaires. Heure de Bruxelles.
      </p>
    </section>
  )
}

type InfoProps = { tt: Timetable; now: number; back: () => void; offline: boolean }
export function Traffic({ tt, now, back, offline, info }: InfoProps & { info: () => void }) {
  const [line, select] = useState<Line>()
  const items = concerns(tt, now).filter((a) => !line || a.lines.includes(line))
  const regular = items.filter((a) => !a.trips.length || !a.cancelled)
  const cancelled = new Map<
    string,
    { date: string; time: number; line: Line; label: string; link?: string }
  >()
  for (const a of items.filter((a) => a.cancelled)) {
    for (const t of a.trips) {
      const date = t.date ?? today(now)
      const run = tt.day(date).find((r) => r.trip.id === t.id)
      if (run && run.last < now - 120) continue
      cancelled.set(date + t.id, {
        date,
        time: run?.first ?? 0,
        line: run?.line ?? a.lines[0],
        label: run ? run.visits[0].station.name + ' → ' + headsign(run.pattern) : a.detail,
        link: a.link,
      })
    }
  }
  const dayGroups = new Map<string, typeof removed>()
  const removed = [...cancelled.values()].sort((a, b) => a.date.localeCompare(b.date) || a.time - b.time)
  for (const c of removed) dayGroups.set(c.date, [...(dayGroups.get(c.date) ?? []), c])
  const ok = !offline && fresh(tt.live?.alerts, now, 1800) && !tt.live?.alerts.error
  return (
    <>
      <Header
        title="Info trafic"
        onBack={back}
        actions={
          <button className="icon-btn" aria-label="Sources et état du réseau" onClick={info}>
            <Info size={20} />
          </button>
        }
      />
      <div className="sub-filters">
        <Lines value={line} lines={tt.lines} onChange={select} />
      </div>
      <div className="content-scroll">
        <div className={'note ' + (!ok ? 'warning' : '')}>
          {ok ? (
            <>
              <Radio size={17} />
              Actualisé à {clock(tt.live!.alerts.timestamp)} · LETEC
            </>
          ) : (
            <>
              <TriangleAlert size={17} />
              Flux d’alertes indisponible ou incomplet.
            </>
          )}
        </div>
        {!regular.length && !removed.length && ok && (
          <div className="empty">
            <CheckCircle2 size={26} />
            <h3>Aucune perturbation signalée</h3>
            <p>Pour les prochains départs de cette sélection.</p>
          </div>
        )}
        {regular.map((a) => (
          <article className="alert" key={a.id}>
            <div className="mini-badges">
              {a.lines.map((l) => (
                <Badge line={l} key={l} />
              ))}
            </div>
            <h3>{a.title}</h3>
            <p>{a.detail}</p>
            {a.periods.map((p, i) => (
              <small key={i}>
                {p.start && dayLabel(today(p.start), now) + ' ' + clock(p.start)}
                {p.end && ' → ' + dayLabel(today(p.end), now) + ' ' + clock(p.end)}
              </small>
            ))}
            {a.link && (
              <a href={a.link} rel="noreferrer" target="_blank">
                Voir chez LETEC <ArrowUpRight size={14} />
              </a>
            )}
          </article>
        ))}
        {[...dayGroups].map(([date, group]) => (
          <section className="alert-date" key={date}>
            <div className="sub-heading">
              <h3>{dayLabel(date, now, true)}</h3>
              <small>
                {group.length} suppression{group.length > 1 ? 's' : ''}
              </small>
            </div>
            {group.map((a, i) => (
              <a key={i} href={a.link} rel="noreferrer" target="_blank" className="result">
                <Badge line={a.line} />
                <span className="result-copy">
                  <strong>{a.label}</strong>
                  <small>{a.time ? clock(a.time) + ' · ' : ''}Course supprimée</small>
                </span>
                {a.link && <ArrowUpRight size={15} />}
              </a>
            ))}
          </section>
        ))}
        <button className="board-more full-width" onClick={info}>
          État des données et sources
          <ChevronRight size={16} />
        </button>
      </div>
    </>
  )
}
export function About({ tt, now, back, offline }: InfoProps) {
  const live = tt.live
  const stamp = dateFormatting(tt.data.published)
  return (
    <>
      <Header title="Données et confidentialité" onBack={back} />
      <div className="content-scroll about">
        <h3>Métro de Charleroi</h3>
        <p>
          {Object.keys(tt.data.stations).length} stations · Horaires disponibles jusqu’au{' '}
          {dateFormatting(localTime(tt.days.at(-1)!, '12:00'))}.
        </p>
        <p>
          LETEC · Open Data · {stamp}. Données adaptées par MyTEC, via{' '}
          <a
            href="https://data.belgianmobility.io/fr/data.html?agency=tec"
            target="_blank"
            rel="noreferrer"
          >
            Belgian Mobility
          </a>{' '}
          sous{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
          .
        </p>
        <h3>État des flux</h3>
        {live &&
          (
            [
              ['Positions', live.vehicles, 125],
              ['Horaires ajustés', live.updates, 600],
              ['Perturbations', live.alerts, 1800],
            ] as const
          ).map(([name, feed, age]) => (
            <div className="sub-heading" key={name}>
              <span>{name}</span>
              <b>
                {feed.error === 'access'
                  ? 'Clé refusée'
                  : feed.error === 'quota'
                    ? 'Quota atteint'
                    : offline || feed.error || !fresh({ timestamp: feed.timestamp, items: [] }, now, age)
                      ? 'Indisponible'
                      : clock(feed.timestamp)}
              </b>
            </div>
          ))}
        <p>
          Les badges avec un point indiquent une position transmise par le TEC. Les autres rames sont
          estimées selon les horaires, éventuellement corrigés des retards annoncés.
        </p>
        <p>
          {live?.standard
            ? 'Accès Standard. Vérification des positions et des horaires toutes les 30 secondes, des alertes toutes les 90 secondes.'
            : 'Accès anonyme avec rafraîchissement limité. Configure la clé personnelle sur le serveur pour un suivi régulier.'}
        </p>
        <h3>Vie privée</h3>
        <p>
          La recherche envoie le texte saisi à ICAR (SPW) et à Photon. MyTEC calcule les chemins à pied
          sur ce Mac autour de Charleroi. Si le réseau local de rues ne couvre pas le trajet, les
          coordonnées nécessaires sont envoyées au{' '}
          <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">
            service OSRM de FOSSGIS
          </a>
          . Les fonds de carte sont chargés auprès d’OpenFreeMap.
        </p>
        <p>
          Le suivi GPS à bord se fait dans ton navigateur. Aucune trace GPS n’est enregistrée par MyTEC.
          Tes stations favorites restent sur cet appareil.
        </p>
        <p>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © Contributeurs OpenStreetMap
          </a>{' '}
          ·{' '}
          <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">
            Corriger la carte
          </a>
        </p>
      </div>
    </>
  )
}
function dateFormatting(epoch: number) {
  return new Date(epoch * 1000).toLocaleDateString('fr-BE', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}
