import { describe, expect, test } from 'bun:test'
import { greeting } from '../shared/greeting'
import { languages, translator } from '../shared/i18n'
import { contacts, pages, pagePath, pageTitle, riderLinks, supportURL } from '../shared/riderLinks'
import { notices, riderInfo } from '../shared/riderInfo'
import { renderPage } from '../server/publicPages'
import { documents, documentHeaders } from '../server/riderDocuments'
import { cached } from '../server/places'

describe('rider information before granting permissions', () => {
  test('only standalone documents block script injection and preserve email links', () => {
    expect(documents.size).toBe(languages.length * pages.length)
    for (const lang of languages)
      for (const page of pages) expect(documents.get(pagePath(page, lang))).toEqual({ lang, page })
    for (const path of ['/', '/index.html', '/google.html', '/api/transit'])
      expect(documents.has(path)).toBe(false)
    expect(documentHeaders['Cache-Control']).toContain('no-transform')
    expect(documentHeaders['Content-Security-Policy']).toContain("script-src 'none'")
    expect(documentHeaders['Referrer-Policy']).toBe('no-referrer')
    expect(documentHeaders['Permissions-Policy']).toContain('geolocation=()')
  })
  test('the greeting uses the same translated cue and well-formed cubic strokes in every client', () => {
    const prompts = new Set<string>()
    expect(greeting.words.map((word) => word.code)).toEqual([...languages])
    for (const word of greeting.words) {
      expect(word.prompt).toBe(translator(word.code)('Choisis ta langue'))
      prompts.add(word.prompt)
      expect(word.strokes.length).toBeGreaterThan(2)
      for (const { points, start, end } of word.strokes) {
        expect((points.length - 2) % 6).toBe(0)
        expect(points.every(Number.isFinite)).toBe(true)
        expect(start).toBeGreaterThanOrEqual(0)
        expect(end).toBeGreaterThan(start)
        expect(end).toBeLessThan(greeting.cycle - greeting.fade)
      }
    }
    expect(prompts.size).toBe(4)
  })

  for (const lang of languages) {
    const t = translator(lang)
    const info = riderInfo(lang)
    test(lang + ' provides editable drafts addressed only to Haltigo', () => {
      const links = riderLinks(lang)
      expect(info.links).toEqual(links)
      expect(links.coffee).toBe('https://buymeacoffee.com/scorpion7slayer')
      for (const kind of ['contact', 'support', 'rights'] as const) {
        const url = new URL(links[kind])
        expect(url.protocol).toBe('mailto:')
        expect(url.pathname).toBe(kind === 'support' ? contacts.support : contacts.contact)
        expect([...url.searchParams.keys()]).toEqual(['subject', 'body'])
        const subject = url.searchParams.get('subject')!
        expect(subject).toStartWith('Haltigo Maps · ')
        expect(subject).not.toMatch(/[\r\n]/)
        const body = url.searchParams.get('body')!
        expect(body).toContain('\r\n\r\n')
        expect(body).not.toMatch(/@|https?:|\d{3}|GPS|latitude|longitude/i)
      }
      expect(links.contact).not.toEqual(links.rights)
    })
    test(lang + ' public pages load without scripts, forms, or remote resources', () => {
      for (const page of pages) {
        const html = renderPage(page, lang)
        expect(html).toContain('<html lang="' + lang + '-BE"')
        expect(html).toContain('<title>' + t(pageTitle[page]) + ' · Haltigo Maps</title>')
        expect(html).toContain('<h1>' + t(pageTitle[page]) + '</h1>')
        expect(html).not.toMatch(
          /<(script|form|iframe|object|embed)\b|(?:src|srcset)="(?!\/[^/])|<link (?![^>]*rel="alternate")[^>]+href="https?:/i,
        )
        const addresses = Array.from(
          new Set(html.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)),
        ).sort()
        expect(addresses).toEqual([contacts.contact, contacts.support])
        for (const kind of ['contact', 'support', 'rights'] as const) {
          expect(html).toContain('href="' + info.links[kind].replaceAll('&', '&amp;') + '"')
        }
        for (const code of languages) expect(html).toContain('href="' + pagePath(page, code) + '"')
        for (const doc of notices) expect(html).toContain('href="' + pagePath(doc, lang) + '"')
        if (page === 'contact') expect(html).toContain('href="' + supportURL + '"')
        else {
          expect(info[page].sections.length).toBeGreaterThan(2)
          for (const section of info[page].sections) {
            expect(html).toContain('<h2>' + section.title + '</h2>')
            expect(section.body.length).toBeGreaterThan(70)
            for (const link of section.links) expect(new URL(link.url).protocol).toBe('https:')
          }
        }
      }
    })
  }
})

test('an evicted search that fails late does not displace a more recent response', async () => {
  let rejectOld!: (error: Error) => void
  let calls = 0
  const lookup = cached(
    (input: string) => {
      calls++
      if (calls === 1)
        return new Promise<string>((_, reject) => {
          rejectOld = reject
        })
      return Promise.resolve(input)
    },
    1,
    8000,
  )
  const old = lookup('Waterloo')
  expect(lookup('Waterloo')).toBe(old)
  await lookup('Palais')
  const current = lookup('Waterloo')
  rejectOld(new Error('expired'))
  await expect(old).rejects.toThrow('expired')
  expect(lookup('Waterloo')).toBe(current)
  expect(calls).toBe(3)
})
