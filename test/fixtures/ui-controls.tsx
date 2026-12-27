import { createRef, StrictMode } from 'react'
import NativeToolbar from '../../src/renderer/native-mirror/Toolbar'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import Toolbar from '../../src/renderer/screencast/components/Toolbar'
import { initLanguage } from '../../src/renderer/lib/language'
import Modal from '@scrcpy-plus/ui-modal'
const commonJsModal = require('@scrcpy-plus/ui-modal')
import ReactModal from '@scrcpy-plus/ui-modal/react'
import '@scrcpy-plus/ui-toolbar/css'
import '@scrcpy-plus/ui-modal/css'
import '../../src/share/renderer/main.scss'
import '../../src/renderer/icon.css'

const inputs: unknown[][] = []
let languageChanged: (locale: string) => void
Object.assign(window, {
  main: {
    getLanguage: async () => 'zh-CN',
    on(event: string, handler: typeof languageChanged) {
      if (event === 'updateLanguage') languageChanged = handler
    },
    inputKey: (...args: unknown[]) => inputs.push(args),
  },
})
async function start() {
  await initLanguage()
  const root = createRoot(document.querySelector('main')!)
  let closes = 0
  const toggle = createRef<HTMLButtonElement>()
  const native = (platform: string) => platform === 'ios'
    ? <NativeToolbar toggle={toggle} connected busy={false} mode="screenshot" onHome={() => inputs.push(['ios', 'home'])}
        onSetup={() => {}} onVideo={() => {}} />
    : <NativeToolbar toggle={toggle} connected onKey={key => inputs.push(['android', key])} />
  const render = (visible: boolean, content = '', platform = 'harmony') => flushSync(() => root.render(
    <StrictMode>{platform === 'harmony' ? <Toolbar /> : native(platform)}<ReactModal visible={visible} title="Modal" width={300}
      onClose={() => { closes++; render(false) }}><p>{content}</p></ReactModal></StrictMode>
  ))
  render(false)
  Object.assign(window, { controls: {
    Modal, commonJsModal: commonJsModal.default ?? commonJsModal, inputs, render, closes: () => closes,
    language: (locale: string) => languageChanged(locale),
    unmount: () => root.unmount(),
  } })
}
void start()
