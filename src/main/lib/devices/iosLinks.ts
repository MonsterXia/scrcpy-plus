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
async function inspect(target: LinkTarget, signal: AbortSignal, find: FindDevice):
  Promise<{ mode: LinkCapability; ownsSession?: () => boolean }> {
  if (target?.platform !== 'ios' || typeof target.key !== 'string' ||
      !Number.isSafeInteger(target.connectionGeneration) || target.connectionGeneration <= 0 || signal.aborted)
    return { mode: 'unavailable' }
  try {
    const current = device(target, find)
    const client = new WdaClient(current.connectionId!, target.connectionGeneration)
    const status = await client.request('GET', '/status', undefined, signal, 5000)
    if (!await connected(target, find)) return { mode: 'disconnected' }
    if (signal.aborted || status.value?.ready !== true) return { mode: 'unavailable' }
    const runner = ownershipRunner(status)
    const id = status.sessionId
    if (id == null) return { mode: 'iosWda' }
    const ownsSession = () => nativeMirrors.ownsIosSession(current, runner, id)
    return ownsSession() ? { mode: 'iosWda', ownsSession } : { mode: 'iosBusy' }
  } catch (error) {
    if (error instanceof WdaUpdateRequired) return { mode: 'iosUpdate' }
    return { mode: await connected(target, find) ? 'unavailable' : 'disconnected' }
  }
}

export async function checkIosLink(target: LinkTarget, signal: AbortSignal, find: FindDevice) {
  return (await inspect(target, signal, find)).mode
}

async function installed(target: LinkTarget, app: string, signal: AbortSignal, find: FindDevice) {
  let found = false
  await runIosWorkspace(() => device(target, find).connectionId!, { op: 'apps' }, signal, row => {
    if (row.bundleId === app) found = true
  })
  signal.throwIfAborted()
  return found
}

export async function checkIosWorkflowLink(target: LinkTarget, app: string, signal: AbortSignal, find: FindDevice) {
  const { ownsSession } = await inspect(target, signal, find)
  return !!ownsSession && await installed(target, app, signal, find) &&
    await connected(target, find) && ownsSession()
}

export async function openIosLink(request: LinkRequest, signal: AbortSignal, find: FindDevice,
  workflowDispatch?: () => void): Promise<LinkResult> {
  let receipt: LinkResult['receipt'] = 'unsent'
  let release: (() => void) | undefined
  if (!validLinkRequest(request) || request.platform !== 'ios') return { receipt, state: 'unavailable' }
  try {
    signal.throwIfAborted()
    const { key } = request
    const current = device(request, find)
    release = reserveIosWorkspaceMutation(key)
    const { mode, ownsSession } = await inspect(request, signal, find)
    signal.throwIfAborted()
    if (mode !== 'iosWda' || (workflowDispatch && !ownsSession))
      return { receipt, state: mode === 'disconnected' ? mode : 'unavailable' }
    const found = await installed(request, request.app, signal, find)
    if (!await connected(request, find)) return { receipt, state: 'disconnected' }
    if (!found) return { receipt, state: 'unmatched' }
    if (workflowDispatch && !ownsSession?.()) return { receipt, state: 'unavailable' }
    const result = await nativeMirrors.iosWorkspaceLink(current, request, signal, () => {
      signal.throwIfAborted()
      device(request, find)
      if (workflowDispatch && !ownsSession?.()) throw Error('WDA session changed')
      workflowDispatch?.()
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
