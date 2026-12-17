import { languages } from '../shared/i18n'
import { pages, pagePath } from '../shared/riderLinks'

export const documents = new Map(
  languages.flatMap((lang) => pages.map((page) => [pagePath(page, lang), { lang, page }] as const)),
)

// Preserve the actual mailto links through the proxy. The static documents
// need neither an email decoding script nor any permission used by the map.
export const documentHeaders = {
  'Cache-Control': 'private, no-cache, no-transform',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy':
    'geolocation=(), accelerometer=(), gyroscope=(), magnetometer=(), microphone=(), camera=()',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
}
