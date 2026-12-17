import { ArrowUpRight, Coffee, Mail, Headphones } from 'lucide-react'
import { language, translator, type Language } from '../../shared/i18n'
import { contacts, pagePath, pageTitle, riderLinks, supportURL } from '../../shared/riderLinks'

export function NoticeLinks({ lang = language() }: { lang?: Language }) {
  const t = translator(lang)
  return (
    <div className="rider-notices">
      {(['privacy', 'legal'] as const).map((page) => (
        <a key={page} target="_blank" rel="noopener noreferrer" href={pagePath(page, lang)}>
          {t(pageTitle[page])}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      ))}
    </div>
  )
}

export function ContactDetails({ lang = language() }: { lang?: Language }) {
  const t = translator(lang),
    urls = riderLinks(lang)
  return (
    <div className="rider-contacts">
      {(['contact', 'support'] as const).map((kind) => {
        const Icon = kind === 'contact' ? Mail : Headphones
        return (
          <a key={kind} href={urls[kind]}>
            <span className="rider-pictogram">
              <Icon size={20} aria-hidden="true" />
            </span>
            <span>
              <strong>{kind === 'contact' ? t('Nous écrire') : t('Demander de l’aide')}</strong>
              <span>{contacts[kind]}</span>
            </span>
            <ArrowUpRight size={17} aria-hidden="true" />
          </a>
        )
      })}
      <p>
        {t(
          'Rien n’est envoyé avant ta confirmation dans ta messagerie. Évite les adresses privées et les captures qui montrent ta position.',
        )}
      </p>
    </div>
  )
}

export function CoffeeLink({ lang = language() }: { lang?: Language }) {
  const t = translator(lang)
  return (
    <a
      className="rider-coffee"
      href={supportURL}
      target="_blank"
      rel="noopener noreferrer"
      title={t('Le lien ouvre Buy Me a Coffee. Le soutien est libre et ne débloque aucune fonction.')}
    >
      <span className="rider-pictogram">
        <Coffee size={21} aria-hidden="true" />
      </span>
      <span>
        <strong>{t('Soutenir Haltigo')}</strong>
        <span lang="en">Buy Me a Coffee</span>
      </span>
      <ArrowUpRight size={17} aria-hidden="true" />
    </a>
  )
}

export function HelpAndSupport() {
  return (
    <section className="rider-help">
      <h3>{translator(language())('Contact et assistance')}</h3>
      <ContactDetails />
      <CoffeeLink />
      <NoticeLinks />
    </section>
  )
}
