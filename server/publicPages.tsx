import { documents as routes, documentHeaders } from './riderDocuments'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Plugin } from 'vite'
import { languageNames, languages, translator, type Language } from '../shared/i18n'
import { pages, pagePath, pageTitle, publicSite, type PublicPage } from '../shared/riderLinks'
import { revised, riderInfo } from '../shared/riderInfo'
import { CoffeeLink, ContactDetails } from '../client/components/RiderLinks'
import { ArrowLeft, ArrowUpRight, ShieldCheck, Scale, MessagesSquare } from 'lucide-react'

// Serve the policy and mail links without running the map, requesting access,
// loading third-party assets or storing a language preference.
export function renderPage(page: PublicPage, lang: Language) {
  const t = translator(lang)
  const info = riderInfo(lang)
  const title = t(pageTitle[page])
  const Icon = { legal: Scale, privacy: ShieldCheck, contact: MessagesSquare }[page]
  const contacts = (
    <>
      <ContactDetails lang={lang} />
      <a className="right-request" href={info.links.rights}>
        {t('Exercer mes droits')}
        <ArrowUpRight size={16} aria-hidden="true" />
      </a>
    </>
  )
  return (
    '<!doctype html>' +
    renderToStaticMarkup(
      <html lang={lang + '-BE'}>
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <meta name="referrer" content="no-referrer" />
          <title>{title + ' · Haltigo Maps'}</title>
          <link rel="icon" href="/haltigo.svg" />
          <link rel="stylesheet" href="/rider.css" />
          {languages.map((code) => (
            <link key={code} rel="alternate" hrefLang={code} href={publicSite + pagePath(page, code)} />
          ))}
        </head>
        <body className="rider-page">
          <header>
            <a href="/">
              <img src="/haltigo.svg" alt="" width={36} height={36} />
              Haltigo Maps
            </a>
            <nav aria-label={t('Langue')}>
              {languages.map((code) => (
                <a
                  key={code}
                  lang={code}
                  aria-current={code === lang ? 'page' : undefined}
                  href={pagePath(page, code)}
                >
                  {languageNames[code]}
                </a>
              ))}
            </nav>
          </header>
          <main>
            <a className="rider-back" href="/">
              <ArrowLeft size={17} aria-hidden="true" />
              {t('Retour à Haltigo')}
            </a>
            <div className="rider-heading">
              <Icon size={25} aria-hidden="true" />
              <h1>{title}</h1>
            </div>
            {page === 'contact' ? (
              <>
                {contacts}
                <CoffeeLink lang={lang} />
                <p>
                  {t(
                    'Le lien ouvre Buy Me a Coffee. Le soutien est libre et ne débloque aucune fonction.',
                  )}
                </p>
              </>
            ) : (
              <>
                <time dateTime={revised}>{info.updated}</time>
                {info[page].sections.map(({ title, body, links }, index) => (
                  <section key={title}>
                    <h2>{title}</h2>
                    <p>{body}</p>
                    {links.length > 0 && (
                      <div className="rider-refs">
                        {links.map(({ label, url }) => (
                          <a key={url} href={url} rel="noopener noreferrer">
                            {label}
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </a>
                        ))}
                      </div>
                    )}
                    {index === 0 && contacts}
                  </section>
                ))}
              </>
            )}
          </main>
          <footer>
            {pages.map((key) => (
              <a href={pagePath(key, lang)} aria-current={key === page ? 'page' : undefined} key={key}>
                {t(pageTitle[key])}
              </a>
            ))}
          </footer>
        </body>
      </html>,
    )
  )
}

export const publicPagePaths = [...routes.keys()]

export function riderPages(): Plugin {
  return {
    name: 'haltigo-public-documents',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const route = routes.get(req.url?.split('?')[0] ?? '')
        if (!route || !['HEAD', 'GET'].includes(req.method ?? '')) return next()
        for (const [name, value] of Object.entries(documentHeaders)) res.setHeader(name, value)
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.end(renderPage(route.page, route.lang))
      })
    },
    generateBundle() {
      for (const [path, { page, lang }] of routes)
        this.emitFile({ type: 'asset', fileName: path.slice(1), source: renderPage(page, lang) })
    },
  }
}
