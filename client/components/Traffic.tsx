import { tr, locale, language } from '../../shared/i18n'
import { useState } from 'react'
import { ArrowUpRight, CheckCircle2, ChevronRight, Radio, TriangleAlert } from 'lucide-react'
import { clock, dayLabel, localTime, preciseClock, today } from '../../shared/time'
import { fresh, headsign, type Timetable } from '../../shared/metro'
import { concerns } from '../../shared/alerts'
import type { Line, Polling } from '../../shared/types'
import { Badge, Header, Lines } from './Common'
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
export function About({ tt, now, back, offline, polling }: InfoProps & { polling?: Polling }) {
  const live = tt.live
  const stamp = dateFormatting(tt.data.published)
  return (
    <>
      <Header title={tr('Données et confidentialité')} onBack={back} />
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
        <h3>{tr('État des flux')}</h3>
        {live &&
          (
            [
              [tr('Positions'), live.vehicles, 125],
              [tr('Horaires ajustés'), live.updates, 600],
              [tr('Perturbations'), live.alerts, 1800],
            ] as const
          ).map(([name, feed, age]) => (
            <div className="sub-heading" key={name}>
              <span>{name}</span>
              <b>
                {feed.error === 'access'
                  ? tr('Clé refusée')
                  : feed.error === 'quota'
                    ? tr('Quota atteint')
                    : offline || feed.error || !fresh({ timestamp: feed.timestamp, items: [] }, now, age)
                      ? tr('Indisponible')
                      : preciseClock(feed.timestamp)}
              </b>
            </div>
          ))}
        <p>
          {tr(
            'Un point indique une rame suivie par le TEC. Entre deux relevés, le mouvement sur la voie est estimé d’après sa vitesse, au plus jusqu’au prochain arrêt. En cas de signal figé entre deux stations, Haltigo Maps revient à une estimation. Les rames sans point suivent les horaires corrigés. Quand deux voies sont très proches, Haltigo Maps utilise aussi le rang de l’arrêt si le quai le confirme.',
          )}
        </p>
        {live?.standard && polling && (
          <>
            <h3>{tr('Accès Standard')}</h3>
            <div className="sub-heading">
              <span>
                {tr('Appels sur 24 h ·')} {polling.scope === 'vps' ? 'VPS' : 'Mac'}
              </span>
              <b>
                {polling.used.toLocaleString(locale())} / {polling.limit.toLocaleString(locale())}
              </b>
            </div>
            <p>
              {polling.paused === 'access' ? (
                tr('Vérifications suspendues. Le TEC refuse la clé.')
              ) : polling.paused === 'quota' ? (
                tr('Vérifications en pause pour respecter le quota.')
              ) : (
                <>
                  {tr('Haltigo Maps vérifie les positions toutes les')} {polling.positions}{' '}
                  {tr('s environ, les horaires toutes les')} {polling.updates}{' '}
                  {tr('s et les perturbations toutes les')} {polling.alerts}{' '}
                  {tr('s. L’heure affichée change à chaque nouveau relevé du TEC.')}
                </>
              )}
            </p>
            <p>
              {tr(
                'Ce compteur couvre les appels de cette installation. Haltigo Maps ralentit automatiquement à l’approche du plafond.',
              )}
            </p>
          </>
        )}
        {live && !live.standard && (
          <p>
            {tr(
              'Accès anonyme avec rafraîchissement limité. Configure la clé personnelle sur le serveur pour un suivi régulier.',
            )}
          </p>
        )}
        <h3>{tr('Carte et cabine')}</h3>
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
            'Les premières suggestions proviennent d’un index local. À partir de trois caractères, une pause dans la saisie peut envoyer le texte à Mapbox ou aux services ICAR (SPW) et Photon. Quand le fond Mapbox est actif, Mapbox reçoit les zones affichées et les extrémités des chemins à pied à calculer. Tu peux le couper dans Paramètres → Carte.',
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
          {tr(
            'Le plan d’accès charge Apple Plans uniquement quand tu l’ouvres. Apple reçoit la zone consultée et les coordonnées publiques de l’entrée ou de l’arrêt pour retrouver la rue. Haltigo Maps ne lui transmet ni ta position GPS ni ton trajet.',
          )}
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
