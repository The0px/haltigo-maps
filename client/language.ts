import { useSyncExternalStore } from 'react'
import {
  detectLanguage,
  manifestPath,
  isLanguage,
  language,
  locale,
  setLanguage,
  tr,
  type Language,
  type LanguageSetting,
} from '../shared/i18n'

const key = 'haltigo.language'
let preference: LanguageSetting = 'auto'
let device: Language = 'fr'
let native: ((setting: LanguageSetting) => void) | undefined
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function apply(next: LanguageSetting, system: Language) {
  const before = language()
  const changed = preference !== next || device !== system
  preference = next
  device = system
  setLanguage(next === 'auto' ? device : next)
  document.documentElement.lang = locale()
  document.title =
    tr('Haltigo Maps · Bêta') +
    ' · ' +
    (location.pathname === '/plans.html' ? tr('Accès à la station') : tr('Transports en Belgique'))
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
  if (import.meta.env?.PROD && manifest && manifest.getAttribute('href') !== manifestPath(language()))
    manifest.href = manifestPath(language())
  const desc = document.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (desc)
    desc.content = tr(
      'Itinéraires, départs et perturbations des trains, bus, trams et métros en Belgique.',
    )
  if (changed || language() !== before) for (const notify of listeners) notify()
}
function browserLanguage() {
  return detectLanguage(navigator.languages?.length ? navigator.languages : [navigator.language || 'fr'])
}
function storedSetting(): LanguageSetting {
  try {
    const saved = localStorage.getItem(key)
    if (isLanguage(saved)) return saved
  } catch {
    /* Private browsing can block storage. */
  }
  return 'auto'
}
function remember(value: LanguageSetting) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Keep the choice in memory for this session. */
  }
}
export function startLanguage(send?: (setting: LanguageSetting) => void) {
  native = send
  apply(storedSetting(), browserLanguage())
  const changed = () => {
    if (!native) apply(preference, browserLanguage())
  }
  const sync = (event: StorageEvent) => {
    if (!native && (event.key === key || event.key === null)) apply(storedSetting(), browserLanguage())
  }
  window.addEventListener('languagechange', changed)
  window.addEventListener('storage', sync)
  return () => {
    window.removeEventListener('languagechange', changed)
    window.removeEventListener('storage', sync)
  }
}
export function receiveNativeLanguage(setting: unknown, system: unknown) {
  if (!native || (!isLanguage(setting) && setting !== 'auto') || !isLanguage(system)) return
  if (setting === preference && system === device) return
  if (setting !== preference) remember(setting)
  apply(setting, system)
}
export function chooseLanguage(next: LanguageSetting) {
  if (preference === next) return
  apply(next, device)
  remember(next)
  native?.(next)
}

const snapshot = () => preference + '-' + device
export function useLanguage() {
  useSyncExternalStore(subscribe, snapshot, () => 'auto-fr')
  return { preference, device, language: language() }
}
