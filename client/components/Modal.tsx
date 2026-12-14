import {
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import type { LucideIcon } from 'lucide-react'
import { Close } from './Common'
import './modals.css'

// All dialogs already make the app inert, including nested selectors.
// Let both WebGL views sleep until the last dialog releases the app.
function watchBackdrop(listener: () => void) {
  const observer = new MutationObserver(listener)
  const root = document.getElementById('root')
  if (root) observer.observe(root, { attributes: true, attributeFilter: ['inert'] })
  return () => observer.disconnect()
}
export function useModalOpen() {
  return useSyncExternalStore(watchBackdrop, () => !!document.getElementById('root')?.inert)
}

export function useModal(close: () => void) {
  const layer = useRef<HTMLDivElement>(null)
  async function finish(commit?: () => void) {
    const node = layer.current
    if (!node || node.hasAttribute('data-closing')) return
    node.setAttribute('data-closing', '')
    // Keep focus inside until the fade ends, including when motion is disabled mid-transition.
    const fades = node.getAnimations?.() ?? []
    if (fades.length) await Promise.allSettled(fades.map((fade) => fade.finished))
    if (layer.current !== node) return
    commit?.()
    close()
  }
  return { layer, finish, cancel: () => finish() }
}

type ModalProps = {
  title: string
  icon: LucideIcon
  control: ReturnType<typeof useModal>
  children: ReactNode
  footer?: ReactNode
  className?: string
  fullscreen?: boolean
}

const focusable = 'button:not(:disabled), input:not(:disabled), [href], [tabindex="0"]'

export function Modal({
  title,
  icon: Icon,
  control,
  children,
  footer,
  className = '',
  fullscreen = false,
}: ModalProps) {
  const titleId = useId()
  const { layer, cancel: close } = control
  const panel = useRef<HTMLElement>(null)
  const backdropPress = useRef(false)
  useLayoutEffect(() => {
    const current = panel.current!
    const trigger = document.activeElement as HTMLElement | null
    // A selector opened from Settings temporarily owns focus above the parent panel.
    const background = [...document.querySelectorAll<HTMLElement>('#root, .modal-layer')].filter(
      (node) => !node.inert && node !== layer.current,
    )
    for (const node of background) node.inert = true
    // Leave the full list visible on a phone until the search field is tapped.
    const selector = document.documentElement.hasAttribute('data-phone')
      ? '[data-autofocus]:not(input)'
      : '[data-autofocus]'
    const initial = current.querySelector<HTMLElement>(selector) ?? current
    initial.focus({ preventScroll: true })
    return () => {
      for (const node of background) node.inert = false
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])

  function keyDown(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation()
    if (event.defaultPrevented) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') {
      const nodes = [...panel.current!.querySelectorAll<HTMLElement>(focusable)].filter(
        (node) => node.tabIndex >= 0 && node.getClientRects().length > 0,
      )
      const active = document.activeElement
      const first = nodes[0],
        last = nodes.at(-1)
      if (!first || !last) {
        event.preventDefault()
      } else if (active === panel.current || active === (event.shiftKey ? first : last)) {
        event.preventDefault()
        const target = event.shiftKey ? last : first
        target.focus()
      }
    }
  }
  return createPortal(
    <div
      className={'modal-layer' + (fullscreen ? ' modal-fullscreen' : '')}
      ref={layer}
      onPointerDown={(e) => {
        backdropPress.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget && backdropPress.current) close()
      }}
    >
      <section
        className={'modal ' + className}
        role="dialog"
        aria-modal="true"
        aria-labelledby={fullscreen ? undefined : titleId}
        aria-label={fullscreen ? title : undefined}
        tabIndex={-1}
        ref={panel}
        onKeyDown={keyDown}
      >
        {!fullscreen && (
          <header className="modal-header">
            <span className="modal-emblem">
              <Icon size={20} aria-hidden />
            </span>
            <h2 id={titleId}>{title}</h2>
            <Close onClick={close} />
          </header>
        )}
        {fullscreen ? children : <div className="modal-content">{children}</div>}
        {footer && <footer className="modal-footer">{footer}</footer>}
      </section>
    </div>,
    document.body,
  )
}
