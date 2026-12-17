import { translator, type Language } from './i18n'

export const supportURL = 'https://buymeacoffee.com/scorpion7slayer'
export const publicSite = 'https://haltigo.app'
export const contacts = { contact: 'contact@haltigo.app', support: 'support@haltigo.app' } as const
export const pages = ['contact', 'privacy', 'legal'] as const
export type PublicPage = (typeof pages)[number]
export const pageTitle = {
  contact: 'Contact et assistance',
  privacy: 'Politique de confidentialité',
  legal: 'Mentions légales',
} as const
export function pagePath(page: PublicPage, lang: Language) {
  return '/' + page + (lang === 'fr' ? '' : '-' + lang) + '.html'
}

// Each client opens the user's own mail app. Never include a trip, device
// identifier, current fix or other runtime data in the draft.
const prompts = {
  fr: {
    intro: 'Bonjour Haltigo,',
    contact: 'Je vous écris au sujet de…',
    support: 'Voici ce que j’ai remarqué…\n\nCe que j’attendais…\nLigne ou arrêt public, si utile…',
    privacy: 'Je souhaite exercer un droit concernant mes données. Ma demande porte sur…',
    end: 'Merci pour votre aide !',
  },
  nl: {
    intro: 'Hallo Haltigo,',
    contact: 'Ik schrijf jullie over…',
    support: 'Dit heb ik gemerkt…\n\nDit had ik verwacht…\nLijn of openbare halte, indien relevant…',
    privacy: 'Ik wil een recht over mijn gegevens uitoefenen. Mijn verzoek gaat over…',
    end: 'Bedankt voor jullie hulp!',
  },
  de: {
    intro: 'Hallo Haltigo,',
    contact: 'Ich schreibe euch wegen…',
    support:
      'Das ist mir aufgefallen…\n\nDas hatte ich erwartet…\nLinie oder öffentliche Haltestelle, falls hilfreich…',
    privacy: 'Ich möchte ein Recht in Bezug auf meine Daten ausüben. Es geht um…',
    end: 'Vielen Dank für eure Hilfe!',
  },
  en: {
    intro: 'Hello Haltigo,',
    contact: 'I’m writing about…',
    support: 'Here’s what I noticed…\n\nWhat I expected…\nLine or public stop, if helpful…',
    privacy: 'I’d like to exercise a right relating to my data. My request concerns…',
    end: 'Thank you for your help!',
  },
} as const

export function riderLinks(lang: Language) {
  const t = translator(lang),
    p = prompts[lang]
  const draft = (kind: 'contact' | 'support' | 'privacy', subject: string) => {
    const address = kind === 'support' ? contacts.support : contacts.contact
    const body = [p.intro, p[kind], p.end].join('\n\n').replaceAll('\n', '\r\n')
    return (
      'mailto:' +
      address +
      '?subject=' +
      encodeURIComponent('Haltigo Maps · ' + subject) +
      '&body=' +
      encodeURIComponent(body)
    )
  }
  return {
    contact: draft('contact', t('Nous écrire')),
    support: draft('support', t('Demander de l’aide')),
    rights: draft('privacy', t('Exercer mes droits')),
    privacy: publicSite + pagePath('privacy', lang),
    legal: publicSite + pagePath('legal', lang),
    coffee: supportURL,
  }
}
