// SPDX-License-Identifier: MIT
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { useId, useState } from 'react'
import Panel, { LunaSettingHtml } from 'luna-setting/react'
import { i18n, t } from '../../../src/share/common/i18n'
import './setting-path.css'

export function mount(element: HTMLElement, language: string, theme: string, title: string) {
  i18n.locale(language)
  function Form() {
    const id = useId()
    const [value, setValue] = useState('')
    async function browse() {
      const { canceled, filePaths } = await main.showOpenDialog({
        properties: ['openDirectory'],
      })
      if (!canceled && filePaths[0]) setValue(filePaths[0])
    }

    return (
      <Panel theme={theme}>
        <LunaSettingHtml>
          <label htmlFor={id}>{title}</label>
          <div className="luna-setting-control directory-fixture">
            <input id={id} value={value} onChange={event => setValue(event.target.value)} />
            <button type="button" className="button" onClick={browse}>
              {t('browse')}
            </button>
          </div>
        </LunaSettingHtml>
      </Panel>
    )
  }
  const root = createRoot(element)
  flushSync(() => root.render(<Form />))
  return () => root.unmount()
}
