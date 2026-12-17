import { messages } from './messages'

export const languages = ['fr', 'nl', 'de', 'en'] as const
export type Language = (typeof languages)[number]
export type LanguageSetting = 'auto' | Language
export type Phrase = keyof typeof messages
export const languageNames = { fr: 'Français', nl: 'Nederlands', de: 'Deutsch', en: 'English' } as const
export const isLanguage = (v: unknown): v is Language => languages.some((code) => code === v)
export function detectLanguage(tags: readonly string[]): Language {
  for (const tag of tags) {
    const id = tag.toLowerCase().split(/[-_]/)[0]
    if (isLanguage(id)) return id
  }
  return 'fr'
}
const columns = { nl: 0, de: 1, en: 2 } as const
export function translator(language: Language) {
  return (key: Phrase, ...args: (string | number)[]) => {
    const message: string = language === 'fr' ? key : messages[key][columns[language]]
    return args.length
      ? message.replace(/\{(\d+)\}/g, (match, id) => String(args[+id] ?? match))
      : message
  }
}

// Only the interactive client changes this default. Server jobs always bind
// a separate translator so concurrent riders never share a language setting.
let current: Language = 'fr'
let active = translator(current)
export const language = () => current
export const locale = () => current + '-BE'
export const manifestPath = (code: Language) =>
  code === 'fr' ? '/manifest.webmanifest' : '/manifest-' + code + '.webmanifest'
export function setLanguage(next: Language) {
  current = next
  active = translator(next)
}
export const tr: ReturnType<typeof translator> = (...args) => active(...args)
export function localizedMessage(value: string) {
  return Object.hasOwn(messages, value) ? tr(value as Phrase) : value
}
export function dateFormatter(options: Intl.DateTimeFormatOptions) {
  const formatters = new Map<Language, Intl.DateTimeFormat>()
  return (time: Date | number) => {
    let format = formatters.get(current)
    if (!format) {
      format = new Intl.DateTimeFormat(locale(), options)
      formatters.set(current, format)
    }
    return format.format(time)
  }
}
