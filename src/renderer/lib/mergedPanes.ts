// SPDX-License-Identifier: MIT
import { autorun } from 'mobx'
import { t } from 'common/util'

export function installMergedPanes() {
  const label = document.getElementById('merged-mirror-label')
  if (!label) return
  let drag: { pointer: number; revision: number } | undefined
  const cancel = () => {
    const active = drag
    drag = undefined
    if (active && label.hasPointerCapture(active.pointer)) label.releasePointerCapture(active.pointer)
  }
  const describe = () => {
    const { position, count } = label.dataset
    const text = t('mergedPaneMove', { position: position ?? '', count: count ?? '' })
    if (!position) return
    label.title = document.documentElement.dataset.mirrorLabel + ' · ' + text
    label.setAttribute('aria-label', label.title)
  }
  autorun(describe)
  label.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight')
  new MutationObserver(() => { cancel(); describe() }).observe(label, {
    attributes: true, attributeFilter: ['data-revision'],
  })
  label.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) {
      cancel()
    } else if (!drag && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      void main.mergedPane({ action: 'move', delta: event.key === 'ArrowLeft' ? -1 : 1,
        revision: Number(label.dataset.revision) }).catch(console.error)
    } else return
    event.preventDefault()
    event.stopPropagation()
  })
  label.addEventListener('pointerdown', event => {
    if (drag || !event.isPrimary || event.button !== 0) return
    event.preventDefault()
    label.focus({ preventScroll: true })
    label.setPointerCapture(event.pointerId)
    drag = { pointer: event.pointerId, revision: Number(label.dataset.revision) }
  })
  label.addEventListener('pointerup', event => {
    if (drag?.pointer !== event.pointerId) return
    const { revision } = drag
    cancel()
    void main.mergedPane({ action: 'drop', revision, x: event.clientX, y: event.clientY }).catch(console.error)
  })
  label.addEventListener('pointercancel', cancel)
  label.addEventListener('lostpointercapture', cancel)
  window.addEventListener('blur', cancel)
}
