// SPDX-License-Identifier: MIT
import type { ITarget } from '../../../common/types'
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
async function lookup(target: ITarget, identifier: string, version?: string) {
  const { device, expectedDeviceId } = await pinned(target)
  let found = 0, matched = false
  await runIosWorkspace(device, { op: 'apps', expectedDeviceId, bundleId: identifier }, AbortSignal.timeout(60000), row => {
    if (row.bundleId === identifier) {
      found++
      matched = row.version === version
    }
  })
  if (!await isCurrentIos(target.key, expectedDeviceId)) throw Error('disconnected')
  return matched && found === 1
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
      return await lookup(target, metadata.identifier, metadata.version) ? 'success' : 'unknown'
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
