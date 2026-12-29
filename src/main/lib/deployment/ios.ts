// SPDX-License-Identifier: MIT
import type { ITarget } from '../../../common/types'
import type { PackageMetadata } from '../../../common/automation/deployment'
import { isCurrentIos } from '../devices/ios-usbmux'
import { iosWorkspaceDevice, reserveIosWorkspaceMutation, runIosWorkspace } from '../devices/ios-workspace-operations'
import type { DeploymentAdapter } from './deployment'
import { readIpaMetadata } from './ipa'

async function pinned(target: ITarget) {
  const expectedDeviceId = target.connectionGeneration
  const device = () => iosWorkspaceDevice(target, target.key)
  device()
  if (!expectedDeviceId || !Number.isSafeInteger(expectedDeviceId) || expectedDeviceId < 1 ||
      expectedDeviceId > 0xffffffff || !await isCurrentIos(target.key, expectedDeviceId)) throw Error('disconnected')
  return { expectedDeviceId, device }
}

// A successful lookup requires a paired session even for a new app.
async function lookup(target: ITarget, identifier: string) {
  const { device, expectedDeviceId } = await pinned(target)
  let count = 0
  let installed: PackageMetadata | undefined
  await runIosWorkspace(device, { op: 'apps', expectedDeviceId, bundleId: identifier }, AbortSignal.timeout(60000), row => {
    count++
    if (row.bundleId !== identifier || typeof row.version !== 'string') return
    for (const value of [row.version, row.versionCode]) {
      if (value !== undefined && (typeof value !== 'string' || value.length > 512 ||
        /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value))) return
    }
    installed = { identifier, version: row.version, versionCode: row.versionCode }
  })
  if (!await isCurrentIos(target.key, expectedDeviceId)) throw Error('disconnected')
  return count === 1 ? installed : undefined
}

function needsTrust(message: string) {
  return message === 'trust-computer' || message === 'device-locked'
}

export const iosDeployment: DeploymentAdapter = {
  extension: '.ipa',
  read: readIpaMetadata,
  async inspect(target, metadata) {
    try {
      await lookup(target, metadata.identifier)
      return {}
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message === 'disconnected') throw error
      return { status: needsTrust(message) ? 'trust' : 'unavailable' }
    }
  },
  async readInstalled(target, metadata) {
    return { installed: await lookup(target, metadata.identifier) }
  },
  async install({ target, metadata, source, check, cancelled }) {
    let release: (() => void) | undefined
    let dispatched = false
    let verifying = false
    try {
      release = reserveIosWorkspaceMutation(target.key)
      await lookup(target, metadata.identifier)
      const { device, expectedDeviceId } = await pinned(target)
      check()
      await runIosWorkspace(device, { op: 'install', expectedDeviceId, path: source },
        AbortSignal.timeout(600000), () => {}, { onDispatch() { check(); dispatched = true } })
      verifying = true
      const installed = await lookup(target, metadata.identifier)
      return installed && (!metadata.version || installed.version === metadata.version) &&
        (!metadata.versionCode || installed.versionCode === metadata.versionCode) ? 'success' : 'unknown'
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (!dispatched && cancelled()) return 'cancelled'
      if (verifying || message === 'install-outcome-unknown') return 'unknown'
      if (message === 'signature-invalid') return 'signature'
      if (message === 'install-failed') return 'rejected'
      if (message === 'busy') return 'busy'
      if (needsTrust(message)) return 'trust'
      if (message === 'disconnected' || message === 'Device changed') return 'disconnected'
      return dispatched ? 'unknown' : 'unavailable'
    } finally {
      release?.()
    }
  },
}
