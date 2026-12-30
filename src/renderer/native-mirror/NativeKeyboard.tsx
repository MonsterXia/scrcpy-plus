import { observer } from 'mobx-react-lite'
import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import type { NativeMirrorInput } from 'common/types'
import { t } from 'common/util'
import contextMenu from 'share/renderer/lib/contextMenu'
import { notify } from 'share/renderer/lib/util'
import Style from './App.module.scss'

const keys: Record<string, number> = {
  Home: 3, Enter: 66, Backspace: 67, Escape: 4, ArrowUp: 19,
  ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22, Tab: 61,
}

export interface KeyboardHandle {
  focus(): void
  cancel(): void
  menu(event: MouseEvent): void
}

interface Props {
  ref: Ref<KeyboardHandle>
  ios: boolean
  send(input: NativeMirrorInput): boolean
  focusTools(): void
  cancelPaste(): void
}

// Each mirror WebContents owns its own editable target. Only compositionend
// commits an IME result: the final input event can arrive on either side of it.
export default observer(function NativeKeyboard({ ref, ios, send, focusTools, cancelPaste }: Props) {
  const editor = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const pending = useRef<{ text: string; timer: number } | null>(null)
  const epoch = useRef(0)
  const focused = () => editor.current && document.activeElement === editor.current && document.hasFocus()
  function takeCommit() {
    const commit = pending.current
    if (!commit) return
    window.clearTimeout(commit.timer)
    pending.current = null
    return commit.text
  }
  function flushCommit() {
    const text = takeCommit()
    if (text && focused()) send({ type: 'text', text, composition: true })
  }
  function clear() {
    composing.current = false
    if (editor.current) editor.current.value = ''
  }
  function cancel() {
    epoch.current++
    takeCommit()
    clear()
    cancelPaste()
  }
  useLayoutEffect(() => cancel, [])
  function paste(text: string) {
    if (!focused()) return
    flushCommit()
    clear()
    if (!text || text.includes('\0')) return notify(t('nativePastePlainText'), { icon: 'error' })
    if (text.length > 16384) return notify(t('nativePasteTooLong'), { icon: 'error' })
    if (!send({ type: 'text', text, paste: true })) return notify(t('nativePasteBusy'), { icon: 'error' })
    if (!ios) notify(t('nativePasteAndroid'))
  }
  function menu(event: MouseEvent) {
    editor.current?.focus({ preventScroll: true })
    const opened = epoch.current
    const current = () => opened === epoch.current && !!focused()
    contextMenu(event, [{
      label: t(ios ? 'screencastPasteHost' : 'nativePasteAndroidMenu'),
      async click() {
        if (!current()) return
        let text: string
        try { text = await window.navigator.clipboard.readText() }
        catch {
          if (current()) notify(t('nativePasteDenied'), { icon: 'error' })
          return
        }
        if (current()) paste(text)
      },
    }], current)
  }
  useImperativeHandle(ref, () => ({
    focus: () => editor.current?.focus({ preventScroll: true }),
    cancel, menu,
  }))

  return <textarea ref={editor} className={Style.keyboard} tabIndex={-1} data-mapping-input=""
    aria-label={t('plusInteractiveScreen')} aria-description={t('mirrorToolbarShortcut')}
    autoCapitalize="off" autoComplete="off" spellCheck={false}
    onBlur={cancel}
    onContextMenu={event => {
      event.preventDefault()
      menu(event.nativeEvent)
    }}
    onPaste={event => {
      // Ctrl/Cmd+V and the system Edit menu already deliver plain text here.
      // Never start a second clipboard read in keydown.
      event.preventDefault()
      if (focused()) paste(event.clipboardData.getData('text/plain'))
    }}
    onCompositionStart={() => {
      flushCommit()
      composing.current = !!focused()
    }}
    onCompositionEnd={event => {
      const commit = composing.current && focused()
      const text = event.nativeEvent.data
      clear()
      // Chromium can finish a candidate a task before sending blur. Allow
      // one nominal frame for focus transfer without waiting for a repaint
      // in an occluded tile. Subsequent input flushes the text in order.
      if (commit && text) pending.current = { text, timer: window.setTimeout(flushCommit, 16) }
    }}
    onInput={event => {
      if (!composing.current) event.currentTarget.value = ''
    }}
    onKeyDown={event => {
      if (event.key === 'Tab' && event.shiftKey) {
        event.preventDefault()
        cancel()
        focusTools()
        return
      }
      // Process keys can precede compositionstart or follow compositionend.
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
      if (ios && ['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
      if (Object.hasOwn(keys, event.key)) {
        event.preventDefault()
        flushCommit()
        send({ type: 'key', keyCode: keys[event.key] })
      } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        flushCommit()
        send({ type: 'text', text: event.key })
      }
    }} />
})
