// SPDX-License-Identifier: MIT

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getUserDataPath } from 'share/main/lib/util'
import JsonFileStore from './JsonFileStore'

const dataDirectory = getUserDataPath('data')
try {
  mkdirSync(dataDirectory, { recursive: true })
} catch (error) {
  // An occupied data path still permits reads with the storage defaults.
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
}

let mainStore: JsonFileStore | undefined
let screencastStore: JsonFileStore | undefined
let settingsStore: JsonFileStore | undefined

export function getMainStore() {
  return (mainStore ??= new JsonFileStore(join(dataDirectory, 'main.json')))
}

export function getScreencastStore() {
  return (screencastStore ??= new JsonFileStore(join(dataDirectory, 'screencast.json'), {
    scale: 1,
    alwaysOnTop: false,
  }))
}

export function getSettingsStore() {
  return (settingsStore ??= new JsonFileStore(join(dataDirectory, 'settings.json'), {
    language: 'system',
    theme: 'system',
    hdcPath: '',
    killHdcWhenExit: false,
    betaUpdate: false,
  }))
}
