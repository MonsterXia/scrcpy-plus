// SPDX-License-Identifier: MIT

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getUserDataPath } from 'share/main/lib/util'
import JsonFileStore from './JsonFileStore'

const dataDirectory = getUserDataPath('data')
try {
  mkdirSync(dataDirectory, { recursive: true })
} catch {
  // Allow startup on a read-only or occupied path. JsonFileStore retries on write.
}

let mainStore: JsonFileStore | undefined
let screencastStore: JsonFileStore | undefined
let settingsStore: JsonFileStore | undefined
let playbackStore: JsonFileStore | undefined
let mirrorPreferenceStore: JsonFileStore | undefined
let mirrorStartupStore: JsonFileStore | undefined

// Auto-start consent must never be writable through the generic settings IPC.
export function getMirrorStartupStore() {
  return (mirrorStartupStore ??= new JsonFileStore(join(dataDirectory, 'mirror-startup.json')))
}

export function getMirrorPreferenceStore() {
  return (mirrorPreferenceStore ??= new JsonFileStore(join(dataDirectory, 'mirror-preferences.json')))
}

// Only the owning mirror may access these values. Keep them off the generic store IPC and broadcasts.
export function getAndroidPlaybackStore() {
  return (playbackStore ??= new JsonFileStore(join(dataDirectory, 'android-playback.json')))
}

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
