import type { ITarget } from '../../../common/types'
import type { IosWorkspaceRequest, IosWorkspaceRows } from '../../../common/iosWorkspace'
import { AutomationFault, checkContext, MAX_REQUEST_BYTES } from '../../../common/automation/protocol'
import type { AutomationContext, ErrorCode } from '../../../common/automation/protocol'
import {
  iosBundleId, iosWorkspaceDevice, reserveIosWorkspaceMutation, runIosWorkspace, validateIosWorkspaceRequest,
} from '../../lib/devices/ios-workspace-operations'
import { getIosOverview } from '../../lib/devices/ios-usbmux'
import { WdaClient } from '../../lib/devices/ios-wda'
import { ownershipRunner } from '../../lib/devices/ios-ownership'
import { nativeMirrors } from '../../window/nativeMirror'
import type { TargetOperation, TargetTools } from './harmonyTools'
import { withInstallationSource } from './installSource'
import { workspaceArtifact } from './workspaceArtifacts'

type Params = Record<string, unknown>
interface Call {
  target: ITarget
  context: AutomationContext
  device(): string
  dispatch(): void
}
const helperErrors: Record<string, [ErrorCode, string]> = {
  busy: ['BUSY', 'Another iOS application operation is in progress'],
  'app-unavailable': ['UNAVAILABLE', 'Application is unavailable for this operation'],
  'process-changed': ['UNAVAILABLE', 'The application process changed. List processes again'],
  'developer-services': ['UNAVAILABLE', 'iOS developer services are unavailable. Check Developer Mode and the developer image'],
  'developer-usb-version': ['UNSUPPORTED', 'USB developer services are unsupported on iOS 17.0–17.3'],
  'file-access': ['UNAVAILABLE', 'Directory is unavailable in the selected iOS file-sharing scope'],
  'result-limit': ['UNAVAILABLE', 'Device result exceeds the workspace limit'],
  'web-unavailable': ['UNAVAILABLE', 'Enable Web Inspector on the iOS device'],
  'web-busy': ['BUSY', 'The page already has an inspector attached'],
  'web-stale': ['NOT_FOUND', 'Web page is no longer available. List webviews again'],
  'web-timeout': ['TIMEOUT', 'Web Inspector timed out'],
  'device-locked': ['UNAVAILABLE', 'Unlock the iOS device'],
  'developer-trust': ['UNAUTHORIZED', 'Check the app signature and developer trust settings on the iOS device'],
  'trust-computer': ['UNAUTHORIZED', 'Unlock the iOS device and trust this computer'],
  'helper-unavailable': ['UNAVAILABLE', 'The verified iOS device helper is unavailable'],
  disconnected: ['UNAVAILABLE', 'The selected iOS USB device disconnected'],
  timeout: ['TIMEOUT', 'The iOS device operation timed out'],
}

function operation(fn: (p: Params, call: Call) => Promise<unknown>, mutation = false): TargetOperation {
  return async (params, context, target) => {
    checkContext(context)
    const device = () => iosWorkspaceDevice(target, params.device as string)
    const timeout = AbortSignal.timeout(Math.max(1, context.deadline - Date.now()))
    const signal = AbortSignal.any([context.signal, timeout])
    let release: (() => void) | undefined
    let sent = false
    try {
      device()
      if (mutation) release = reserveIosWorkspaceMutation(target.key)
      const result = await fn(params, {
        context: { ...context, signal }, target, device,
        dispatch() { checkContext(context); signal.throwIfAborted(); context.checkWorkflowTarget?.(); sent = true },
      })
      checkContext(context)
      return result
    } catch (error) {
      let fault = error
      if (timeout.aborted) fault = new AutomationFault('TIMEOUT', 'iOS device operation timed out')
      try { checkContext(context) } catch (cancelled) { fault = cancelled }
      if (fault instanceof AutomationFault) {
        if (sent) throw new AutomationFault(fault.code, fault.message, 'unknown')
        throw fault
      }
      const message = (fault as Error)?.message
      const known = helperErrors[message]
      // The helper reports these rejections before issuing the requested write.
      if (sent && !['app-unavailable', 'process-changed', 'developer-usb-version', 'busy'].includes(message)) {
        const reason = known ? known[1] + '. ' : ''
        throw new AutomationFault('OUTCOME_UNKNOWN', reason + 'iOS operation completion is unconfirmed', 'unknown')
      }
      if (known) throw new AutomationFault(...known)
      if ((fault as { code?: string })?.code === 'IOS_WDA_UPDATE_REQUIRED')
        throw new AutomationFault('UNAVAILABLE', 'Update the signed Scrcpy Plus WDA Runner on the selected device')
      if ((fault as { code?: string })?.code === 'IOS_WDA_ALLOCATION_UNKNOWN')
        throw new AutomationFault('UNAVAILABLE', 'Restart the dedicated WDA Runner to confirm session cleanup')
      if (message === 'WDA already in use; use a dedicated runner')
        throw new AutomationFault('BUSY', 'The WDA Runner is in use by another session')
      if (message === 'protocol') throw new AutomationFault('INVALID_ARGUMENT', 'Invalid iOS workspace request')
      throw new AutomationFault('UNAVAILABLE', 'iOS device service is unavailable')
    } finally {
      release?.()
    }
  }
}

