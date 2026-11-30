// SPDX-License-Identifier: MIT

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import FileStore from 'licia/FileStore'
import { getUserDataPath } from 'share/main/lib/util'
import SettingsStore from './SettingsStore'

const dataDirectory = getUserDataPath('data')
mkdirSync(dataDirectory, { recursive: true })

let mainStore: FileStore | undefined
let screencastStore: FileStore | undefined
let settingsStore: SettingsStore | undefined

export function getMainStore() {
  return (mainStore ??= new FileStore(join(dataDirectory, 'main.json')))
}

export function getScreencastStore() {
  return (screencastStore ??= new FileStore(join(dataDirectory, 'screencast.json'), {
    scale: 1,
    alwaysOnTop: false,
  }))
}

export function getSettingsStore() {
  return (settingsStore ??= new SettingsStore(join(dataDirectory, 'settings.json'), {
    language: 'system',
    theme: 'system',
    hdcPath: '',
    killHdcWhenExit: false,
    betaUpdate: false,
  }))
}
