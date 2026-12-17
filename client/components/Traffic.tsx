import { tr, locale, language } from '../../shared/i18n'
import { useState } from 'react'
import { ArrowUpRight, CheckCircle2, ChevronRight, Radio, TriangleAlert } from 'lucide-react'
import { clock, dayLabel, localTime, today } from '../../shared/time'
import { fresh, headsign, type Timetable } from '../../shared/metro'
import { concerns } from '../../shared/alerts'
import type { Line } from '../../shared/types'
import { Badge, Header, Lines } from './Common'
import { NoticeLinks } from './RiderLinks'
import { CitySources } from '../city/Credits'

type InfoProps = { tt: Timetable; now: number; back: () => void; offline: boolean }
export function Traffic({ tt, now, back, offline, info }: InfoProps & { info: () => void }) {
  const [line, select] = useState<Line>()
  const items = concerns(tt, now).filter((a) => !line || a.lines.includes(line))
  const code = language()
  const regular = items
    .filter((a) => !a.trips.length || !a.cancelled)
    .map((a) => {
      const local = code === 'fr' ? undefined : a.translations?.[code]
      return {
        ...a,
        title: local?.title || (a.title === 'Information TEC' ? tr('Information TEC') : a.title),
        detail: local?.detail || a.detail,
      }
    })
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
      <Header title={tr('Info trafic')} onBack={back} />
      <div className="sub-filters">
        <Lines value={line} lines={tt.lines} onChange={select} />
      </div>
      <div className="content-scroll">
        <div className={'note ' + (!ok ? 'warning' : '')}>
          {ok ? (
            <>
              <Radio size={17} />
              {tr('Actualisé à')} {clock(tt.live!.alerts.timestamp)} · LETEC
            </>
          ) : (
            <>
              <TriangleAlert size={17} />
              {tr('Flux d’alertes indisponible ou incomplet.')}
            </>
          )}
        </div>
        {!regular.length && !removed.length && ok && (
          <div className="empty">
            <CheckCircle2 size={26} />
            <h3>{tr('Aucune perturbation signalée')}</h3>
            <p>{tr('Pour les prochains départs de cette sélection.')}</p>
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
                {tr('Voir chez LETEC')} <ArrowUpRight size={14} />
              </a>
            )}
          </article>
        ))}
        {[...dayGroups].map(([date, group]) => (
          <section className="alert-date" key={date}>
            <div className="sub-heading">
              <h3>{dayLabel(date, now, true)}</h3>
              <small>
                {group.length} {tr(group.length === 1 ? 'suppression' : 'suppressions')}
              </small>
            </div>
            {group.map((a, i) => (
              <a key={i} href={a.link} rel="noreferrer" target="_blank" className="result">
                <Badge line={a.line} />
                <span className="result-copy">
                  <strong>{a.label}</strong>
                  <small>
                    {a.time ? clock(a.time) + ' · ' : ''}
                    {tr('Course supprimée')}
                  </small>
                </span>
                {a.link && <ArrowUpRight size={15} />}
              </a>
            ))}
          </section>
        ))}
        <button className="board-more full-width" onClick={info}>
          {tr('État des données et sources')}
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
      <Header title={tr('Données et confidentialité')} onBack={back} />
      <NoticeLinks />
      <div className="content-scroll about">
        <h3>{tr('Métro de Charleroi')}</h3>
        <p>
          {Object.keys(tt.data.stations).length} {tr('stations · Horaires disponibles jusqu’au')}{' '}
          {dateFormatting(localTime(tt.days.at(-1)!, '12:00'))}.
        </p>
        <p>
          LETEC · Open Data · {stamp}
          {tr('. Données adaptées par Haltigo Maps, via')}{' '}
          <a
            href="https://data.belgianmobility.io/fr/data.html?agency=tec"
            target="_blank"
            rel="noreferrer"
          >
            Belgian Mobility
          </a>{' '}
          {tr('sous')}{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
          .
        </p>
        <h3>{tr('Suivi en direct')}</h3>
        <p>
          {!offline && live && fresh(live.vehicles, now, 125)
            ? tr('Dernière position reçue à {0}.', clock(live.vehicles.timestamp))
            : tr('Le direct est momentanément indisponible. Les horaires restent visibles.')}
        </p>
        <p>
          {tr(
            'Un point sur la ligne indique un véhicule localisé par le réseau. Sans signal récent, sa position est estimée à partir des horaires.',
          )}
        </p>
        <h3>{tr('Carte')}</h3>
        <CitySources />
        <h3>{tr('En cas de coupure')}</h3>
        <p>
          {tr(
            'Après une première visite complète, le site garde l’interface, le plan local et les horaires publiés sur cet appareil, si le navigateur le permet. Tu peux consulter les arrêts et calculer un trajet entre stations. Dans Paramètres → Carte, vérifie que les chemins à pied sont prêts avant de partir. Le direct, les perturbations et la recherche d’un numéro de maison nécessitent Internet.',
          )}
        </p>
        <h3>{tr('Vie privée')}</h3>
        <p>
          {tr(
            'À partir de trois caractères, une pause peut envoyer ta recherche aux services ICAR (SPW) et Photon. Si la carte Google Maps est active, Google reçoit aussi ton adresse IP, les zones affichées, tes recherches et les points de départ et d’arrivée des marches à calculer. Tu peux couper Google Maps dans Paramètres → Carte.',
          )}
        </p>
        <p>
          {tr(
            'Haltigo Maps dispose aussi de son propre réseau piéton autour de Charleroi. S’il ne couvre pas le chemin demandé, les coordonnées nécessaires sont envoyées au',
          )}{' '}
          <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">
            {tr('service OSRM de FOSSGIS')}
          </a>
          {tr(
            '. Le fond alternatif utilise OpenFreeMap. Le cache du site exclut les recherches, les trajets, les positions GPS, les jetons et les réponses en direct.',
          )}
        </p>
        <p>
          <a href="https://www.google.com/help/terms_maps/" target="_blank" rel="noreferrer">
            {tr('Conditions de Google Maps')}
          </a>
          {' · '}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
            {tr('Confidentialité de Google')}
          </a>
        </p>
        <p>
          {tr(
            'Le suivi GPS et l’analyse des mouvements se font sur ton appareil. Dans l’application Android, le guidage démarré peut continuer écran verrouillé. La boussole à pied fonctionne aussi en aperçu si tu l’actives. Le cap reste sur ton téléphone. Haltigo Maps ne conserve aucune trace GPS ni mesure des capteurs. En cas de perte de signal, la progression calculée sur les rails reste une estimation. Tes stations favorites et tes paramètres restent sur ton appareil.',
          )}
        </p>
        <p>
          {tr(
            'Les annonces françaises de Haltigo Maps utilisent une piste audio commune à tout le réseau, générée avec',
          )}{' '}
          <a
            href="https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/siwis/medium/MODEL_CARD"
            target="_blank"
            rel="noreferrer"
          >
            {tr('Piper et le corpus SIWIS')}
          </a>{' '}
          (
          <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
          {tr(
            '). En cas d’indisponibilité, la synthèse vocale de ton appareil peut utiliser une voix en ligne.',
          )}
        </p>
        <p>
          {tr(
            'Avec « Écran verrouillé », le serveur garde temporairement l’abonnement aux notifications, la course et les arrêts. Le suivi prend fin à destination, à l’arrêt manuel ou après trois heures au maximum. Les messages sont chiffrés et peuvent afficher le nom des stations sur ton écran verrouillé. Sans signal de la rame, les alertes utilisent les horaires et précisent qu’il s’agit d’une estimation.',
          )}
        </p>
        <p>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            {tr('© Contributeurs OpenStreetMap')}
          </a>{' '}
          ·{' '}
          <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">
            {tr('Corriger la carte')}
          </a>
        </p>
      </div>
    </>
  )
}
function dateFormatting(epoch: number) {
  return new Date(epoch * 1000).toLocaleDateString(locale(), {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}
