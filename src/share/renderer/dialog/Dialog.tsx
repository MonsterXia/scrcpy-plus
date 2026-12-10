// SPDX-License-Identifier: MIT
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PropsWithChildren,
  type ReactNode,
  type SyntheticEvent,
} from 'react'
import Style from './Dialog.module.scss'

type Size = 'compact' | 'normal' | 'wide' | 'drawer'

interface DialogProps extends PropsWithChildren {
  title: string
  visible?: boolean
  size?: Size
  closeLabel?: string
  onDismiss?: () => void
  footer?: ReactNode
  descriptionId?: string
  alert?: boolean
  suspended?: boolean
  restoreFocus?: () => void
  contentClassName?: string
}

const ParentVisibility = createContext<boolean | null>(null)
const surfaceSelector = '[data-shared-dialog]'
const interactive = 'button, input, textarea, select, a[href], summary, [tabindex], [contenteditable="true"]'
const openSurfaces: HTMLElement[] = []

function available(node: HTMLElement) {
  if (!node.isConnected || node.matches(':disabled, input[type="hidden"]') ||
      node.closest('dialog:not([open]), [inert], [hidden], [aria-hidden="true"]')) return false
  for (let ancestor: HTMLElement | null = node; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.matches('details:not([open])') &&
        !ancestor.querySelector(':scope > summary')?.contains(node)) return false
    const style = window.getComputedStyle(ancestor)
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false
  }
  return true
}

function controls(surface: HTMLElement) {
  return Array.from(surface.querySelectorAll<HTMLElement>(interactive))
    .filter(node => (node.tabIndex >= 0 || node.matches('summary:not([tabindex])')) &&
      node.closest(surfaceSelector) === surface && available(node))
}

function focusInitial(surface: HTMLElement) {
  const items = controls(surface)
  const target = items.find(node => node.hasAttribute('data-confirm-cancel')) || items[0] || surface
  target.focus()
}

function topSurface(doc: Document) {
  return openSurfaces.findLast(node => node.ownerDocument === doc && available(node))
}

function handleTab(event: Pick<KeyboardEvent, 'shiftKey'>, surface: HTMLElement) {
  const items = controls(surface)
  const current = items.indexOf(surface.ownerDocument.activeElement as HTMLElement)
  const next = current < 0 ? (event.shiftKey ? items.length - 1 : 0)
    : (current + items.length + (event.shiftKey ? -1 : 1)) % items.length
  const target = items[next] || surface
  target.focus()
}

function isTop(surface: HTMLElement) {
  return topSurface(surface.ownerDocument) === surface &&
    !Array.from(surface.querySelectorAll<HTMLElement>(surfaceSelector)).some(available)
}

function guardParentAction(event: SyntheticEvent<HTMLElement>) {
  // The child's backdrop belongs to its layer even though it wraps its panel.
  const layer = (event.target as Element).closest(`${surfaceSelector}, [data-dialog-backdrop]`)
  if (layer === event.currentTarget && !isTop(event.currentTarget)) {
    event.preventDefault()
    event.stopPropagation()
  }
}

function handleKey(event: KeyboardEvent | ReactKeyboardEvent, surface: HTMLElement, dismiss?: () => void) {
  if (event.defaultPrevented || (event.key !== 'Tab' && event.key !== 'Escape') || !isTop(surface)) return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'Tab') handleTab(event, surface)
  else dismiss?.()
}

export function DialogFooter({ children, secondary, className = '' }: PropsWithChildren<{
  secondary?: ReactNode
  className?: string
}>) {
  return <footer className={`${Style.footer} ${className}`}>
    {secondary}
    {children}
  </footer>
}

