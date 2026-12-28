// SPDX-License-Identifier: MIT
import { ipcMain } from 'electron'
import { defaultPlayback, type AndroidPlaybackPreferences } from 'common/androidAudio'
import { deviceId } from 'common/deviceIdentity'
import type { ITarget } from 'common/types'
import { getAndroidPlaybackStore } from '../lib/store'
import { nativeMirrors } from './nativeMirror'

function preferences(value: unknown): AndroidPlaybackPreferences | undefined {
  if (!value || typeof value !== 'object') return
  const { volume, muted } = value as Partial<AndroidPlaybackPreferences>
  if (typeof volume === 'number' && Number.isInteger(volume) && volume >= 0 && volume <= 100 && typeof muted === 'boolean')
    return { volume, muted }
}

export function initAndroidPlaybackPreferences(currentDevice: (key: string) => ITarget | undefined) {
  ipcMain.handle('androidPlaybackPreferences', (event, next?: unknown) => {
    // The owning document supplies no identity. Discovery marks duplicate and historical conflicts.
    const { target, connected } = nativeMirrors.reportSource(event)
    if (target.platform !== 'android' || !connected()) return null
    const live = currentDevice(target.key)
    const id = deviceId(target, [target])
    if (!id || !live || live.state !== 'ready' || target.androidAttachment === undefined ||
      live.androidAttachment !== target.androidAttachment ||
      deviceId(live, [live]) !== id) return null

    const store = getAndroidPlaybackStore()
    if (next === undefined) return preferences(store.get(id)) ?? defaultPlayback
    const value = next === null ? null : preferences(next)
    if (value === undefined) throw new TypeError('Invalid playback preferences')
    store.set(id, value)
    return value ?? defaultPlayback
  })
}
