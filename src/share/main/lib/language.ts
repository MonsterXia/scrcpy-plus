// SPDX-License-Identifier: MIT
import { app } from 'electron'
import { getSettingsStore } from '../../../main/lib/store'
import { notifyUpdateWindowLanguage } from '../../../main/window/update'
import { i18n, resolveLocale } from '../../common/i18n'
import { handleEvent } from './util'
import { sendAll } from './window'

export function get() {
  const preference = getSettingsStore().get('language')
  return resolveLocale(preference) ?? resolveLocale(app.getLocale()) ?? 'en-US'
}

export function init() {
  let active = get()
  i18n.locale(active)
  handleEvent('getLanguage', get)
  getSettingsStore().on('change', (key: string) => {
    if (key !== 'language') return
    const language = get()
    if (language !== active) {
      active = language
      i18n.locale(language)
      sendAll('updateLanguage', language)
      notifyUpdateWindowLanguage(language)
    }
  })
}
