import { app } from 'electron'
import path from 'node:path'
import type { ITarget } from 'common/types'
import type { IosWorkspaceRequest, IosWorkspaceRows } from 'common/iosWorkspace'
import { getIosHelper } from '../ios-provisioning'
import { waitForSetup } from '../ios-provisioning/manager'
import { runIosHelper } from './ios-workspace-runner'

const mutations = new Set<string>()

export function iosStagingRoot() {
  return path.join(app.getPath('userData'), 'ios-ipa-staging')
}

export function iosWorkspaceDevice(target: ITarget | undefined, key: string) {
  if (!target || target.platform !== 'ios' || target.transport !== 'usb' || target.state !== 'ready' ||
      !target.connectionId || !/^[a-f0-9-]{8,64}$/i.test(target.connectionId) ||
      target.key !== key || key !== 'ios:' + target.connectionId) throw Error('disconnected')
  return target.connectionId
}

export function iosWorkspaceMutating(key: string) {
  return mutations.has(key)
}

// Hold from chooser or automation preflight through the helper's actual exit.
export function reserveIosWorkspaceMutation(key: string) {
  if (mutations.has(key)) throw Error('busy')
  mutations.add(key)
  return () => mutations.delete(key)
}

export async function runIosWorkspace<R extends IosWorkspaceRequest>(
  device: () => string, request: R & { path?: string; expectedDeviceId?: number; bundleId?: string }, signal: AbortSignal,
  onRow: (row: IosWorkspaceRows[R['op']]) => void,
  hooks: { onDispatch?: () => void; onLogReady?: () => void } = {},
) {
  signal.throwIfAborted()
  const executable = await waitForSetup(getIosHelper().deviceExecutable(), signal)
  signal.throwIfAborted()
  const udid = device()
  const staging = request.op === 'install' ? iosStagingRoot() : undefined
  hooks.onDispatch?.()
  await runIosHelper(executable, udid, request, signal, row => onRow(row as IosWorkspaceRows[R['op']]), staging, hooks.onLogReady)
}

export function iosBundleId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,254}$/i.test(value)) throw Error('protocol')
  return value
}

export function validateIosWorkspaceRequest(request: IosWorkspaceRequest): IosWorkspaceRequest {
  switch (request?.op) {
    case 'install': case 'logs': case 'apps': case 'webPages':
      return { op: request.op }
    case 'processes':
      return request.sampling === true ? { op: 'processes', sampling: true } : { op: 'processes' }
    case 'launch': case 'uninstall':
      return { op: request.op, bundleId: iosBundleId(request.bundleId) }
    case 'performance':
    case 'terminate':
      if (!Number.isSafeInteger(request.pid) || request.pid <= 1 || request.pid > 0x7fffffff) break
      if (request.op === 'performance') {
        if (typeof request.started !== 'string' || !/^[1-9][0-9]{0,9}:[1-9][0-9]{0,17}$/.test(request.started) ||
            Number(request.started.split(':')[0]) > 0xffffffff) break
        return { op: 'performance', pid: request.pid, bundleId: iosBundleId(request.bundleId), started: request.started }
      }
      return { op: 'terminate', pid: request.pid, bundleId: iosBundleId(request.bundleId) }
    case 'files': {
      const path = request.path
      if (typeof path !== 'string' || path.length > 4096 || !path.startsWith('/') ||
          (path !== '/' && path.slice(1).split('/').some(part =>
            !part || part.length > 255 || part === '.' || part === '..' || /[\\\p{Cc}]/u.test(part)))) break
      return { op: 'files', path, ...(request.bundleId === undefined ? {} : { bundleId: iosBundleId(request.bundleId) }) }
    }
    case 'webDom':
      if (typeof request.targetId !== 'string' || !request.targetId.length || request.targetId.length > 256 || /\p{Cc}/u.test(request.targetId)) break
      return { op: 'webDom', targetId: request.targetId }
  }
  throw Error('protocol')
}
