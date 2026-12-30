import { setTimeout as delay } from 'node:timers/promises'
import type { TapConnection, TapGuard } from './tapGroup'
import type { TapMirror, TapStatus } from '../../common/automation/tapGroup'
import type { DeviceDiscovery, ITarget, MirrorDisplay } from '../../common/types'
import type { AutomationContext } from '../../common/automation/protocol'
import { pageConnection } from '../../common/automation/pageMap'
import type { PageReader } from './workflowPages'
import { AutomationFault, checkContext, FrameGenerationChanged } from '../../common/automation/protocol'
import { DisplayChangedBeforeInput } from '../lib/devices/media'
import { operationTargets } from './workflowDevices'
import { isWorkflowEmulator } from '../../common/automation/workflowEmulator'
import { AutomationSessions } from './sessions'
import { clientRole, type ClientIdentity } from '../../automation/clientIdentity'
import { mirrorRecording } from './mirrorRecording'
import { orientationOf } from '../../common/automation/recording'
import { FrameLedger } from './frames'
import type { CaptureOptions, FrameMetadata } from './frames'
import { AutomationFrameBridge } from './frameBridge'
import { DeviceInputQueue, executeInput } from './input'
import type { InputAction, InputBackend } from './input'
import type { AutomationWindowHooks } from './windowHooks'
type MirrorSource = Parameters<AutomationWindowHooks>[0]
function currentDisplay(source: MirrorSource, display: MirrorDisplay) {
  return source.target.platform !== 'android' || source.hasPaintedDisplay?.(display) === true
}
interface InputGeometry extends MirrorDisplay {
  touchSize?: TapGuard['touchSize']
  generationId?: number
}
interface ControllerOptions {
  instanceId: string
  ipc: ConstructorParameters<typeof AutomationFrameBridge>[0]
  discover(): Promise<DeviceDiscovery>
  current?(key: string): ITarget | undefined
  open(target: ITarget, gui: boolean): Promise<unknown>
  input?: (target: ITarget, context: AutomationContext) => InputBackend
  perform?: (source: MirrorSource, action: InputAction, geometry: InputGeometry | undefined, context: AutomationContext, checkPresentation: () => void) => Promise<void>
}
export class AutomationController {
  readonly sessions: AutomationSessions
  readonly queue = new DeviceInputQueue()
  private frames = new FrameLedger()
  private bridge: AutomationFrameBridge
  private presentations = new Map<string, symbol>()
  private videoConnections = new Map<string, symbol>()
  private sources = new Map<string, MirrorSource>()
  constructor(private options: ControllerOptions) {
    this.sessions = new AutomationSessions(options.instanceId)
    this.bridge = new AutomationFrameBridge(options.ipc)
  }
  readonly attach: AutomationWindowHooks = source => {
    const { target, window, close } = source
    const contents = source.contents ?? window.webContents
    // A retained automation lease can outlive the GUI and its file dialogs.
    // Moving the view between windows does not release GUI ownership.
    let guiLifetime = new AbortController()
    let restoreMain = source.gui
    const id = this.sessions.register(target, {
      close, cleanupState: source.cleanupState,
      hide: () => {
        // An automation lease keeps the document alive after the GUI closes.
        window.restoreFrame?.(false)
        window.hide()
      },
      show: () => { window.show(); window.focus() },
    }, source.gui)
    this.sources.set(id, source)
    this.videoConnections.set(id, Symbol())
    this.presentations.set(id, Symbol())
    let rendererFailureRevision: number | undefined
    const state = (value: string, origin: 'backend' | 'renderer' | 'navigation' = 'backend') => {
      const fromRenderer = origin !== 'backend'
      // A decoder or Harmony capture may retry its own failure. Late renderer
      // resets must not revive a transport or cleanup failure from the main process.
      if (fromRenderer) {
        const current = this.sessions.get(id)
        if (['error','disconnected','stopping','stopped'].includes(current.state) && current.revision !== rendererFailureRevision) return
      }
      if (value === 'connected') {
        // A recovered transport still needs a fresh renderer presentation.
        // Repeated connected reports must not invalidate healthy observations.
        if (!['error','disconnected'].includes(this.sessions.get(id).state)) return
        value = 'starting'
      }
      if (!['starting','authorizing','waiting','error','disconnected','stopping'].includes(value)) return
      // A decoder reset during rotation may resume. A new connection or document may not.
      if (origin !== 'renderer' || value !== 'starting') this.videoConnections.set(id, Symbol())
      this.presentations.set(id, Symbol())
      this.bridge.invalidate(contents)
      this.frames.invalidate(id)
      if (['error', 'disconnected', 'stopping'].includes(value) || (origin === 'navigation' && this.sessions.get(id).state === 'running')) mirrorRecording.interrupt(target.key)
      this.sessions.setState(id, value as 'starting' | 'authorizing' | 'waiting' | 'error' | 'disconnected' | 'stopping')
      rendererFailureRevision = fromRenderer && (value === 'error' || value === 'disconnected')
        ? this.sessions.get(id).revision : undefined
      // A decoder reset retires references while the same native backend
      // still owes an Android touch release or an in-flight WDA response.
      if (origin === 'renderer' && value === 'starting' &&
          (target.platform === 'android' || (target.platform === 'ios' && target.transport === 'usb'))) return
      this.queue.discard(target.key)
    }
    const unregister = this.bridge.register(contents, report => {
      if (report.state === 'presented') {
        if (['error','disconnected','stopping','stopped'].includes(this.sessions.get(id).state)) return
        // The renderer acknowledges a draw first. The backend may reject
        // that acknowledgement if this decoder has already been replaced.
        if (!currentDisplay(source, report.metadata)) return
        this.frames.observe(id, report.metadata)
        this.sessions.setState(id, 'running')
      } else state(report.state, 'renderer')
    })
    const crash = () => {
      state('error')
      void Promise.resolve().then(() => this.sessions.terminate(id)).catch(() => {})
    }
    const navigation = (details: { isMainFrame: boolean; isSameDocument: boolean }) => { if (details.isMainFrame && !details.isSameDocument) state('starting', 'navigation') }
    contents.on('render-process-gone', crash)
    contents.on('did-start-navigation', navigation)
    const presentation = () => this.sessions.get(id).state === 'running' ? this.presentations.get(id) : undefined
    return {
      state, presentation,
      get guiSignal() { return guiLifetime.signal },
      hasGui: () => this.sessions.hasGui(id),
      inUse: () => this.sessions.inUse(id),
      closeBackend: () => this.sessions.terminate(id),
      guiOpened: (show = true) => {
        this.sessions.claimGui(id, show)
        if (guiLifetime.signal.aborted) guiLifetime = new AbortController()
        restoreMain = true
      },
      closeRequested: () => {
        mirrorRecording.interrupt(target.key)
        const gui = this.sessions.hasGui(id)
        const retained = this.sessions.releaseGui(id)
        guiLifetime.abort()
        restoreMain = gui && !retained
        return retained
      },
      closed: () => {
        guiLifetime.abort()
        mirrorRecording.interrupt(target.key)
        contents.removeListener('render-process-gone', crash)
        contents.removeListener('did-start-navigation', navigation)
        unregister(); this.frames.invalidate(id); this.queue.discard(target.key)
        this.videoConnections.delete(id)
        this.presentations.delete(id); this.sources.delete(id); this.sessions.closed(id)
        return restoreMain
      },
      // Startup, reconnect and decoder fallback share the device queue.
      // Only a user's gesture or explicit switch should interrupt a workflow.
      automaticVideo: operation => this.queue.gui(target.key, undefined, operation),
      input: (phase, operation) => {
        // A decoder reset can retire the canvas without changing the codec
        // or dimensions. Carry its identity through both device queues.
        const submitted = presentation()
        return this.gui(target.key, phase, () => operation(() => {
          if (!submitted || submitted !== this.presentations.get(id))
            throw new DisplayChangedBeforeInput('Frame presentation changed before input')
        }))
      },
    }
  }
  private perform(source: MirrorSource, action: InputAction,
    geometry: InputGeometry | undefined, context: AutomationContext, checkPresentation: () => void) {
    return this.options.perform ? this.options.perform(source, action, geometry, context, checkPresentation) :
      executeInput(action, geometry, this.options.input!(source.target, context), context, checkPresentation)
  }
  gui<T>(key: string, phase: 'down' | 'move' | 'up' | undefined, operation: () => Promise<T>) {
    // A user's attempt to take over must stop queued actions even if the
    // current gesture still has to finish before GUI input can be accepted.
    this.sessions.manualInput(key)
    return this.queue.gui(key, phase, operation)
  }
  private workflowCheck(key: string) {
    const target = this.sessions.workflowTarget(key)
    const id = this.sessions.forDevice(key)
    if (!target || !id) return
    return (targets?: unknown) => {
      target.check([this.source(id).target])
      if (this.options.current) target.check([this.options.current(key)])
      if (targets !== undefined) target.check(targets)
    }
  }
  async launchApp<T>(key: string, context: AutomationContext, launch: (c: AutomationContext) => Promise<T>) {
    // App launches use a device key, so they need the workflow lease's
    // cancellation signal even though the request has no session parameter.
    const input = this.sessions.assertInputOwner(key, context)
    mirrorRecording.invalidate(key)
    const signal = input ? AbortSignal.any([context.signal, input]) : context.signal
    const checkWorkflowTarget = this.workflowCheck(key)
    return this.queue.automatic(key, { ...context, signal, checkWorkflowTarget }, current => {
      checkWorkflowTarget?.()
      return launch(current)
    })
  }
  async start(deviceKey: string, context: AutomationContext, existingOnly = false) {
    checkContext(context)
    const found = await this.options.discover()
    const device = operationTargets(found, deviceKey, 'sessions.start', context).find(item => item.key === deviceKey)
    if (!device) throw new AutomationFault(found.errors.length ? 'UNAVAILABLE' : 'NOT_FOUND', 'Device not found')
    if (device.state === 'offline' || (device.platform === 'harmony' && device.state !== 'ready') ||
      (device.platform === 'android' && device.state && device.state !== 'ready')) throw new AutomationFault('UNAVAILABLE', 'Device is not ready or needs authorization')
    if (device.platform === 'ios' && device.transport !== 'usb') throw new AutomationFault('UNSUPPORTED', 'iOS requires USB')
    if (clientRole(context) === 'workflow' &&
        (this.queue.busy(device.key) || mirrorRecording.status?.device === device.key))
      throw new AutomationFault('BUSY', 'Recording or manual input is active')
    if (existingOnly) {
      const id = this.sessions.forDevice(device.key)
      if (!id || this.sessions.get(id).state !== 'running')
        throw new AutomationFault('UNAVAILABLE', 'An active mirror is required')
      // A workflow link may borrow an owned WDA session. Never pass the
      // provisioning/open callback if the existing mirror disappears.
      return this.sessions.start(device, context, async () => {
        throw new AutomationFault('UNAVAILABLE', 'The selected mirror closed')
      })
    }
    return this.sessions.start(device, context, () => this.options.open(device, false))
  }
  private source(id: string) {
    const info = this.sessions.get(id), source = this.sources.get(id)
    if (!source || source.window.isDestroyed() || ['error','disconnected','stopping','stopped'].includes(info.state)) throw new AutomationFault('UNAVAILABLE', 'Session is not available')
    return source
  }
  claimTap(mirror: TapMirror, client: ClientIdentity, bind: (target: ITarget) => {
    current(): boolean
    read(c: AutomationContext): Promise<unknown>
  }): TapConnection | TapStatus {
    const { key } = mirror
    const id = this.sessions.forDevice(key)
    if (!id || !this.sessions.hasGui(id) || this.sessions.get(id).state !== 'running') return 'disconnected'
    const source = this.source(id)
    const { target } = source
    const { platform } = target
    if (source.mirrorId !== mirror.id || !platform || (platform === 'ios' && (target.transport !== 'usb' || !Number.isSafeInteger(target.connectionGeneration))))
      return 'disconnected'
    if (this.queue.busy(key) || mirrorRecording.status?.device === key) return 'busy'
    const presentation = this.presentations.get(id)
    const display = this.frames.display(id)
    const input = source.inputRevision?.()
    if (!display || !currentDisplay(source, display) || (platform === 'ios' && !input)) return 'unavailable'
    const generationId = target.connectionGeneration
    const route = bind({ ...target })
    if (!route.current()) return 'disconnected'
    const lease = this.sessions.claimTap(id, client)
    if (!lease) return 'busy'
    const context = (c: AutomationContext) => ({ ...c, signal: AbortSignal.any([c.signal, lease.signal]) })
    return {
      platform,
      invalid: () => {
        if (target.connectionGeneration !== generationId || this.sessions.forDevice(key) !== id || !this.sessions.hasGui(id) || source.window.isDestroyed() ||
            this.sessions.get(id).state !== 'running' || !route.current()) return 'disconnected'
        if (lease.signal.aborted) return 'taken'
        if (this.presentations.get(id) !== presentation || this.frames.displayRevision(id) !== display.revision ||
            !currentDisplay(source, display) || source.inputRevision?.() !== input) return 'geometry'
      },
      layout: c => route.read(context(c)),
      capture: async c => {
        const { metadata, png } = await this.checkpoint(id, context(c))
        return { frame: this.frames.issue(id, metadata), png }
      },
      tap: (point, frame, c, guard) => this.input(id, { type: 'tap', ...point }, frame.frameId, context(c), guard),
      release: () => {
        const cleanup = { ...client, signal: new AbortController().signal, deadline: Date.now() + 17000 }
        void this.sessions.release(id, lease.leaseId, cleanup).catch(() => {})
      },
    }
  }
  videoColumn(key: string, mirrorId: string, method: 'video' | 'camera' = 'video') {
    const id = this.sessions.forDevice(key)
    if (!id || this.sessions.get(id).state !== 'running') return
    const source = this.sources.get(id)
    if (!source || source.mirrorId !== mirrorId || !this.sessions.hasGui(id)) return
    const contents = source.contents ?? source.window.webContents
    const connection = this.videoConnections.get(id)
    const generation = source.target.connectionGeneration
    const current = () => this.videoConnections.get(id) === connection && this.sources.get(id) === source &&
      this.sessions.forDevice(key) === id && this.sessions.hasGui(id) && !contents.isDestroyed() &&
      source.target.connectionGeneration === generation
    return {
      contents, current,
      read: async (signal: AbortSignal) => {
        if (!current() || this.sessions.get(id).state !== 'running') return null
        const presentation = this.presentations.get(id)
        const { metadata, rgba } = await this.bridge.request(contents, method, {
          clientId: method === 'camera' ? 'desktop-camera' : 'desktop-merged-video', deadline: Date.now() + 500, signal,
        })
        return current() && presentation === this.presentations.get(id) && currentDisplay(source, metadata) ? rgba! : null
      },
    }
  }
  // Comparing a mirror neither acquires a lease nor issues an input reference.
  async compare(key: string, mirrorId: string, context: AutomationContext) {
    const id = this.sessions.forDevice(key)
    if (!id) throw new AutomationFault('NOT_FOUND', 'Mirror closed')
    return this.readFresh(id, context, mirrorId)
  }
  // Pin the presentation before the first hierarchy read. A reset can restore
  // identical dimensions and even restart the renderer's generation counter.
  private workflowDisplay(id: string, context: AutomationContext) {
    const owner = this.sessions.requireLease(id, context.clientId)
    this.sessions.assertInputOwner(owner.deviceKey, context)
    const source = this.source(id)
    const presentation = this.presentations.get(id)
    const checkTarget = this.workflowCheck(owner.deviceKey)
    const currentTarget = () => {
      if (!checkTarget) return false
      try { checkTarget(); return true } catch { return false }
    }
    const connection = source.target.platform === 'android'
      ? source.target.androidAttachment : source.target.connectionGeneration
    const input = source.inputRevision?.()
    const first = this.frames.snapshot(id)
    if (!currentTarget() || typeof connection !== 'number' || !Number.isSafeInteger(connection) ||
        connection < 1 || source.target.ambiguousIdentity ||
        !first || owner.state !== 'running' || !currentDisplay(source, first) ||
        (source.target.platform === 'ios' && !input)) return
    const current = () => !context.signal.aborted && !owner.inputSignal.aborted &&
      this.sources.get(id) === source && !source.window.isDestroyed() &&
      this.sessions.forDevice(owner.deviceKey) === id && this.sessions.get(id).state === 'running' &&
      currentTarget() && this.presentations.get(id) === presentation &&
      this.frames.displayRevision(id) === first.revision && source.inputRevision?.() === input
    return { owner, source, first, current }
  }
  checkpointPin(id: string, context: AutomationContext) {
    const display = this.workflowDisplay(id, context)
    if (!display) return
    const { first, source, current } = display
    return (frame: FrameMetadata) => current() &&
      frame.generation === first.generation && frame.sequence > first.sequence &&
      frame.geometryEpoch === first.geometryEpoch && frame.rotation === first.rotation &&
      frame.width === first.width && frame.height === first.height && currentDisplay(source, frame)
  }
  // Mapping borrows the workflow's existing input lease, including when its
  // mirror is hidden. Never follow a key to a replacement session or lease.
  pageReader(id: string, context: AutomationContext, bind: (target: ITarget) => {
    current(): boolean
    read(operation: 'apps.top' | 'layout.dump', context: AutomationContext): Promise<unknown>
  }): PageReader | undefined {
    if (clientRole(context) !== 'workflow') return
    checkContext(context)
    const display = this.workflowDisplay(id, context)
    if (!display) return
    const { owner, source, first } = display
    const target = { ...source.target }
    const connection = pageConnection([target], owner.deviceKey)
    if (!connection || this.sessions.assertInputOwner(owner.deviceKey, context) !== owner.inputSignal) return
    const route = bind(target)
    let retired = false
    const current = () => {
      if (retired) return false
      try {
        retired = !(Date.now() < context.deadline && display.current() && currentDisplay(source, first) &&
          this.sessions.requireLease(id, context.clientId).inputSignal === owner.inputSignal && route.current())
      } catch { retired = true }
      return !retired
    }
    if (!current()) return
    const request = async (operation: 'apps.top' | 'layout.dump', signal: AbortSignal) => {
      const checkWorkflowTarget = () => {
        if (!current()) throw new AutomationFault('NOT_FOUND', 'Page source changed')
      }
      const scoped = { ...context, signal: AbortSignal.any([context.signal, owner.inputSignal, signal]), checkWorkflowTarget }
      try {
        checkContext(scoped)
        checkWorkflowTarget()
        const result = await route.read(operation, scoped)
        checkContext(scoped)
        checkWorkflowTarget()
        return result
      } catch (error) {
        // An adapter can detect removal before the next inventory update.
        retired = true
        throw error
      }
    }
    return { platform: target.platform, connection, current,
      top: signal => request('apps.top', signal), read: signal => request('layout.dump', signal) }
  }
  checkpoint(id: string, context: AutomationContext) {
    const owner = this.sessions.requireLease(id, context.clientId)
    this.sessions.assertInputOwner(owner.deviceKey, context)
    return this.readFresh(id, { ...context, signal: AbortSignal.any([context.signal, owner.inputSignal]) })
  }
  private async readFresh(id: string, context: AutomationContext, mirrorId?: string) {
    const epoch = this.presentations.get(id)
    const current = () => {
      checkContext(context)
      const source = this.sources.get(id)
      if (mirrorId === undefined && source && this.presentations.get(id) !== epoch &&
          ['running', 'starting'].includes(this.sessions.get(id).state)) throw new FrameGenerationChanged()
      if (!source || source.window.isDestroyed() ||
          (mirrorId !== undefined && (source.mirrorId !== mirrorId || !this.sessions.hasGui(id))) ||
          this.sessions.get(id).state !== 'running' ||
          this.presentations.get(id) !== epoch)
        throw new AutomationFault('NOT_FOUND', 'Mirror changed')
      return source.contents ?? source.window.webContents
    }
    const read = async (method: 'metadata' | 'capture') => {
      try { return await this.bridge.request(current(), method, context, true) }
      finally { current() }
    }
    const start = Date.now()
    const first = (await read('metadata')).metadata
    // Poll metadata only. A stationary stream may keep presenting the same
    // old canvas and should not spend the timeout repeatedly encoding it.
    while (true) {
      current()
      try { await delay(Math.min(75, context.deadline - Date.now()), undefined, { signal: context.signal }) }
      catch { checkContext(context) }
      const { metadata: next } = await read('metadata')
      if (next.generation !== first.generation) throw new FrameGenerationChanged()
      if (next.sequence <= first.sequence || next.capturedAt < start) continue
      const { metadata, png } = await read('capture')
      const now = Date.now()
      if (metadata.generation !== first.generation) throw new FrameGenerationChanged()
      if (!currentDisplay(this.source(id), metadata) || metadata.sequence < next.sequence ||
          metadata.capturedAt < start || metadata.capturedAt > now || now - metadata.capturedAt > 2000)
        throw new AutomationFault('UNAVAILABLE', 'No fresh frame')
      return { metadata, png: png! }
    }
  }
  private paintedMirror(key: string) {
    const id = this.sessions.forDevice(key)
    if (!id || !this.sessions.canRecord(key)) return
    const source = this.sources.get(id)
    const display = this.frames.display(id)
    if (!source || source.window.isDestroyed() || !display ||
        this.sessions.get(id).state !== 'running' || !currentDisplay(source, display)) return
    return { source, display, id }
  }
  // Only consult the existing GUI frame ledger. Never open or capture a device.
  mirrorOrientation(key: string) {
    const mirror = this.paintedMirror(key)
    if (mirror) return orientationOf(mirror.display.width, mirror.display.height)
  }
  // Pin the running GUI document, transport and painted geometry. A reconnect
  // or a rotation that returns to the original dimensions still changes identity.
  recordingDisplay(key: string) {
    const mirror = this.paintedMirror(key)
    if (!mirror || this.queue.busy(key)) return
    const { source, display, id } = mirror
    const presentation = this.presentations.get(id)
    if (source.target.platform !== 'harmony' && source.target.platform !== 'android') return
    return {
      target: source.target,
      width: display.width, height: display.height, rotation: display.rotation, geometryEpoch: display.geometryEpoch,
      current: () => this.sessions.forDevice(key) === id && this.sessions.canRecord(key) &&
        this.sessions.get(id).state === 'running' && !source.window.isDestroyed() &&
        this.presentations.get(id) === presentation && this.frames.displayRevision(id) === display.revision &&
        currentDisplay(source, display),
    }
  }
  async capture(id: string, options: CaptureOptions, context: AutomationContext) {
    const target = this.sources.get(id)?.target
    const emulator = isWorkflowEmulator(target) && target
    const verify = () => {
      if (!emulator) return
      this.sessions.requireLease(id, context.clientId)
      this.sessions.assertInputOwner(emulator.key, context)
      this.workflowCheck(emulator.key)?.()
    }
    while (true) {
      verify()
      checkContext(context)
      const presentation = this.presentations.get(id)
      try {
        const source = this.source(id)
        const display = this.frames.display(id)
        if (this.sessions.get(id).state !== 'running' || !display || !currentDisplay(source, display))
          throw new AutomationFault('UNAVAILABLE', 'Waiting for a new presentation')
        const result = await this.bridge.request(source.contents ?? source.window.webContents, 'capture', context)
        checkContext(context)
        if (this.presentations.get(id) !== presentation) continue
        if (!currentDisplay(source, result.metadata)) throw new AutomationFault('UNAVAILABLE', 'Waiting for a current frame')
        verify()
        const frame = this.frames.issue(id, result.metadata, options)
        return { frame, bytes: result.png! }
      } catch (error) {
        if (!(error instanceof AutomationFault) || error.code !== 'UNAVAILABLE') throw error
        this.source(id)
      }
      try { await delay(Math.max(1, Math.min(50, context.deadline - Date.now())), undefined, { signal: context.signal }) }
      catch { checkContext(context) }
    }
  }
  async input(id: string, action: InputAction, frameId: string | undefined, context: AutomationContext, guard?: TapGuard) {
    const info = this.sessions.requireLease(id, context.clientId)
    this.sessions.assertInputOwner(info.deviceKey, context)
    const checkTarget = this.workflowCheck(info.deviceKey)
    mirrorRecording.invalidate(info.deviceKey, action.type === 'text' ? action.text : undefined)
    const source = this.source(id)
    if (info.state !== 'running') throw new AutomationFault('UNAVAILABLE', 'Session has not presented a frame')
    // This signal belongs to the original lease even if the same client starts again.
    const signal = AbortSignal.any([context.signal, info.inputSignal])
    const presentation = this.presentations.get(id)
    // PNG rotation can publish new geometry without an intervening reset.
    const display = this.frames.display(id)
    if (!display || !currentDisplay(source, display)) throw new AutomationFault('UNAVAILABLE', 'Waiting for a current frame')
    // A mixed PNG is never published. The backend may have seen a turn
    // and returned to the original orientation while this input was queued.
    const revision = source.inputRevision?.()
    return this.queue.automatic(info.deviceKey, { ...context, signal }, async current => {
      this.source(id)
      const checkPresentation = () => {
        checkContext(current)
        checkTarget?.()
        guard?.check()
        if (presentation !== this.presentations.get(id) || display.revision !== this.frames.displayRevision(id) ||
          !currentDisplay(source, display) ||
          (source.inputRevision && (!revision || revision !== source.inputRevision())))
          throw new AutomationFault('UNAVAILABLE', 'Frame presentation changed before input')
      }
      checkPresentation()
      const latest = await this.bridge.request(source.contents ?? source.window.webContents, guard ? 'capture' : 'metadata', current)
      checkPresentation()
      this.frames.observe(id, latest.metadata)
      checkPresentation()
      const reference = ['tap','swipe','scroll'].includes(action.type) ? this.frames.geometry(id, frameId || '') : undefined
      const geometry = reference ?? (source.target.platform === 'android' ? latest.metadata : undefined)
      if (guard && geometry) {
        guard.check(latest.png!)
        Object.assign(geometry, { touchSize: guard.touchSize, generationId: source.target.connectionGeneration })
      }
      if (reference && !reference.stale) current.reportActivityFrame?.()
      await this.perform(source, action, geometry, current, () => {
        checkPresentation()
        guard?.dispatch()
      })
      try {
        // Only retry observation. The action has already been dispatched.
        while (true) {
          const epoch = this.presentations.get(id)
          await this.sessions.wait(id, 'running', current)
          if (epoch !== this.presentations.get(id)) continue
          try {
            const after = await this.bridge.request(source.contents ?? source.window.webContents, 'metadata', current)
            checkContext(current)
            if (epoch !== this.presentations.get(id)) continue
            if (currentDisplay(source, after.metadata)) return { observationToken: this.frames.barrier(id, after.metadata) }
            await delay(Math.min(50, current.deadline - Date.now()), undefined, { signal: current.signal })
          } catch (error) {
            if (epoch === this.presentations.get(id)) throw error
          }
        }
      } catch { throw new AutomationFault('OUTCOME_UNKNOWN', 'Input completed but its observation barrier could not be established', 'unknown') }
    })
  }
}
