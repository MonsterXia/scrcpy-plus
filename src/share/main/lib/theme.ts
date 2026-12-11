// SPDX-License-Identifier: MIT
import { nativeTheme } from 'electron'
import { getSettingsStore } from '../../../main/lib/store'
import { notifyUpdateWindowTheme } from '../../../main/window/update'
import { getTheme, handleEvent } from './util'
import { sendAll } from './window'

export { getTheme as get }

function select(value: unknown) {
  nativeTheme.themeSource = value === 'light' || value === 'dark' ? value : 'system'
}

export function init() {
  const notify = () => {
    sendAll('updateTheme')
    notifyUpdateWindowTheme()
  }
  const preferences = getSettingsStore()
  select(preferences.get('theme'))
  preferences.on('change', (key: string, value: unknown) => {
    if (key !== 'theme') return
    select(value)
    notify()
  })
  nativeTheme.on('updated', () => {
    if (nativeTheme.themeSource === 'system') notify()
  })
  handleEvent('getTheme', getTheme)
}
