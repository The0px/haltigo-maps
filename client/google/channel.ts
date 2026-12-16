import type { Language } from '../../shared/i18n'
import type { Coord } from '../../shared/types'
import type { Camera, Lens } from './camera'

// On Android the Google document has its own synthetic HTTPS origin. It
// cannot read the app document or use the signed WebView's native bridge.
export const androidMapOrigin = 'https://maps.haltigo.app'
export const androidAppOrigin = 'https://haltigo.app'

export type Start = { key: string; language: Language } & (
  { kind: 'map'; camera: Camera } | { kind: 'search'; query: string }
)
export const frameEvent = 'haltigo-map-draw'
export type Request =
  | { type: 'follow'; center: Coord; offset: Coord }
  | { type: 'camera'; view: Camera; duration: number; pivot?: Coord }
  | { type: 'resize' | 'stop' }
  | { type: 'search'; query: string; id: number }
  | { type: 'guidance' | 'traffic'; active: boolean }
export type Update =
  | { type: 'frame'; frame: Lens }
  | { type: 'touch'; gesture: 'drag' | 'zoom' }
  | { type: 'tiles' | 'idle' | 'unavailable' | 'ready' }
  | { type: 'tap'; point: Coord }
  | { type: 'results'; id: number; height: number }
  | { type: 'place'; id: number; point: Coord }

export function linkFrame(
  element: HTMLIFrameElement,
  android: boolean,
  init: Start,
  receive: (data: Update) => void,
) {
  const origin = android ? androidMapOrigin : location.origin
  const channel = new MessageChannel()
  const send = (data: Request) => channel.port1.postMessage(data)
  let started = false
  const ready = () => {
    if (started || !element.contentWindow) return
    started = true
    element.contentWindow.postMessage(init, origin, [channel.port2])
  }
  const draw = (event: Event) => {
    const frame = (event as CustomEvent<Lens>).detail
    if (frame && Array.isArray(frame.center)) {
      event.preventDefault()
      receive({ type: 'frame', frame })
    }
  }
  if (!android && init.kind === 'map') element.addEventListener(frameEvent, draw)
  element.addEventListener('load', ready)
  element.referrerPolicy = 'strict-origin'
  element.allow =
    "geolocation 'none'; camera 'none'; microphone 'none'; accelerometer 'none'; gyroscope 'none'; magnetometer 'none'"
  element.src = origin + '/google.html'
  channel.port1.onmessage = (e: MessageEvent<Update>) => receive(e.data)
  return {
    send,
    close() {
      element.removeEventListener('load', ready)
      element.removeEventListener(frameEvent, draw)
      channel.port1.close()
      if (!started) channel.port2.close()
    },
  }
}
