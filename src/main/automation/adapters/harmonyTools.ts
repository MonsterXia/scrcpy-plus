import { operationTargets } from '../workflowDevices'
import { listShellDirectory } from './directoryListing'
import { automationAppInfo } from './applicationInfo'
import { workspaceArtifact } from './workspaceArtifacts'
import { waitForRead } from './waitForRead'
import { runOneShotShell } from './oneShotShell'
import { isHarmonyBundleName } from '../../lib/hdc/bundleName'
import type { DeviceDiscovery, IBundleInfo, ITarget } from '../../../common/types'
import { AutomationFault, checkContext, isRecord, UnconfirmedProcessCleanup } from '../../../common/automation/protocol'
import type { AutomationContext } from '../../../common/automation/protocol'
import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import type { OperationHandler } from '../service'
type Route = ReturnType<typeof import('../../lib/hdc/base').bindHdcRoute>
interface Dependencies {
  bindRoute: (target: ITarget) => Pick<Route, 'signal' | 'assertCurrent' | 'endpoint' | 'authoritySignal' | 'assertAuthority'>
  snapshot?(key: string, context: DeviceOperationContext): Promise<Uint8Array>
  layout?(key: string,context: DeviceOperationContext): Promise<string>
  displaySize?(key: string): Promise<{width: number; height: number}>
  logs?(key: string,durationMs: number,maxBytes: number,context: DeviceOperationContext): Promise<{bytes: Uint8Array;truncated: boolean;durationMs: number}>
  captureHost?(key: string,args: string[],context: AutomationContext,durationMs: number,maxBytes: number,endpoint: Route['endpoint']): Promise<{bytes: Uint8Array;truncated: boolean;durationMs: number}>
  ports?: { list(key:string,reverse:boolean,context:DeviceOperationContext):Promise<unknown>; add(key:string,local:string,remote:string,reverse:boolean,context:DeviceOperationContext):Promise<unknown>; remove(key:string,local:string,remote:string,reverse:boolean,context:DeviceOperationContext):Promise<unknown> }
  discover(): Promise<DeviceDiscovery>
  host?(key: string,args: string[],context: AutomationContext,endpoint: Route['endpoint']): Promise<string>
  writeApp?(action: string,key: string,params: Record<string,unknown>,context: DeviceOperationContext): Promise<unknown>
  shell(key: string,command: string,context: AutomationContext,endpoint: Route['endpoint']): Promise<string>
  overview(key: string,context: DeviceOperationContext): Promise<unknown>
  appsList(key: string,system: boolean,context: DeviceOperationContext): Promise<unknown>
  appsInfo(key: string,bundles: string[],context: DeviceOperationContext): Promise<IBundleInfo[]>
  appsTop(key: string,context: DeviceOperationContext): Promise<unknown>
  processes(key: string,context: DeviceOperationContext): Promise<unknown>
}
export function validateBundleName(value: unknown): asserts value is string {
  if (!isHarmonyBundleName(value)) throw new AutomationFault('INVALID_ARGUMENT', 'Invalid application bundle name')
}
export type TargetOperation = (params: Record<string, unknown>, context: AutomationContext, target: ITarget) => Promise<unknown>
export type TargetTools = Record<string, TargetOperation>

export function createDeviceToolHandlers(
  deps: Dependencies, android: TargetTools = {}, iosUsb: TargetTools = {}, harmonyExtensions: TargetTools = {},
): Record<string, OperationHandler> {
  const harmony = { ...harmonyTools(deps), ...harmonyExtensions }
  const names = new Set([...Object.keys(harmony), ...Object.keys(android), ...Object.keys(iosUsb)])
  return Object.fromEntries([...names].map(name => [name, async (params: Record<string, unknown>, context: AutomationContext) => {
    const discovery = await waitForRead(context, deps.discover)
    const targets = operationTargets(discovery, params.device, name, context)
    context.checkWorkflowTarget?.(targets)
    const device = targets.find(item => item.key === params.device)
    if (!device) throw new AutomationFault(discovery.errors.length ? 'UNAVAILABLE' : 'NOT_FOUND', 'Device is not available')
    if (params.androidUserId !== undefined && device.platform !== 'android')
      throw new AutomationFault('INVALID_ARGUMENT', 'androidUserId requires an Android device')
    if (params.withAndroidUser && device.platform !== 'android')
      throw new AutomationFault('INVALID_ARGUMENT', 'withAndroidUser requires an Android device')
    const tools = device.platform === 'harmony' ? harmony : device.platform === 'android' ? android :
      device.platform === 'ios' && device.transport === 'usb' ? iosUsb : undefined
    const handler = tools?.[name]
    if (!handler) throw new AutomationFault('UNSUPPORTED', 'Operation is unsupported on this device')
    if (device.state !== 'ready') throw new AutomationFault('UNAVAILABLE', 'Device is offline or requires authorization')
    try {
      return await handler(params, context, device)
    } catch (error) {
      if (error instanceof AutomationFault) throw error
      checkContext(context)
      throw new AutomationFault('UNAVAILABLE', 'Device operation failed')
    }
  }]))
}