export function Dialog({
  title, children, visible = true, size = 'normal', closeLabel, onDismiss, footer,
  descriptionId, alert = false, suspended = false, restoreFocus, contentClassName = '',
}: DialogProps) {
  const parentVisible = useContext(ParentVisibility)
  const shown = visible && parentVisible !== false
  const local = parentVisible !== null || alert || size === 'drawer'
  const Surface = local ? 'section' : 'dialog'
  const titleId = useId()
  const surfaceRef = useRef<HTMLElement | null>(null)
  const callbacks = useRef({ onDismiss, restoreFocus })
  const generation = useRef(0)
  useLayoutEffect(() => { callbacks.current = { onDismiss, restoreFocus } })

  useLayoutEffect(() => {
    const surface = surfaceRef.current
    if (!shown || !surface) return
    const doc = surface.ownerDocument
    const opener = doc.activeElement as HTMLElement | null
    const parent = surface.parentElement?.closest<HTMLElement>(surfaceSelector)
    const session = ++generation.current
    const native = local ? undefined : surface as HTMLDialogElement

    // React mounts a child's layout effects before its parent's. Keep descendants
    // above their parent even when both become visible in the same commit.
    const descendant = openSurfaces.findIndex(node => surface.contains(node))
    openSurfaces.splice(descendant < 0 ? openSurfaces.length : descendant, 0, surface)
    native?.showModal()
    let mounted = true
    void Promise.resolve().then(() => {
      if (mounted && isTop(surface)) focusInitial(surface)
    })

    // Native modals can drop focus to the document when a focused field
    // disappears. Handle that case after controls have received the event.
    const onDocumentKey = (event: KeyboardEvent) => handleKey(event, surface, callbacks.current.onDismiss)
    function onCancel(event: Event) {
      event.preventDefault()
      if (surface && isTop(surface)) callbacks.current.onDismiss?.()
    }
    doc.addEventListener('keydown', onDocumentKey)
    native?.addEventListener('cancel', onCancel)
    return () => {
      mounted = false
      doc.removeEventListener('keydown', onDocumentKey)
      native?.removeEventListener('cancel', onCancel)
      openSurfaces.splice(openSurfaces.indexOf(surface), 1)
      native?.close()
      // Other components can remove inert or replace the opener in this commit.
      void Promise.resolve().then(() => {
        if (generation.current !== session || (parent && !parent.isConnected)) return
        const top = topSurface(doc) || (parent && available(parent) ? parent : undefined)
        if (callbacks.current.restoreFocus) {
          callbacks.current.restoreFocus()
          if (!top || top.contains(doc.activeElement)) return
        }
        if (opener && opener !== doc.body && (!top || top.contains(opener)) && available(opener)) opener.focus()
        else if (top && !top.contains(doc.activeElement)) focusInitial(top)
      })
    }
  }, [shown, local])

  if (!shown && local) return null
  const panel = <Surface
    ref={node => { surfaceRef.current = node }}
    className={Style.surface}
    data-shared-dialog=""
    data-size={size}
    data-drawer={size === 'drawer' || undefined}
    role={alert ? 'alertdialog' : 'dialog'}
    aria-modal={suspended ? undefined : true}
    aria-hidden={suspended || undefined}
    inert={suspended}
    aria-labelledby={titleId}
    aria-describedby={descriptionId}
    tabIndex={-1}
    onKeyDown={event => handleKey(event, event.currentTarget, onDismiss)}
    onClickCapture={guardParentAction}
    onSubmitCapture={guardParentAction}
    onClick={event => {
      if (!local && event.target === event.currentTarget && isTop(event.currentTarget)) {
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) onDismiss?.()
      }
    }}
  >
    <header className={Style.heading}>
      <h2 id={titleId}>{title}</h2>
      {closeLabel && onDismiss && <button type="button" data-dialog-close="" title={closeLabel} aria-label={closeLabel} onClick={onDismiss}>×</button>}
    </header>
    <div className={`${Style.body} ${contentClassName}`} role={alert ? 'region' : undefined}
      tabIndex={alert ? 0 : undefined} aria-labelledby={alert ? titleId : undefined}>
      {children}
    </div>
    {footer}
  </Surface>
  const content = local ? <div className={Style.overlay} data-dialog-backdrop="" data-placement={size === 'drawer' ? 'end' : undefined}
    onClick={event => {
      if (event.target === event.currentTarget && !suspended &&
          surfaceRef.current && isTop(surfaceRef.current)) onDismiss?.()
    }}>
    {panel}
  </div> : panel
  return <ParentVisibility.Provider value={shown}>{content}</ParentVisibility.Provider>
}
