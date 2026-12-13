import { useSyncExternalStore } from 'react'

type Prompt = Event & {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const events = new EventTarget()
let offer: Prompt | undefined
let installed = false
function update() {
  events.dispatchEvent(new Event('change'))
}
function subscribe(fn: () => void) {
  events.addEventListener('change', fn)
  return () => events.removeEventListener('change', fn)
}
export function registerInstall() {
  const display = window.matchMedia('(display-mode: standalone)')
  function refresh() {
    installed =
      display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
    update()
  }
  refresh()
  display.addEventListener('change', refresh)
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    offer = event as Prompt
    update()
  })
  window.addEventListener('appinstalled', () => {
    offer = undefined
    installed = true
    update()
  })
}
export function useInstall() {
  return useSyncExternalStore(subscribe, () =>
    installed ? 'installed' : offer ? 'available' : 'manual',
  )
}
export async function showInstallPrompt() {
  if (!offer) return 'manual'
  const prompt = offer
  offer = undefined
  update()
  try {
    await prompt.prompt()
    return (await prompt.userChoice).outcome
  } catch {
    return 'manual'
  }
}
