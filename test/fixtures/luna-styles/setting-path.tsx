// Real source consumer; the Electron fixture supplies only the file picker.
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { useState } from 'react'
import SettingPath from '../../../src/share/renderer/components/SettingPath'
import { i18n } from '../../../src/share/common/i18n'
import Panel from 'luna-setting/react'

export function mount(element: HTMLElement, language: string, theme: string, title: string) {
  i18n.locale(language)
  function Form() {
    const [value, setValue] = useState('')
    return <Panel theme={theme}><SettingPath title={title} options={{properties: ['openDirectory']}} value={value} onChange={setValue} /></Panel>
  }
  const root = createRoot(element)
  flushSync(() => root.render(<Form />))
  return () => root.unmount()
}

