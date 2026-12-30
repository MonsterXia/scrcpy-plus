// SPDX-License-Identifier: MIT
import { validLinkRequest, type LinkCapability, type LinkRequest, type LinkResult, type LinkTarget } from 'common/appLinks'
import type { ITarget } from 'common/types'
import { nativeMirrors } from '../../window/nativeMirror'
import { ownershipRunner, WdaUpdateRequired } from './ios-ownership'
import { isCurrentIos } from './ios-usbmux'
import { WdaClient } from './ios-wda'
import { iosWorkspaceDevice, reserveIosWorkspaceMutation, runIosWorkspace } from './ios-workspace-operations'

type FindDevice = (key: string) => ITarget | undefined

function device(target: LinkTarget, find: FindDevice) {
  const current = find(target.key)
  if (!current || current.connectionGeneration !== target.connectionGeneration || current.ambiguousIdentity)
    throw Error('USB connection changed')
  iosWorkspaceDevice(current, target.key)
  return current
}

async function connected(target: LinkTarget, find: FindDevice) {
  try {
    if (!await isCurrentIos(target.key, target.connectionGeneration)) return false
    return !!device(target, find)
  } catch { return false }
}

// Read-only. Never provision, start, recover or take over another WDA Runner.
export async function checkIosLink(target: LinkTarget, signal: AbortSignal, find: FindDevice): Promise<LinkCapability> {
  if (target?.platform !== 'ios' || typeof target.key !== 'string' ||
      !Number.isSafeInteger(target.connectionGeneration) || target.connectionGeneration <= 0 || signal.aborted)
    return 'unavailable'
  try {
    const current = device(target, find)
    const client = new WdaClient(current.connectionId!, target.connectionGeneration)
    const status = await client.request('GET', '/status', undefined, signal, 5000)
    if (!await connected(target, find)) return 'disconnected'
    if (signal.aborted || status.value?.ready !== true) return 'unavailable'
    const runner = ownershipRunner(status)
    if (status.sessionId != null && !nativeMirrors.ownsIosSession(current, runner, status.sessionId)) return 'iosBusy'
    return 'iosWda'
  } catch (error) {
    if (error instanceof WdaUpdateRequired) return 'iosUpdate'
    return await connected(target, find) ? 'unavailable' : 'disconnected'
  }
}

export async function openIosLink(request: LinkRequest, signal: AbortSignal, find: FindDevice): Promise<LinkResult> {
  let receipt: LinkResult['receipt'] = 'unsent'
  let release: (() => void) | undefined
  if (!validLinkRequest(request) || request.platform !== 'ios') return { receipt, state: 'unavailable' }
  try {
    signal.throwIfAborted()
    const { key } = request
    const current = device(request, find)
    release = reserveIosWorkspaceMutation(key)
    const mode = await checkIosLink(request, signal, find)
    signal.throwIfAborted()
    if (mode !== 'iosWda') return { receipt, state: mode === 'disconnected' ? mode : 'unavailable' }
    let installed = false
    await runIosWorkspace(() => device(request, find).connectionId!, { op: 'apps' }, signal, row => {
      if (row.bundleId === request.app) installed = true
    })
    signal.throwIfAborted()
    if (!await connected(request, find)) return { receipt, state: 'disconnected' }
    if (!installed) return { receipt, state: 'unmatched' }
    const result = await nativeMirrors.iosWorkspaceLink(current, request, signal, () => {
      signal.throwIfAborted()
      device(request, find)
      receipt = 'unknown'
    }, () => { receipt = 'accepted' })
    receipt = result.receipt
    if (!await connected(request, find)) return { receipt, state: 'disconnected' }
    signal.throwIfAborted()
    return result
  } catch {
    const online = await connected(request, find)
    return { receipt, state: signal.aborted ? 'cancelled' : online ? 'unavailable' : 'disconnected' }
  } finally { release?.() }
}
