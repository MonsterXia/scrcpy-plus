import { observer } from 'mobx-react-lite'
import { useImperativeHandle, useRef, type Ref } from 'react'
import type { NativeMirrorInput } from 'common/types'
import { t } from 'common/util'
import Style from './App.module.scss'

const keys: Record<string, number> = {
  Home: 3, Enter: 66, Backspace: 67, Escape: 4, ArrowUp: 19,
  ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22, Tab: 61,
}

export interface KeyboardHandle {
  focus(): void
  cancel(): void
}

interface Props {
  ref: Ref<KeyboardHandle>
  ios: boolean
  send(input: NativeMirrorInput): boolean
  focusTools(): void
}

// Each mirror WebContents owns its own editable target. Only compositionend
// commits an IME result: the final input event can arrive on either side of it.
export default observer(function NativeKeyboard({ ref, ios, send, focusTools }: Props) {
  const editor = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  function cancel() {
    composing.current = false
    if (editor.current) editor.current.value = ''
  }
  useImperativeHandle(ref, () => ({
    focus: () => editor.current?.focus({ preventScroll: true }),
    cancel,
  }), [])

  return <textarea ref={editor} className={Style.keyboard} tabIndex={-1}
    aria-label={t('plusInteractiveScreen')} aria-description={t('mirrorToolbarShortcut')}
    autoCapitalize="off" autoComplete="off" spellCheck={false}
    onBlur={cancel}
    onCompositionStart={event => {
      composing.current = document.activeElement === event.currentTarget
    }}
    onCompositionEnd={event => {
      const commit = composing.current && document.activeElement === event.currentTarget
      const text = event.nativeEvent.data
      cancel()
      if (commit && text) send({ type: 'text', text })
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
        send({ type: 'key', keyCode: keys[event.key] })
      } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        send({ type: 'text', text: event.key })
      }
    }} />
})