function rows<R extends IosWorkspaceRequest>(call: Call, request: R) {
  validateIosWorkspaceRequest(request)
  const result: IosWorkspaceRows[R['op']][] = []
  let size = 0
  return runIosWorkspace(call.device, request, call.context.signal, row => {
    size += Buffer.byteLength(JSON.stringify(row)) + 1
    if (result.length >= 10000 || size > 16 * 1024 * 1024) throw Error('result-limit')
    result.push(row)
  }).then(() => result)
}

function jsonRows<T>(value: T[]) {
  // Reserve room for the response envelope and its request identifier.
  if (Buffer.byteLength(JSON.stringify(value)) > MAX_REQUEST_BYTES - 512) throw Error('result-limit')
  return value
}

async function write(call: Call, request: IosWorkspaceRequest & { path?: string }) {
  validateIosWorkspaceRequest(request)
  await runIosWorkspace(call.device, request, call.context.signal, () => {}, { onDispatch: call.dispatch })
  return { completed: true }
}

async function captureLogs(p: Params, call: Call) {
  const limit = Number(p.maxBytes ?? MAX_REQUEST_BYTES)
  const duration = Number(p.durationMs ?? 5000)
  const finished = new AbortController()
  const stop = Error('capture-complete')
  const signal = AbortSignal.any([call.context.signal, finished.signal])
  const chunks: Buffer[] = []
  let bytes = 0, durationMs = 0, truncated = false
  let started: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  function finish() {
    durationMs = Math.round(performance.now() - started!)
    finished.abort(stop)
  }
  function start() {
    if (started !== undefined || signal.aborted) return
    started = performance.now()
    timer = setTimeout(finish, duration)
  }
  try {
    await runIosWorkspace(call.device, { op: 'logs' }, signal, row => {
      if (signal.aborted) return
      // Older verified helpers have no ready event. Their first log line
      // proves the subscription is active. Silent startup uses the deadline.
      start()
      const line = Buffer.from(`${row.timestamp} ${row.process}[${row.pid}] ${row.level} ${row.message}\n`)
      const chunk = line.subarray(0, limit - bytes)
      chunks.push(chunk)
      bytes += chunk.length
      if (bytes === limit) {
        truncated = true
        clearTimeout(timer)
        finish()
      }
    }, { onLogReady: start })
    if (!finished.signal.aborted) throw Error('iOS log stream ended early')
  } catch (error) {
    if (error !== stop) throw error
  } finally {
    clearTimeout(timer)
  }
  checkContext(call.context)
  return workspaceArtifact('text/plain', Buffer.concat(chunks, bytes), { truncated, durationMs })
}

async function topApp(_p: Params, call: Call) {
  const client = new WdaClient(call.device())
  const { signal } = call.context
  ownershipRunner(await client.request('GET', '/status', undefined, signal))
  const { value } = await client.request('GET', '/wda/activeAppInfo', undefined, signal)
  if (typeof value?.bundleId !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,254}$/i.test(value.bundleId) ||
      !Number.isSafeInteger(value.pid) || value.pid < 1) throw Error('Invalid WDA active application')
  return { name: value.bundleId, pid: value.pid }
}

