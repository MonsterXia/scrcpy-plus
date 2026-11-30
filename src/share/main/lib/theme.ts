// SPDX-License-Identifier: MIT
import { nativeTheme } from 'electron'
import { getSettingsStore } from '../../../main/lib/store'
import { getTheme, handleEvent } from './util'
import { sendAll } from './window'

export { getTheme as get }

function select(value: unknown) {
  nativeTheme.themeSource = value === 'light' || value === 'dark' ? value : 'system'
}

export function init() {
  const preferences = getSettingsStore()
  select(preferences.get('theme'))
  preferences.on('change', (key: string, value: unknown) => {
    if (key !== 'theme') return
    select(value)
    sendAll('updateTheme')
  })
  nativeTheme.on('updated', () => {
    if (nativeTheme.themeSource === 'system') sendAll('updateTheme')
  })
  handleEvent('getTheme', getTheme)
}
