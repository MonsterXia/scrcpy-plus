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
const events = new EventTarget()
function emit(channel: string, ...args: unknown[]) {
  events.dispatchEvent(new CustomEvent(channel, { detail: args }))
}
Object.assign(window, {
  main: {
    getLanguage: async () => 'zh-CN',
    mirrorPin: async () => emit('mirrorPinChanged', { windowId: 1, pinned: false }),
    mirrorFrame: async () => emit('mirrorFrameChanged', { windowId: 1, borderless: false }),
    mirrorOpacity: async change => emit('mirrorOpacityChanged', { windowId: 1, percent: change?.percent ?? 100 }),
    on(channel: string, handler: (...args: unknown[]) => void) {
      const forward = (event: Event) => handler(...(event as CustomEvent<unknown[]>).detail)
      events.addEventListener(channel, forward)
      return () => events.removeEventListener(channel, forward)
    },
    screencastKey: async (...args: unknown[]) => { inputs.push(['screencastKey', ...args]) },
    setReportRecording: async (enabled: boolean) => enabled,
    setReportRewind: async (enabled: boolean) => enabled ? 'fixture' : undefined,
  },
})
async function start() {
  await initLanguage()
  const root = createRoot(document.querySelector('main')!)
  let closes = 0
  const toggle = createRef<HTMLButtonElement>()
  const paints = { current: { count: 0, width: 0, height: 0 } }
  const image = document.createElement('canvas')
  const capture = () => image
  const native = (platform: string) => platform === 'ios'
    ? <NativeToolbar toggle={toggle} capture={capture} connected busy={false} mode="screenshot" onHome={() => inputs.push(['ios', 'home'])}
        onSetup={() => {}} onVideo={() => {}} />
    : <NativeToolbar toggle={toggle} capture={capture} connected quality={{ requested: 'default' }}
        paints={paints} onKey={key => inputs.push(['android', key])} />
  const render = (visible: boolean, content = '', platform = 'harmony') => flushSync(() => root.render(
    <StrictMode>{platform === 'harmony' ? <Toolbar /> : native(platform)}<ReactModal visible={visible} title="Modal" width={300}
      onClose={() => { closes++; render(false) }}><p>{content}</p></ReactModal></StrictMode>
  ))
  render(false)
  Object.assign(window, { controls: {
    Modal, commonJsModal: commonJsModal.default ?? commonJsModal, inputs, render, closes: () => closes,
    language: (locale: string) => emit('updateLanguage', locale),
    stopReport: () => emit('reportRecordingStopped'),
    unmount: () => root.unmount(),
  } })
}
void start()