export function harmonyTools(deps: Dependencies): TargetTools {
  function read(operation: (p: Record<string,unknown>,c: DeviceOperationContext) => Promise<unknown>,
    { mutates = false, rawOutput = false, snapshot = false } = {}): TargetOperation {
    return async (params,request,device) => {
      const route = deps.bindRoute(device)
      // A snapshot owns its original endpoint through download and cleanup,
      // even if selection moves to another still-running daemon.
      const lifetime = snapshot ? route.authoritySignal : route.signal
      const context = { ...request, signal: AbortSignal.any([request.signal, lifetime]) }
      function check() {
        if (!sent) context.checkWorkflowTarget?.()
        if (snapshot) route.assertAuthority()
        else route.assertCurrent()
        checkContext(context)
      }
      let sent = false
      const scoped: DeviceOperationContext = { ...context, deviceKey: device.key, wait: operation => waitForRead(context,operation), captureHost: async(args,duration,maxBytes) => {
        check()
        if (!deps.captureHost) throw new AutomationFault('UNSUPPORTED','Log capture unavailable')
        return deps.captureHost(device.key,args,context,duration,maxBytes,route.endpoint)
      }, shell: async command => {
        check()
        sent = true
        const output = await deps.shell(device.key,command,context,route.endpoint)
        check()
        if (!rawOutput && /^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(output)) throw new AutomationFault('UNAVAILABLE', 'Device command returned an error')
        return output
      }, host: async args => {
        check()
        if (!deps.host) throw new AutomationFault('UNSUPPORTED', 'Host operation unavailable')
        sent = true
        const output = await deps.host(device.key,args,context,route.endpoint)
        check()
        return output
      } }
      try {
        check()
        const result = await operation(params,scoped)
        check()
        return result
      } catch (error) {
        if (error instanceof UnconfirmedProcessCleanup) throw error
        let fault = error
        try { checkContext(context) } catch (cancelled) { fault = cancelled }
        if (fault instanceof AutomationFault) {
          if (mutates && sent) throw new AutomationFault(fault.code,fault.message,'unknown',false)
          throw fault
        }
        if ((fault as { code?: string })?.code === 'HDC_COMMAND_TIMEOUT') throw new AutomationFault('TIMEOUT', 'Device query timed out', mutates && sent ? 'unknown' : 'not-started', !mutates)
        throw new AutomationFault(mutates && sent ? 'OUTCOME_UNKNOWN' : 'UNAVAILABLE', 'Device operation failed', mutates && sent ? 'unknown' : 'not-started')
      }
    }
  }
  const handlers: TargetTools = {
    'overview.get': read((_p,c)=>deps.overview(c.deviceKey,c)),
    'apps.list': read(async (p,c) => {
      const names = await deps.appsList(c.deviceKey,p.userOnly !== true,c)
      if (typeof p.matchLabel !== 'string') return names
      if (!Array.isArray(names)) throw new AutomationFault('UNAVAILABLE', 'Invalid application inventory')
      // Each identifier goes into bm dump. Treat the device's inventory as untrusted.
      for (const name of names) validateBundleName(name)
      const label = p.matchLabel.trim().toLowerCase()
      const matches: string[] = []
      for (let index = 0; index < names.length; index += 32) {
        checkContext(c)
        const apps = await deps.appsInfo(c.deviceKey, names.slice(index, index + 32), c)
        for (const app of apps) {
          if (isRecord(app) && typeof app.label === 'string' && app.label.trim().toLowerCase() === label) {
            validateBundleName(app.bundleName)
            matches.push(app.bundleName)
          }
        }
      }
      return matches
    }),
    'apps.info': read(async (p, c) => {
      validateBundleName(p.bundle)
      const [info] = await deps.appsInfo(c.deviceKey, [p.bundle], c)
      if (!info) throw new AutomationFault('UNAVAILABLE', 'Application metadata is unavailable')
      return automationAppInfo(info)
    }),
    'apps.top': read((_p,c)=>deps.appsTop(c.deviceKey,c)),
    'files.list': read((p,c) => listShellDirectory(p, command => c.shell(command), '/data/local/tmp'), { rawOutput: true }),
    'processes.list': read((_p,c)=>deps.processes(c.deviceKey,c)),
  }
  if (deps.writeApp) for (const action of ['start','stop','install','uninstall','clear-data','clear-cache']) {
    handlers[`apps.${action}`] = read(async(p,c) => {
      if (action !== 'install') validateBundleName(p.bundle)
      if (action === 'start' && (typeof p.ability !== 'string' || !/^[a-zA-Z_$][a-zA-Z0-9_.$]{0,254}$/.test(p.ability))) throw new AutomationFault('INVALID_ARGUMENT','Invalid ability name')
      const result = await deps.writeApp!(action,c.deviceKey,p,c)
      return { completed: true, ...(action === 'install' && isRecord(result) && typeof result.cleanupConfirmed === 'boolean' ? { cleanupConfirmed: result.cleanupConfirmed } : {}) }
    }, { mutates: true })
  }
  handlers['shell.run'] = read((p,c)=>runOneShotShell(p.command as string,(p.maxBytes ?? 131072) as number,c,command=>c.shell(command)),{ mutates: true, rawOutput: true })
  if (deps.ports) for (const action of ['list','add','remove'] as const) handlers[`ports.${action}`] = read(async(p,c)=>{
    if (p.direction !== 'forward' && p.direction !== 'reverse') throw new AutomationFault('INVALID_ARGUMENT','Choose forward or reverse')
    const reverse=p.direction==='reverse'
    if (action==='list') return deps.ports!.list(c.deviceKey,reverse,c)
    validatePortNode(p.local,false);validatePortNode(p.remote,true)
    await deps.ports![action](c.deviceKey,p.local,p.remote,reverse,c)
    return {completed:true}
  },{ mutates: action!=='list' })
  if (deps.snapshot) handlers['screen.snapshot'] = read(async (_p, c) =>
    workspaceArtifact('image/jpeg', await deps.snapshot!(c.deviceKey, c)), { snapshot: true })
  if (deps.layout) handlers['layout.dump'] = read(async (p, c) => {
    const bytes = Buffer.from(await deps.layout!(c.deviceKey, c))
    checkContext(c)
    const size = p.withDisplay && deps.displaySize ? await waitForRead(c, () => deps.displaySize!(c.deviceKey)) : {}
    return workspaceArtifact('application/xml', bytes, size)
  })
  if (deps.logs) handlers['logs.capture'] = read(async (p, c) => {
    const { bytes, durationMs, truncated } = await deps.logs!(c.deviceKey, Number(p.durationMs ?? 5000), Number(p.maxBytes ?? 1048576), c)
    return workspaceArtifact('text/plain', bytes, { durationMs, truncated })
  })
  return handlers

}

export function validatePortNode(value: unknown,remote: boolean): asserts value is string {
  if (typeof value !== 'string' || value.length>256) throw new AutomationFault('INVALID_ARGUMENT','Invalid port node')
  if (/^tcp:[0-9]+$/.test(value) && Number(value.slice(4))>=1 && Number(value.slice(4))<=65535) return
  if (/^(localabstract|localreserved|localfilesystem|dev):[a-zA-Z0-9_./:@-]+$/.test(value)) return
  if (remote && /^jdwp:[1-9][0-9]{0,9}$/.test(value)) return
  throw new AutomationFault('INVALID_ARGUMENT','Invalid port node')
}
