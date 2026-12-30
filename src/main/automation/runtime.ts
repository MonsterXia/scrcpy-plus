import { waitForRead } from './adapters/waitForRead'
import * as ports from '../lib/hdc/port'
import { captureHilog } from '../lib/hdc/hilog'
import { dumpWindowHierarchy, getDisplaySize } from '../lib/hdc/uitest'
import { runHostCommand, captureHostOutput } from '../lib/hdc/hostCommand'
import { withInstallationSource } from './adapters/installSource'
import { androidTools } from './adapters/androidTools'
import { createIosTools } from './adapters/iosTools'
import { harmonyWebTools } from './adapters/webTools'
import { createUsbPorts } from './adapters/usbPorts'
import { createDeviceToolHandlers, harmonyTools } from './adapters/harmonyTools'
import type { RecordingSource } from './recordingLayout'
import type { PageReaderFactory } from './workflowPages'
import { pageConnection } from '../../common/automation/pageMap'
import { automationShell, captureDeviceJpeg, getHarmonyOverview } from '../lib/hdc'
import { bindHdcRoute, getProcesses } from '../lib/hdc/base'
import { getBundles, getBundleInfos, getTopBundle, startBundle, stopBundle, installBundle, uninstallBundle, cleanBundleData, cleanBundleCache } from '../lib/hdc/bundle'
import { TapGroup } from './tapGroup'
import { isCurrentIos } from '../lib/devices/ios-usbmux'
import { getMergedMirrorWindow, pinMergedTile } from '../window/mergedMirrors'
import { captureMergedWindow } from './mergedCapture'
import { currentMirrorLayout, focusWorkspaceMirror, setWorkspaceLayout } from '../window/main'
import type { MirrorLayout } from '../../common/types'
import { registerSessionOperations } from './sessionOperations'
import { registerWorkflowLinks } from './workflowLinks'
import { ipcMain } from 'electron'
import { AutomationController } from './controller'
import { AutomationFault, checkContext } from '../../common/automation/protocol'
import type { AutomationContext } from '../../common/automation/protocol'
import type { InputAction } from './input'
import { executeInput, UnsafeInputFault } from './input'
import { trackAutomation } from './phoneClients'
import { clientRole } from '../../automation/clientIdentity'
import { createAutomationService } from './service'
import { nativeMirrors } from '../window/nativeMirror'
import * as screencast from '../window/screencast'
import { getDevices, getCurrentDevice, getCurrentAutomationDevice, getAutomationDevices } from '../lib/devices'
import { withTrustedCaptureInput, setCaptureInputGate } from '../lib/hdc/captureSessions'
import { captureInputEndpoint } from '../lib/hdc/uitest'
import { sendScreencastInput, sendScreencastSystemKey } from '../lib/hdc/screencastInput'
import { androidInput } from './adapters/android'
import { harmonyInput } from './adapters/harmony'
const systemKeys: Record<string, number> = { home: 1, back: 2, power: 18, 'volume-up': 16, 'volume-down': 17 }
const typingKeys: Record<string, number> = { enter: 2054, backspace: 2055, tab: 2049, up: 2012, down: 2013, left: 2014, right: 2015 }
export function createAutomationRuntime(instanceId: string, version: string) {
  const controller = new AutomationController({ instanceId, ipc: ipcMain, discover: getAutomationDevices, current: getCurrentAutomationDevice,
    open: async (target,gui) => target.platform === 'harmony' ? screencast.showWin(target,gui) : nativeMirrors.start(target,gui),
    perform: async (source,action,geometry,context,checkPresentation) => {
      if (source.target.platform === 'android') {
        const send = nativeMirrors.inputBackend(source.target.key, geometry)
        return executeInput(action, geometry, androidInput(send, clientRole(context) !== 'persistent'), context, checkPresentation)
      }
      if (source.target.platform === 'ios' && source.target.transport === 'usb') {
        checkContext(context)
        try { await nativeMirrors.iosInput(source.target.key, action, geometry, context.signal, checkPresentation) }
        catch (error) {
          if (error instanceof AutomationFault) throw error
          checkContext(context)
          throw new AutomationFault('INVALID_ARGUMENT', error instanceof Error ? error.message : 'iOS input rejected', 'not-started')
        }
        try { checkContext(context) } catch { throw new UnsafeInputFault() }
        return
      }
      if (source.target.platform !== 'harmony') throw new AutomationFault('UNSUPPORTED', 'Input is not supported on this platform')
      return withTrustedCaptureInput(source.contents ?? source.window.webContents,source.target.key,async (key,signal,lease) => {
        const current: AutomationContext = { ...context, signal: AbortSignal.any([context.signal,signal]) }
        checkContext(current)
        const size = await waitForRead(current, () => lease.driver.getDisplaySize())
        if (geometry?.touchSize && (size.width !== geometry.touchSize.width || size.height !== geometry.touchSize.height))
          throw new AutomationFault('UNAVAILABLE', 'Touch resolution changed')
        const endpoint = captureInputEndpoint()
        const backend = harmonyInput(lease,size,{
          size: () => waitForRead(current, () => lease.driver.getDisplaySize()),
          text: (text,signal,onDispatch) => sendScreencastInput(key,{type:'text',text},endpoint,signal,onDispatch),
          key: (name,signal,onDispatch) => systemKeys[name]
            ? sendScreencastSystemKey(key,systemKeys[name],endpoint,signal,onDispatch)
            : sendScreencastInput(key,{type:'keys',keys:[typingKeys[name]]},endpoint,signal,onDispatch),
        },geometry)
        // Harmony wheel deltas are emulated by a 250 ms finger swipe, clamped
        // within the selected screenshot. Positive deltas move the finger right/down.
        const translated: InputAction = action.type === 'scroll' && geometry ? {
          type:'swipe',x:action.x,y:action.y,
          toX:Math.max(0,Math.min(geometry.width-1,action.x+action.dx*geometry.width/2)),
          toY:Math.max(0,Math.min(geometry.height-1,action.y+action.dy*geometry.height/2)),durationMs:250,
        } : action
        await executeInput(translated,geometry,backend,current,checkPresentation)
      })
    },
  })
  nativeMirrors.setAutomationHooks(controller.attach)
  screencast.setAutomationHooks(controller.attach)
  setCaptureInputGate((key,phase,operation) => controller.gui(key,phase,operation),
    key => controller.sessions.manualInput(key))
  const service = createAutomationService({ instanceId,version,discover:getAutomationDevices,
    running: key => controller.sessions.list().some(session => session.deviceKey === key && session.state === 'running') })
  registerSessionOperations(service, controller)
  registerWorkflowLinks(service, controller, getDevices, getCurrentDevice)
  service.register('mirrors.capture', (_params, context) => captureMergedWindow(getMergedMirrorWindow, context))
  service.register('mirrors.layout', async () => ({ layout: currentMirrorLayout() }))
  service.register('mirrors.arrange', async params => {
    if (!controller.sessions.workspaceList().some(session => !['stopped', 'stopping'].includes(session.state)))
      throw new AutomationFault('UNAVAILABLE', 'No active mirror windows')
    setWorkspaceLayout({ layout: params.layout as MirrorLayout })
    return { layout: currentMirrorLayout() }
  })
  service.register('mirrors.focus', async params => {
    const device = params.device as string
    if (!controller.sessions.workspaceList().some(session => session.deviceKey === device && !['stopped', 'stopping'].includes(session.state)))
      throw new AutomationFault('NOT_FOUND', 'No active mirror for this device')
    await focusWorkspaceMirror(device)
    return { completed: true }
  })
  const usbPorts = createUsbPorts()
  const iosWorkspace = createIosTools()
  const dependencies: Parameters<typeof createDeviceToolHandlers>[0] = {
    bindRoute(target) {
      if (!Number.isSafeInteger(target.connectionGeneration)) throw new AutomationFault('UNAVAILABLE', 'Device connection is unavailable')
      return bindHdcRoute(target.key, target.connectionGeneration)
    },
    snapshot: captureDeviceJpeg, layout: dumpWindowHierarchy, displaySize: getDisplaySize, logs: captureHilog, captureHost: (key,args,c,d,m,endpoint) => captureHostOutput(endpoint,key,args,c,d,m), ports: {
    list: (key,reverse,c) => reverse ? ports.listReverses(key,c) : ports.listForwards(key,c),
    add: (key,local,remote,reverse,c) => reverse ? ports.reverse(key,remote,local,c) : ports.forward(key,local,remote,c),
    remove: (key,local,remote,reverse,c) => reverse ? ports.removeReverse(key,remote,local,c) : ports.removeForward(key,local,remote,c),
  }, discover: getAutomationDevices, shell: automationShell, host: (key,args,context,endpoint) => runHostCommand(endpoint,key,args,context), writeApp: async(action,key,p,context) => {
    switch(action) {
      case 'start': return startBundle(key,p.bundle as string,p.ability as string,context)
      case 'stop': return stopBundle(key,p.bundle as string,context)
      case 'clear-data': return cleanBundleData(key,p.bundle as string,context)
      case 'clear-cache': return cleanBundleCache(key,p.bundle as string,context)
      case 'uninstall': return uninstallBundle(key,p.bundle as string,context)
      case 'install': return withInstallationSource(p.path as string,context,file=>installBundle(key,file,context))
      default: throw new AutomationFault('UNSUPPORTED','Unknown application operation')
    }
  }, overview: getHarmonyOverview, appsList: getBundles, appsInfo: getBundleInfos, appsTop: getTopBundle, processes: getProcesses }
  const tools = createDeviceToolHandlers(dependencies,
    { ...androidTools, ...usbPorts.tools }, { ...iosWorkspace.tools, ...usbPorts.tools }, harmonyWebTools)
  for (const [name, handler] of Object.entries(tools)) {
    if (name !== 'apps.start') service.register(name, handler)
    else service.register(name, (params, context) =>
      controller.launchApp(params.device as string, context, current => handler(params, current)))
  }
  // Use the existing mirror's target, never discover or open a new device while
  // recording. These read-only requests do not enter the manual input queue.
  const harmony = harmonyTools(dependencies)
  function recordingSource(key: string, forPages = false): RecordingSource | undefined {
    const display = controller.recordingDisplay(key)
    if (!display) return
    const { target: original, current, ...geometry } = display
    const target = { ...original }
    const { platform } = target
    if (platform !== 'android' && platform !== 'harmony') return
    const route = platform === 'harmony' ? dependencies.bindRoute(target) : undefined
    const handlers = platform === 'android' ? androidTools : harmony
    const connection = forPages ? pageConnection([target], key) : undefined
    return {
      ...geometry, platform, connection,
      // Only an opt-in page capture consults the attachment token. Ordinary
      // recording continues to use the mirror's own validity checks.
      current: () => !route?.signal.aborted && current() && (!forPages ||
        (!!connection && connection === pageConnection([original], key) &&
          connection === pageConnection([getCurrentDevice(key)], key))),
      top: signal => handlers['apps.top']({ device: key },
        { signal, clientId: 'desktop-recording', deadline: Date.now() + 3500 }, target),
      read: signal => handlers['layout.dump']({ device: key, withDisplay: true },
        { signal, clientId: 'desktop-recording', deadline: Date.now() + 3500 }, target),
    }
  }
  const pageReader: PageReaderFactory = (session, context) => controller.pageReader(session, context, target => {
    const { key, platform } = target
    const route = platform === 'harmony' ? dependencies.bindRoute(target) : undefined
    // Local handlers take the original physical target. The public tool
    // dispatcher would discover the device again by key between reads.
    const handlers = platform === 'android' ? androidTools : platform === 'ios' ? iosWorkspace.tools : harmony
    return {
      current() {
        route?.assertCurrent()
        return !route?.signal.aborted
      },
      async read(operation, scoped) {
        if (platform === 'ios' && !await isCurrentIos(key, target.connectionGeneration!))
          throw new AutomationFault('NOT_FOUND', 'USB device changed')
        checkContext(scoped)
        scoped.checkWorkflowTarget?.()
        const params = operation === 'apps.top' ? { device: key } : { device: key, withDisplay: true }
        const result = await handlers[operation](params, scoped, target)
        if (platform === 'ios') {
          checkContext(scoped)
          scoped.checkWorkflowTarget?.()
          if (!await isCurrentIos(key, target.connectionGeneration!))
            throw new AutomationFault('NOT_FOUND', 'USB device changed')
        }
        return result
      },
    }
  })
  const taps: TapGroup = new TapGroup((mirror, client) => {
    const currentTile = pinMergedTile(mirror.key)
    if (!currentTile) return 'disconnected'
    return controller.claimTap(mirror, client, target => {
      const route = target.platform === 'harmony' ? dependencies.bindRoute(target) : undefined
      const handlers = target.platform === 'android' ? androidTools :
        target.platform === 'ios' ? iosWorkspace.tools : harmony
      return {
        current: () => {
          try { route?.assertCurrent() } catch { return false }
          return currentTile()
        },
        read: async context => {
          if (target.platform === 'ios' && !await isCurrentIos(target.key, target.connectionGeneration!))
            throw new AutomationFault('NOT_FOUND', 'USB device changed')
          checkContext(context)
          return handlers['layout.dump']({ device: target.key, withDisplay: true }, context, target)
        },
      }
    })
  })
  return { ...service, ...trackAutomation(service.dispatch, controller.sessions), controller, usbPorts, iosWorkspace, recordingSource, pageReader, taps }
}
