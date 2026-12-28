// SPDX-License-Identifier: MIT
import type { ITarget, WorkspaceShortcut, IpcRunWorkspaceShortcut } from 'common/types'
import { appFavoritesKey } from 'common/deviceIdentity'
import { currentShortcut, shortcutDevice, shortcutsKey, targetKey } from 'common/workspaceShortcut'
import { matchMember } from 'common/mirrorGroup'
import { getMainStore } from '../lib/store'
import { getCurrentDevice, getDevices, mirrorSessions, startSelected } from '../lib/devices'
import { androidStartFavorite } from '../lib/devices/androidApps'
import { isCurrentIos } from '../lib/devices/ios-usbmux'
import {
  iosBundleId, iosWorkspaceDevice, reserveIosWorkspaceMutation, runIosWorkspace,
} from '../lib/devices/ios-workspace-operations'
import { startHarmonyFavorite } from '../lib/hdc/bundle'
import { registerHarmonyToolHandler } from '../lib/hdc/toolDocument'
import { listSessions } from './screencast'

function saved(binding: WorkspaceShortcut, expected: ITarget) {
  const store = getMainStore()
  const entries = store.get<unknown>(shortcutsKey)
  if (!Array.isArray(entries)) return false
  const matching = entries.filter(item => item?.chord === binding.chord)
  if (matching.length !== 1 || !currentShortcut(matching[0]) || targetKey(matching[0]) !== targetKey(binding)) return false
  if (binding.kind === 'mirror') return true
  const ids = store.get<unknown>(appFavoritesKey(expected.platform, expected.key, binding.androidUserId))
  return Array.isArray(ids) && ids.includes(binding.bundleId)
}

function sameConnection(expected: ITarget, live?: ITarget) {
  return live && expected.key === live.key && expected.platform === live.platform &&
    expected.transport === live.transport && expected.connectionId === live.connectionId &&
    expected.connectionGeneration === live.connectionGeneration && expected.androidAttachment === live.androidAttachment
}

async function launchIos(device: ITarget, bundle: string, check: () => void, signal: AbortSignal) {
  const { key, connectionGeneration } = device
  const bundleId = iosBundleId(bundle)
  const release = reserveIosWorkspaceMutation(key)
  try {
    const owner = () => {
      check()
      return iosWorkspaceDevice(getCurrentDevice(key), key)
    }
    let found = false
    await runIosWorkspace(owner, { op: 'apps' }, signal, row => {
      if (row.bundleId === bundleId) found = true
    })
    if (!found || !await isCurrentIos(key, connectionGeneration!)) throw Error('iPhone application unavailable')
    await runIosWorkspace(owner, { op: 'launch', bundleId }, signal, () => {})
  } finally {
    release()
  }
}

export function registerWorkspaceShortcuts() {
  const pending = new Set<string>()
  // Use the main document's existing sender, frame and navigation lifetime guard.
  registerHarmonyToolHandler('runWorkspaceShortcut', async (owner, binding: WorkspaceShortcut, expected: ITarget):
    ReturnType<IpcRunWorkspaceShortcut> => {
    if (!currentShortcut(binding) || typeof expected?.key !== 'string' ||
        !shortcutDevice(binding.deviceId, [expected], [])) return 'unavailable'
    const { key, platform } = expected
    if (pending.has(key)) return 'busy'
    pending.add(key)
    try {
      const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(60_000)])
      // Neither the persisted target nor the renderer snapshot can authorize a
      // replacement connection. Recheck the owner, binding and favorite at dispatch.
      const check = () => {
        signal.throwIfAborted()
        const current = getCurrentDevice(key)
        if (!current || !shortcutDevice(binding.deviceId, [current], []) ||
            !sameConnection(expected, current) || !saved(binding, expected)) throw Error('Shortcut target changed')
      }
      check()
      const { targets, errors } = await getDevices()
      if (!sameConnection(expected, shortcutDevice(binding.deviceId, targets, errors))) return 'unavailable'
      check()
      if (binding.kind === 'mirror') {
        const sessions = [...listSessions(), ...mirrorSessions.list()]
        if (!matchMember(binding.deviceId, targets, sessions).member) return 'unavailable'
        await startSelected(key)
      } else if (platform === 'android') {
        await androidStartFavorite({ key, androidAttachment: expected.androidAttachment! },
          binding.bundleId!, binding.androidUserId!, check, signal)
      } else if (platform === 'harmony') {
        await startHarmonyFavorite(key, binding.bundleId!, expected.connectionGeneration!, check)
      } else {
        await launchIos(expected, binding.bundleId!, check, signal)
      }
      return 'started'
    } catch {
      return 'unavailable'
    } finally {
      pending.delete(key)
    }
  })
}
