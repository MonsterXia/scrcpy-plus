// SPDX-License-Identifier: MIT
import { autorun } from 'mobx'
import { t } from 'common/util'

export function installMergedPanes() {
  const label = document.getElementById('merged-mirror-label')
  if (!label) return
  const thumbnail = document.createElement('button')
  const restore = document.createElement('button')
  thumbnail.id = 'merged-pane-thumbnail'
  restore.id = 'merged-pane-restore'
  document.body.append(thumbnail, restore)
  const choose = (action: 'spotlight' | 'restore') =>
    void main.mergedPane({ action, revision: Number(label.dataset.revision) }).catch(console.error)
  thumbnail.onclick = () => choose('spotlight')
  restore.onclick = () => choose('restore')
  // Package drops are handled at window level even outside the video.
  for (const type of ['dragover', 'drop']) {
    window.addEventListener(type, event => {
      if (thumbnail.hidden) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }, true)
  }
  let previous: string | undefined
  let drag: { pointer: number; revision: number } | undefined
  const cancel = () => {
    const active = drag
    drag = undefined
    if (active && label.hasPointerCapture(active.pointer)) label.releasePointerCapture(active.pointer)
  }
  const describe = () => {
    const { position, count, role, live } = label.dataset
    const primary = role === 'primary'
    thumbnail.hidden = role !== 'thumbnail'
    thumbnail.disabled = live === 'false'
    restore.hidden = !primary
    const name = document.documentElement.dataset.mirrorLabel ?? ''
    thumbnail.title = t('mergedPaneSwitch', { name })
    thumbnail.setAttribute('aria-label', thumbnail.title)
    restore.textContent = t('mergedPaneRestore')
    restore.title = t('mergedPanePrimary')
    if (role !== previous && (primary || (previous === 'primary' && !role && position))) {
      label.focus({ preventScroll: true })
    }
    previous = role
    const text = t('mergedPaneMove', { position: position ?? '', count: count ?? '' })
    if (!position) return
    label.title = [name, primary ? restore.title : '', text].filter(Boolean).join(' · ')
    label.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight' +
      (primary ? ' Alt+ArrowUp Alt+ArrowDown Escape' : ''))
    label.setAttribute('aria-label', label.title)
  }
  autorun(describe)
  new MutationObserver(() => { cancel(); describe() }).observe(label, {
    attributes: true, attributeFilter: ['data-revision'],
  })
  label.addEventListener('keydown', event => {
    const alt = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
    if (event.key === 'Escape' && drag) {
      cancel()
    } else if (event.key === 'Escape' && !restore.hidden) {
      choose('restore')
    } else if (!drag && alt && !restore.hidden && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      void main.mergedPane({ action: 'cycle', delta: event.key === 'ArrowDown' ? 1 : -1,
        revision: Number(label.dataset.revision) }).catch(console.error)
    } else if (!drag && alt && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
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