const iosTools: TargetTools = {
  'overview.get': operation((_p, call) => getIosOverview(call.target, call.context.signal)),
  'apps.list': operation(async (p, call) => {
    const apps = await rows(call, { op: 'apps' })
    const label = typeof p.matchLabel === 'string' ? p.matchLabel.trim().toLowerCase() : undefined
    return jsonRows(apps.filter(app => (!p.userOnly || app.user) &&
      (label === undefined || app.name?.trim().toLowerCase() === label)).map(app => app.bundleId).sort())
  }),
  'apps.info': operation(async (p, call) => {
    const bundleId = iosBundleId(p.bundle)
    const apps = await rows(call, { op: 'apps' })
    const app = apps.find(app => app.bundleId === bundleId)
    if (!app) throw Error('app-unavailable')
    return { ...app, bundleName: app.bundleId, versionName: app.version, label: app.name, system: !app.user }
  }),
  'apps.top': operation(topApp),
  'processes.list': operation(async (_p, call) => jsonRows(await rows(call, { op: 'processes' }))),
  'apps.start': operation(async (p, call) => {
    if (p.ability !== undefined) throw new AutomationFault('INVALID_ARGUMENT', 'iOS starts an application by bundle identifier only')
    return write(call, { op: 'launch', bundleId: p.bundle as string })
  }, true),
  'apps.stop': operation(async (p, call) => {
    const bundleId = iosBundleId(p.bundle)
    const matching = (await rows(call, { op: 'processes' })).filter(process => process.bundleId === bundleId)
    if (matching.length !== 1) throw new AutomationFault('UNAVAILABLE', 'Cannot identify one running user application process')
    return write(call, { op: 'terminate', pid: matching[0].pid, bundleId })
  }, true),
  'processes.stop': operation((p, call) => write(call, { op: 'terminate', pid: p.pid as number, bundleId: p.bundle as string }), true),
  'apps.uninstall': operation((p, call) => write(call, { op: 'uninstall', bundleId: p.bundle as string }), true),
  'apps.install': operation(async (p, call) => {
    const result = await withInstallationSource(p.path as string, call.context, path => write(call, { op: 'install', path }), '.ipa')
    return { completed: true, cleanupConfirmed: result.cleanupConfirmed }
  }, true),
  'files.list': operation(async (p, call) => jsonRows(await rows(call, {
    op: 'files', path: (p.path ?? '/') as string, bundleId: p.bundle as string | undefined,
  }))),
  'logs.capture': operation(captureLogs),
  'screen.snapshot': operation(async (_p, call) => {
    const { png, width, height } = await nativeMirrors.iosWorkspaceSnapshot(call.target, 'screenshot', call.context.signal)
    return workspaceArtifact('image/png', Buffer.from(png, 'base64'), { width, height })
  }),
  'layout.dump': operation(async (p, call) => {
    const { screenWidth, screenHeight, elements, rotation } = await nativeMirrors.iosWorkspaceSnapshot(call.target, 'layout', call.context.signal)
    return workspaceArtifact('application/json', Buffer.from(JSON.stringify({
      screenWidth, screenHeight, elements, ...(p.withDisplay === true && { rotation }),
    })))
  }),
  'webviews.list': operation(async (_p, call) => {
    const pages = await rows(call, { op: 'webPages' })
    return jsonRows(pages.map(page => ({ ...page, id: page.targetId })))
  }),
  'webviews.dom': operation(async (p, call) => {
    const chunks = await rows(call, { op: 'webDom', targetId: p.targetId as string })
    if (!chunks.length) throw Error('web-stale')
    return workspaceArtifact('text/html', Buffer.from(chunks.map(chunk => chunk.html).join('')), {
      truncated: chunks.some(chunk => chunk.truncated),
    })
  }),
}

export function createIosTools() {
  const active = new Map<Promise<unknown>, { key: string; abort: AbortController }>()
  const tools: TargetTools = {}
  let disposed = false
  for (const [name, handler] of Object.entries(iosTools)) {
    tools[name] = async (params, context, target) => {
      if (disposed) throw new AutomationFault('UNAVAILABLE', 'iOS workspace has stopped')
      const abort = new AbortController()
      const signal = AbortSignal.any([context.signal, abort.signal])
      const work = handler(params, { ...context, signal }, target)
      active.set(work, { key: target.key, abort })
      try { return await work } finally { active.delete(work) }
    }
  }
  return {
    tools,
    reconcile(targets: ITarget[]) {
      const ready = new Set(targets.filter(target => target.platform === 'ios' && target.transport === 'usb' && target.state === 'ready').map(target => target.key))
      for (const { key, abort } of active.values()) {
        if (!ready.has(key)) abort.abort(new AutomationFault('UNAVAILABLE', 'The selected iOS USB device disconnected'))
      }
    },
    async dispose() {
      disposed = true
      for (const { abort } of active.values()) abort.abort(new AutomationFault('CANCELLED', 'iOS workspace is stopping'))
      // The HTTP response can finish as soon as a request is cancelled. Its
      // helper exit and staged-file removal still belong to the desktop app.
      await Promise.allSettled([...active.keys()])
    },
  }
}
