import { isWorkflowEmulator, selectWorkflowEmulator } from '../../common/automation/workflowEmulator'
import { temporaryAndroidKey } from '../lib/devices/androidTarget'
import { iosSetup, inspectContendedIos, offerStalledIos, prepareManagedIos, recoverManagedIos, setIosProvisioningBusy } from '../lib/ios-provisioning'
import { waitForSetup } from '../lib/ios-provisioning/manager'
import { WdaAllocationUnknown } from '../lib/devices/ios-ownership'
import type { IosWdaPanel, IosWdaSnapshot } from 'common/iosWdaTools'
import type { LinkRequest } from 'common/appLinks'
import type { IosSetupAction, IosSetupState } from 'common/iosProvisioning'
import { mirrorRecording } from '../automation/mirrorRecording'
import { reportActions } from '../automation/reportActions'
import type { AutomationWindowHooks, AutomationWindowObserver } from '../automation/windowHooks'
import { AndroidAudio } from '../lib/devices/androidAudio'
import { AndroidRecording } from '../lib/devices/androidRecording'
import { clipboard, dialog, ipcMain } from 'electron'
import { pinMergedTile } from './mergedMirrors'
import { SelectionCopy } from './selectionCopy'
import { drainMappedKeys, handleMappedKeys, isMappedTouch, retireMappedKeys, stopMappedKeys } from './mappedKeys'
import { nativeKeyTarget } from './nativeMappedKeys'
import type { MirrorSelectionStatus } from 'common/types'
import { fitNativeMirror } from './screencastBounds'
import { randomUUID } from 'node:crypto'
import type { Adb } from '@yume-chan/adb'
import type { MirrorDraws } from 'common/androidPerformance'
import type { ReportSource } from './problemReport'
import { createMirrorTarget } from './mirrorTitle'
import { canRememberMirrorPreference, readMirrorPreference, writeMirrorPreference } from './mirrorPreferences'
import type { ITarget, MirrorApkBatchId, MirrorApkInstallResult, MirrorDisplay, MirrorSession, NativeMirrorInfo, NativeMirrorInput } from 'common/types'
import * as windows from 'share/main/lib/window'
import { androidPresets, type AndroidPreset } from 'common/androidQuality'
import { deviceId } from 'common/deviceIdentity'
import { AndroidMirror, AndroidUserChanged } from '../lib/devices/android'
import { IosMirror } from '../lib/devices/ios'
import type { InputAction } from '../automation/input'
import { DisplayChangedBeforeInput, FrameGate } from '../lib/devices/media'
import { closingForUpdate } from '../lib/updateQuit'

const manualSetupCancelled = new Error('cancelled')
const pasteCancelled = new Error('Paste cancelled before dispatch')

interface DisplayProgress {
  painted: boolean
  firstMirror?: {
    generation: number
    presentation?: symbol
    operated?: boolean
    gesture?: { pending: number }
  }
}

interface Session {
  info: MirrorSession
  target: NativeMirrorInfo['target']
  window: windows.MirrorWindow
  contents: Electron.WebContents
  pasteEpoch?: symbol
  selection?: SelectionCopy
  backend?: AndroidMirror | IosMirror
  apkBatches?: Map<MirrorApkBatchId, { backend: AndroidMirror; user: string; current: () => boolean }>
  ready: boolean
  gui: boolean
  androidWait?: {
    expiry: ReturnType<typeof setTimeout>
    candidate?: number
    cleaned: boolean
  }
  automation?: AutomationWindowObserver
  audio?: AndroidAudio
  recording?: AndroidRecording
  gate: FrameGate
  iosDisplay?: DisplayProgress & { revision: symbol; first: number; last: number }
  androidDisplay?: DisplayProgress & MirrorDisplay & { first: number }
  drawRequests: Map<string, (draws?: MirrorDraws) => void>
  firstVideoSequence?: number
  lastVideoSequence?: number
  firstOpen: PromiseWithResolvers<void>
  starting?: Promise<void>
  stopping?: Promise<void>
  initialLoadFailed?: boolean
  existingWdaOnly?: boolean
  usbMissing?: boolean
  reconnectPending?: boolean
  videoRequested?: boolean
  restoreMode?: boolean
  nextIosTarget?: ITarget
  pendingQuality?: AndroidPreset
  hasConnected?: boolean
  recovery?: Promise<void>
  lastRunnerRecovery?: number
  videoRetriesLeft?: number
  nextVideoRetry?: number
  setupCalls: Set<AbortController>
  manualSetup?: AbortController
}
// A failed stop still owns its backend for cleanup. Never revive that window
// from discovery, a late backend event or a queued renderer request.
function inUse(session: Session) {
  return !session.info.cleanupOnly && !session.window.isDestroyed() && session.automation?.inUse?.() !== false
}
function startupIphone(target: ITarget, targets: ITarget[]) {
  return target.platform === 'ios' && target.transport === 'usb' && target.state === 'ready' &&
    !!target.connectionId && Number.isSafeInteger(target.connectionGeneration) && target.connectionGeneration! > 0 &&
    !!deviceId(target, targets)
}
function presentedIosRevision(session: Session) {
  const display = session.iosDisplay
  if (display?.painted && session.backend instanceof IosMirror && session.backend.inputRevision === display.revision)
    return display.revision
}
function firstMirrorProgress(session: Session) {
  const { backend, target, automation } = session
  const display = session.androidDisplay ?? session.iosDisplay
  if (!display?.painted || !backend || session.info.temporaryAndroid || session.info.state !== 'running' ||
      !session.ready || session.usbMissing || session.nextIosTarget || !inUse(session) ||
      session.contents.isDestroyed() || !(automation?.hasGui?.() ?? session.gui)) return
  const generation = target.platform === 'android' ? target.androidAttachment : target.connectionGeneration
  if (!generation || !Number.isSafeInteger(generation) || generation < 1) return
  if (backend instanceof IosMirror) {
    if (!presentedIosRevision(session)) return
  } else if (backend.usbDisconnected || !backend.hasPaintedDisplay(session.androidDisplay)) return
  // Renderer resets can retire a draw without changing the native geometry.
  const presentation = automation?.presentation?.()
  if (automation?.presentation && !presentation) return
  if (display.firstMirror?.generation !== generation || display.firstMirror.presentation !== presentation)
    display.firstMirror = { generation, presentation }
  return display.firstMirror
}
// Capture only the identity of this GUI draw and the outstanding confirmations.
// A failed down or move must not turn a later cleanup release into a first action.
function confirmOperation(session: Session, input?: NativeMirrorInput) {
  const progress = firstMirrorProgress(session)
  if (!progress || progress.operated) return
  if ((input?.type === 'text' && !input.text) || (input?.type === 'scroll' && !input.dx && !input.dy)) return
  const phase = input?.type === 'touch' ? input.action : undefined
  if (phase === 'down') progress.gesture = { pending: 0 }
  const gesture = progress.gesture
  if (phase === 'up' || phase === 'cancel') progress.gesture = undefined
  if (phase && (!gesture || phase === 'cancel')) return
  if (gesture && (phase === 'down' || phase === 'move')) {
    gesture.pending++
    return () => { gesture.pending-- }
  }
  if (phase === 'up' && session.androidDisplay && input?.display?.geometryEpoch !== session.androidDisplay.geometryEpoch) return
  return () => {
    if (phase === 'up' && gesture?.pending) return
    if (firstMirrorProgress(session) === progress) progress.operated = true
  }
}
export function validateNativeInput(input: NativeMirrorInput) {
  if (!input || typeof input !== 'object') throw new Error('Invalid input')
  if (input.display && (![input.display.width, input.display.height].every(n => Number.isInteger(n) && n > 0 && n <= 16384) || ![0,90,180,270].includes(input.display.rotation))) throw new Error('Invalid input display')
  const geometryEpoch = input.display?.geometryEpoch
  if (geometryEpoch !== undefined && (!Number.isSafeInteger(geometryEpoch) || geometryEpoch < 1)) throw new Error('Invalid input display epoch')
  if (input.type === 'text') {
    if (typeof input.text !== 'string' || input.text.length > 16384) throw new Error('Invalid text')
    if (input.paste !== undefined && (input.paste !== true || !input.text || input.text.includes('\0'))) throw new Error('Invalid paste')
    if (input.composition !== undefined && (input.composition !== true || input.paste || !input.text)) throw new Error('Invalid composition')
  } else if (input.type === 'key') {
    if (!Number.isInteger(input.keyCode) || input.keyCode < 0 || input.keyCode > 300) throw new Error('Invalid key')
  } else if (input.type === 'touch' || input.type === 'scroll') {
    if (![input.x, input.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) throw new Error('Invalid position')
    if (input.type === 'touch' && !['down', 'move', 'up', 'cancel'].includes(input.action)) throw new Error('Invalid touch')
    if (input.type === 'scroll' && ![input.dx, input.dy].every(value => Number.isFinite(value) && Math.abs(value) <= 1)) throw new Error('Invalid scroll')
  } else throw new Error('Invalid input type')
}
class NativeMirrors {
  private sessions = new Map<string, Session>()
  private snapshots = new Map<string, { backend: IosMirror; done: Promise<unknown> }>()
  private initialized = false
  private disposed = false
  private automationHooks?: AutomationWindowHooks
  constructor() { setIosProvisioningBusy(udid => this.snapshots.has(`ios:${udid}`) || [...this.sessions.values()].some(s => s.target.connectionId === udid && !!s.backend && !['error','disconnected','stopping'].includes(s.info.state))) }
  setAutomationHooks(hooks: AutomationWindowHooks) { this.automationHooks = hooks }
  private attachAutomation(session: Session) {
    if (!this.automationHooks) return
    // The GUI owns the console row. Only the pinned alias is visible to
    // workflow sessions. Other temporary targets have no automation hook.
    const target = session.info.temporaryAndroid ? selectWorkflowEmulator(session.target) : session.target
    if (!target) return
    const { window: win, contents, gui, info: { id } } = session
    let cleanupFrame: Electron.WebFrameMain | undefined
    const observer: AutomationWindowObserver = this.automationHooks({
      target, mirrorId: id, window: win, contents, gui,
      close: () => session.automation === observer ? this.stop(id) : Promise.resolve(),
      cleanupState: state => {
        if (session.automation !== observer) return
        session.info.cleanupOnly = true
        session.info.state = state
        if (win.isDestroyed() || contents.isDestroyed()) return
        if (session.ready) cleanupFrame = contents.mainFrame
        if (cleanupFrame && cleanupFrame === contents.mainFrame) contents.send('nativeMirrorState', { ...session.info })
      },
      inputRevision: target.platform === 'ios' ? () => presentedIosRevision(session) : undefined,
      hasPaintedDisplay: display => session.backend instanceof AndroidMirror && session.backend.hasPaintedDisplay(display),
    })
    session.automation = observer
  }
  list() {
    return [...this.sessions.values()].map(session => {
      const info = { ...session.info }
      const progress = firstMirrorProgress(session)
      if (progress) info.firstMirror = { phase: progress.operated ? 'operated' : 'painted', generation: progress.generation }
      return info
    })
  }
  getWindows() { return [...this.sessions.values()].filter(s => !s.info.temporaryAndroid && inUse(s)).map(session => session.window) }
  // Only a workspace focus request carries an attachment. Layouts, merged
  // windows and automation see the regular sources exclusively.
  getSources(attachment?: number) { return [...this.sessions.values()].filter(s =>
    inUse(s) && s.info.temporaryAndroid?.attachment === attachment &&
    (!s.info.temporaryAndroid || ['starting', 'authorizing', 'running'].includes(s.info.state)))
    .map(session => ({ window: session.window, platform: session.target.platform, deviceKey: session.info.deviceKey, heading: session.target.mirrorHeading,
      live: () => session.info.state === 'running',
      claimGui: () => session.automation?.guiOpened(false) })) }
  // Query only an existing GUI on the very same ADB transport. A missed reply
  // is a gap, whereas two replies with an unchanged count mean a static image.
  async androidDraws(key: string, adb: Adb, signal: AbortSignal): Promise<MirrorDraws | undefined> {
    const session = [...this.sessions.values()].find(s => s.info.deviceKey === key)
    if (!session?.ready || session.info.temporaryAndroid || !inUse(session) || session.info.state !== 'running' || signal.aborted ||
        session.automation?.hasGui?.() === false || session.firstVideoSequence === undefined ||
        !(session.backend instanceof AndroidMirror)) return
    try { if (session.backend.playbackAdb() !== adb) return } catch { return }
    // The process panel and multi-device monitor can sample one view concurrently.
    const requests = session.drawRequests
    const token = randomUUID()
    return new Promise(resolve => {
      const cancel = () => respond()
      const timer = setTimeout(cancel, 500)
      function respond(draws?: MirrorDraws) {
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        requests.delete(token)
        resolve(draws)
      }
      signal.addEventListener('abort', cancel, { once: true })
      requests.set(token, respond)
      try { session.contents.send('androidDrawRequest', token) }
      catch { cancel() }
    })
  }

  private trackRecovery(session: Session, work: Promise<void>) {
    const recovery = work.catch(() => {}).finally(() => {
      if (session.recovery === recovery) session.recovery = undefined
    })
    session.recovery = recovery
    return recovery
  }
  // Keep the GUI container (including a merged WebContentsView), never its
  // old controller. A slow save or close can only delay this one device.
  private async waitForAndroid(session: Session, backend: AndroidMirror, candidate?: number) {
    const id = session.info.id
    const wait: NonNullable<Session['androidWait']> = {
      cleaned: false, candidate,
      expiry: setTimeout(() => {
        if (session.androidWait === wait) void this.stop(id).catch(() => console.error('USB wait cleanup failed'))
      }, 60_000),
    }
    session.androidWait = wait
    session.androidDisplay = undefined
    session.usbMissing = true
    session.gui = true
    session.pendingQuality = undefined
    session.apkBatches = undefined
    session.firstVideoSequence = session.lastVideoSequence = undefined
    for (const respond of session.drawRequests.values()) respond()
    session.gate.reset(true)
    reportActions.stop(session.contents)
    retireMappedKeys(session.contents)
    session.automation?.closed()
    session.automation = undefined
    this.state(session, 'waiting')
    try {
      // close() fences the old input queue synchronously.
      await Promise.all([backend.close(), session.audio?.stop(true),
        session.recording?.stop('disconnected'), session.starting?.catch(() => {})])
      wait.cleaned = true
    } catch {
      if (session.androidWait === wait) await this.stop(id)
    }
  }
  async reconcileAndroid(id: string, observation: { target?: ITarget; complete: boolean; confirmed: boolean }) {
    const session = this.sessions.get(id)
    if (!session || !inUse(session) || session.info.temporaryAndroid) return
    const old = session.target
    if (old.platform !== 'android') return
    const { target, complete, confirmed } = observation
    const backend = session.backend instanceof AndroidMirror ? session.backend : undefined
    const wait = session.androidWait
    const conflict = target && (target.platform !== 'android' || target.transport !== 'usb' ||
      target.ambiguousIdentity || target.transientIdentity)
    if (!wait) {
      // A failed enumeration revokes automation evidence, not a live stream.
      if (!confirmed) return
      const lost = !target || target.state === 'offline' || target.state === 'unauthorized'
      const newConflict = complete && conflict && !old.ambiguousIdentity && !old.transientIdentity
      if (!lost && !backend?.usbDisconnected && !newConflict) return
      if (closingForUpdate || !session.hasConnected || !(session.automation?.hasGui() ?? session.gui) ||
          old.transport !== 'usb' || !deviceId(old, [old]) || !old.androidAttachment ||
          !old.androidUsbSource || backend?.usbSource !== old.androidUsbSource) return this.stop(id)
    }
    if (conflict || !backend) return this.stop(id)
    const ready = complete && confirmed && target?.state === 'ready' ? target : undefined
    if (ready && (ready.platform !== 'android' || ready.key !== old.key || !deviceId(ready, [ready]) ||
        ready.connectionId !== old.connectionId || ready.androidUsbSource !== old.androidUsbSource ||
        ready.model !== old.model || ready.brand !== old.brand || ready.name !== old.name ||
        !backend.matchesUsbIdentity(ready))) return this.stop(id)
    const candidate = ready?.androidAttachment !== old.androidAttachment ? ready?.androidAttachment : undefined
    if (!wait) return this.waitForAndroid(session, backend, candidate)
    // Two independent complete reads must agree on a new USB lifetime.
    if (!candidate || candidate !== wait.candidate || !wait.cleaned || ready?.platform !== 'android') {
      wait.candidate = candidate
      return
    }
    clearTimeout(wait.expiry)
    session.androidWait = undefined
    session.backend = undefined
    session.usbMissing = false
    session.ready = false
    session.hasConnected = false
    session.target = { ...ready, mirrorTitle: old.mirrorTitle, mirrorHeading: old.mirrorHeading }
    session.info.state = 'starting'
    session.info.quality = { requested: 'default' }
    delete session.info.connectionIssue
    try {
      this.attachAutomation(session)
      await windows.loadPage(session.window, { page: 'native-mirror' })
    } catch {
      if (!session.ready) await this.stop(id)
    }
  }
  private restoreIosMode(session: Session) {
    const target = session.nextIosTarget
    if (!target) return
    session.nextIosTarget = undefined
    session.target.connectionGeneration = target.connectionGeneration
    session.target.ambiguousIdentity = target.ambiguousIdentity
    session.target.transientIdentity = target.transientIdentity
    if (session.restoreMode) session.videoRequested = readMirrorPreference(session.target) !== 'screenshot'
    session.info.preferenceStatus = canRememberMirrorPreference(session.target) ? undefined : 'temporary'
  }
  async reconcileIos(targets: ITarget[]) {
    const devices = new Map(targets.map(target => [target.key, target]))
    await Promise.all([...this.sessions.values()].map(async session => {
      if (session.target.platform !== 'ios' || session.target.transport !== 'usb' || !inUse(session)) return
      const target = devices.get(session.info.deviceKey)
      const state = target?.state
      if (session.existingWdaOnly) {
        const verified = target && startupIphone(target, targets) ? target : undefined
        if (verified && verified.connectionGeneration === session.target.connectionGeneration && !session.usbMissing) return
        // Retire the original USB lifetime permanently. A later verified
        // replacement is available to an explicit retry, never to discovery.
        session.nextIosTarget = verified
      }
      // USB still lists the phone. Its active WDA transport can outlive a
      // failed lockdown metadata read, but do not start a new session yet.
      if (state === 'unavailable' && !session.existingWdaOnly) return
      const missing = state !== 'ready' || !!session.existingWdaOnly
      const removed = missing && !session.usbMissing
      session.usbMissing = missing
      if (removed) {
        for (const call of session.setupCalls) call.abort(Error('cancelled'))
        session.reconnectPending = !session.existingWdaOnly
        this.state(session, 'disconnected'); session.gate.reset()
        const backend = session.backend
        // Stop the transport even if a previous discovery is still enabling video.
        // Its finalizer must not release the reservation for this unplug cleanup.
        return this.trackRecovery(session, Promise.allSettled([session.recovery, backend?.close()]).then(async () => {
          if (!inUse(session)) return
          session.reconnectPending = !session.existingWdaOnly
          if (session.info.state !== 'disconnected') this.state(session, 'disconnected')
          if (session.backend !== backend) await session.backend?.close()
        }))
      }
      if (missing || !target) return
      const replaced = target.connectionGeneration !== session.target.connectionGeneration
      // A new USB lifetime can arrive before the first document opens or while WDA is preparing.
      if (session.nextIosTarget || replaced || !!target.ambiguousIdentity !== !!session.target.ambiguousIdentity ||
        !!target.transientIdentity !== !!session.target.transientIdentity) session.nextIosTarget = target
      if (session.recovery) return session.recovery
      if (session.manualSetup) return
      if (replaced && !session.starting && session.info.state === 'running') {
        session.reconnectPending = true
        this.state(session, 'disconnected')
      }
      if (!session.reconnectPending) {
        const backend = session.backend
        if (!session.starting && session.info.state === 'running' && session.info.videoMode === 'video-error' &&
          session.videoRequested && session.videoRetriesLeft && Date.now() >= (session.nextVideoRetry || 0) && backend instanceof IosMirror) {
          session.videoRetriesLeft--
          return this.trackRecovery(session, this.enableIosVideo(session, backend))
        }
        return
      }
      return this.trackRecovery(session, this.open(session).then(() => {
        if (!session.usbMissing && inUse(session)) session.reconnectPending = false
      }))
    }))
  }
  iosDiagnosticSession(key: string, generation: number) {
    const session = [...this.sessions.values()].find(s => s.target.platform === 'ios' && s.target.key === key)
    if (session && !session.usbMissing && inUse(session) && session.target.connectionGeneration === generation)
      return { ...session.info }
  }
  async start(target: ITarget, gui = true, screenshotsOnly = false, existingWdaOnly = false) {
    if (this.disposed) throw new Error('Mirrors closed')
    if (target.platform !== 'android' && !(target.platform === 'ios' && target.transport === 'usb')) {
      throw new Error('Unsupported mirror transport')
    }
    const workflow = !gui && isWorkflowEmulator(target) ? target : undefined
    if (workflow) target = { ...workflow, key: temporaryAndroidKey(true, workflow.connectionId) }
    const key = target.key
    const temporaryAndroid = target.platform === 'android' && (target.transport === 'network' || target.transport === 'emulator')
    if (temporaryAndroid && ((!gui && !workflow) || target.state !== 'ready' || target.ambiguousIdentity || !target.connectionId ||
        key !== temporaryAndroidKey(target.transport === 'emulator', target.connectionId) || !Number.isSafeInteger(target.androidAttachment) ||
        !target.androidAttachment || target.androidAttachment < 0)) throw Error('Temporary Android connection unavailable')
    const existing = [...this.sessions.values()].find(session => session.info.deviceKey === key)
    const automaticIos = existingWdaOnly && target.platform === 'ios'
    if (automaticIos && (existing || this.snapshots.has(key) || !startupIphone(target, [target])))
      throw Error('iOS startup target unavailable')
    if (existing) {
      if (existing.androidWait) throw Error('Waiting for Android USB')
      if (temporaryAndroid || existing.info.temporaryAndroid) throw Error('Temporary Android mirror already open')
      // Only replace a lost window or a failed initial document. An explicit
      // stop must never turn a rejected start into a delayed new mirror.
      if (existing.stopping && (existing.window.isDestroyed() || existing.initialLoadFailed)) {
        await existing.stopping
        return this.start(target, gui, screenshotsOnly)
      }
      if (!inUse(existing)) throw new Error('Mirror cleanup pending')
      if (gui) {
        existing.gui = true
        if (existing.window.focusMirrorTile) {
          existing.automation?.guiOpened(false)
          await existing.window.focusMirrorTile()
        } else if (existing.automation) existing.automation.guiOpened()
        else existing.window.focus()
      }
      if (existing.ready && ['error', 'disconnected'].includes(existing.info.state)) {
        if (existing.existingWdaOnly && gui) await this.manualIosRetry(existing)
        else await this.open(existing)
      }
      return
    }
    this.init()
    const id = randomUUID()
    // Chromium can withhold VideoDecoder from file pages with web security disabled.
    const win = windows.create({
      name: `native-mirror-${temporaryAndroid ? id : encodeURIComponent(key)}`, mirrorTarget: target, webSecurity: true, detachable: true,
      width: 480, height: 800, minWidth: 320, minHeight: 400,
    })
    const contents = win.mirrorView?.webContents ?? win.webContents
    const session: Session = { info: { id, deviceKey: key, name: target.name,
      brand: target.brand, platform: target.platform, state: 'starting' },
      target: createMirrorTarget(target,
        Array.from(this.sessions.values(), session => session.target.mirrorTitle)),
      window: win, contents, gui, ready: false, firstOpen: Promise.withResolvers<void>(), gate: new FrameGate(), setupCalls: new Set(),
      drawRequests: new Map(),
      existingWdaOnly: automaticIos,
      restoreMode: gui && !screenshotsOnly && !temporaryAndroid,
      nextIosTarget: target.platform === 'ios' ? target : undefined,
      videoRequested: !screenshotsOnly && target.platform === 'ios' && target.transport === 'usb' }
    if (temporaryAndroid) session.info.temporaryAndroid = {
      transport: target.transport === 'emulator' ? 'emulator' : 'network',
      endpoint: target.connectionId!, attachment: target.androidAttachment!,
    }
    else if (!canRememberMirrorPreference(target)) session.info.preferenceStatus = 'temporary'
    contents.on('blur', () => { session.pasteEpoch = Symbol(); session.selection?.cancel() })
    if (target.platform === 'android') session.info.quality = { requested: 'default' }
    if (target.platform === 'android' && !temporaryAndroid) {
      session.audio = new AndroidAudio(state => {
        if (session.ready && !contents.isDestroyed()) contents.send('androidAudioState', state)
      }, (data, sequence) => {
        if (session.ready && !contents.isDestroyed()) contents.send('androidAudioData', data, sequence)
      }, packet => session.recording?.audio(packet))
      session.recording = new AndroidRecording(status => {
        // Waiting unmounts recording controls while the old take drains.
        if (status.phase === 'finished' && (status.reason === 'closed' || session.stopping || session.androidWait ||
          !session.ready || session.automation?.hasGui?.() === false))
          windows.sendTo('main', 'androidRecordingFinished', status)
        if (session.ready && !session.androidWait && !contents.isDestroyed()) contents.send('androidRecordingState', status)
      })
    }
    this.sessions.set(id, session)
    this.attachAutomation(session)
    win.on('close', event => {
      // After dispose() the final app.quit() must be able to close the
      // window even if best-effort backend cleanup reported a failure.
      if (!this.disposed && !closingForUpdate && (session.automation || isMappedTouch(contents))) {
        event.preventDefault()
        void this.stop(id, 'gui').catch(() => {})
        return
      }
      reportActions.stop(contents)
      void session.recording?.stop('closed')
      void session.audio?.stop()
    })
    let navigation = 0
    let pendingUrl: string | undefined
    const closeDocument = () => {
      if (!session.info.cleanupOnly && !session.backend && !session.starting) session.initialLoadFailed = true
      session.ready = false
      void this.stop(id).catch(() => {})
    }
    const startNavigation = (details: Electron.WebContentsDidStartNavigationEventParams) => {
      if (details.isMainFrame && !details.isSameDocument) {
        navigation++
        pendingUrl = details.url
        for (const call of session.setupCalls) call.abort(Error('cancelled'))
        reportActions.stop(contents)
        session.ready = false; session.gate.reset(); session.iosDisplay = session.androidDisplay = undefined
        if (session.backend) closeDocument()
      }
    }
    const navigated = () => { if (inUse(session)) session.ready = true }
    const failed = (_event: Electron.Event, code: number, _description: string, url: string, mainFrame: boolean) => {
      // A replacement navigation aborts its predecessor (ERR_ABORTED).
      if (!mainFrame || code === -3 || (pendingUrl && url && pendingUrl !== url)) return
      closeDocument()
    }
    contents.on('did-start-navigation', startNavigation)
    contents.on('did-navigate', navigated)
    contents.on('did-fail-load', failed)
    contents.on('render-process-gone', closeDocument)
    win.once('closed', () => {
      contents.off('did-start-navigation', startNavigation)
      contents.off('did-navigate', navigated)
      contents.off('did-fail-load', failed)
      contents.off('render-process-gone', closeDocument)
      retireMappedKeys(contents)
      const restoreMain = session.automation?.closed() ?? true
      closeDocument()
      if (restoreMain) windows.getWin('main')?.show()
    })
    try {
      void windows.loadPage(win, { page: 'native-mirror' }).catch(() => {
        // Some failures reject loadURL/loadFile before did-fail-load. A newer
        // navigation owns the window and receives its own load events.
        if (navigation <= 1 && !session.ready) closeDocument()
      })
    } catch (error) {
      await this.stop(id)
      throw error
    }
  }
  private state(session: Session, value: string) {
    if (!inUse(session) || this.sessions.get(session.info.id) !== session) return
    if (['starting', 'disconnected', 'error'].includes(value)) {
      session.apkBatches = undefined
      reportActions.stop(session.contents)
      session.iosDisplay = session.androidDisplay = undefined
      void session.recording?.stop(value === 'starting' ? 'changed' : 'disconnected')
      void session.audio?.stop(true)
    }
    if (['starting', 'disconnected', 'error', 'video-starting', 'screenshot', 'video-error'].includes(value)) {
      for (const respond of session.drawRequests.values()) respond()
      session.firstVideoSequence = undefined
      session.lastVideoSequence = undefined
      session.gate.reset(true)
    }
    if (['screenshot', 'video-starting', 'video', 'video-error'].includes(value)) {
      if (value === 'video-error') session.nextVideoRetry = Date.now() + 5000
      session.info.videoMode = value as MirrorSession['videoMode']
      if (session.ready && !session.window.isDestroyed()) session.contents.send('nativeMirrorState', { ...session.info })
      return
    }
    const quality = session.info.quality
    if (quality) {
      if (value === 'connected') quality.working = quality.requested
      if (value === 'starting') delete quality.failure
      if ((value === 'error' || value === 'disconnected') && !session.info.connectionIssue &&
        quality.requested !== quality.working) quality.failure ??= 'startup'
    }
    if (value === 'connected') session.hasConnected = true
    if (!session.existingWdaOnly && session.hasConnected && session.target.platform === 'ios' && session.target.transport === 'usb' &&
      (value === 'disconnected' || value === 'error')) {
      session.reconnectPending = value !== 'error' || !['ios-wda-busy','ios-wda-stalled'].includes(session.info.connectionIssue || '')
    }
    if (value !== 'error') delete session.info.connectionIssue
    session.automation?.state(value)
    session.info.state = value === 'connected' ? 'running' : value as MirrorSession['state']
    if (session.info.state !== 'running') {
      session.pasteEpoch = Symbol()
      session.selection?.cancel()
      void stopMappedKeys(session.contents)
    }
    if (session.ready && !session.window.isDestroyed()) session.contents.send('nativeMirrorState', { ...session.info })
  }
  private async recoverRunner(session: Session, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!inUse(session) || session.usbMissing || !session.target.connectionId ||
      (session.lastRunnerRecovery && Date.now() - session.lastRunnerRecovery < 60000)) throw Error('WDA recovery unavailable')
    session.lastRunnerRecovery = Date.now()
    await recoverManagedIos(session.target.connectionId, signal)
    signal.throwIfAborted()
  }
  private async enableIosVideo(session: Session, backend: IosMirror) {
    const enable = async () => {
      if (session.backend === backend && session.videoRequested && inUse(session) && !session.usbMissing)
        await backend.setVideo(true)
    }
    try { await (session.automation ? session.automation.automaticVideo(enable) : enable()) }
    catch (error) {
      // video-error is emitted only after cleanup and a fresh screenshot.
      if (session.info.videoMode !== 'video-error') throw error
      if ((error as { code?: string })?.code === 'IOS_VIDEO_GEOMETRY_CHANGED' && session.videoRetriesLeft === undefined) {
        session.videoRetriesLeft = 3
      }
      console.warn('ReplayKit returned to screenshot mode:', error instanceof Error ? error.message : 'unknown')
    }
  }
  private async manualIosRetry(session: Session) {
    if (session.recovery) await session.recovery
    if (!inUse(session) || (session.usbMissing && !session.nextIosTarget)) throw Error('Mirror device unavailable')
    if (session.starting) return session.starting
    session.existingWdaOnly = false
    session.usbMissing = false
    session.reconnectPending = false
    return this.open(session)
  }
  private open(session: Session, preset?: AndroidPreset): Promise<void> {
    if (!inUse(session) || session.usbMissing) return Promise.reject(new Error('Mirror device unavailable'))
    if (session.existingWdaOnly && ['error', 'disconnected'].includes(session.info.state))
      return Promise.reject(new Error('Manual iOS retry required'))
    if (session.manualSetup) return Promise.reject(new Error('iOS setup in progress'))
    if (session.starting) return session.starting
    if (preset && session.info.quality) {
      session.info.quality.requested = preset
      this.state(session, 'starting')
    } else if (session.backend && !['error', 'disconnected'].includes(session.info.state)) return Promise.resolve()
    session.firstOpen.resolve()
    let backend: AndroidMirror | IosMirror | undefined = session.backend
    session.starting = (async () => {
      if (backend) retireMappedKeys(session.contents)
      if (session.existingWdaOnly) {
        // Only the WDA client's atomic free-session claim is allowed. No
        // provisioning manager, Runner recovery or snapshot takeover here.
        if (session.backend || this.snapshots.has(session.target.key)) throw Error('iOS startup target busy')
      } else if (session.target.platform === 'ios' && session.target.transport === 'usb') {
        const call = new AbortController(); session.setupCalls.add(call)
        try {
          // Keep the mirror window and setup guidance accessible while a previous
          // capture still owns a session. Only open the transport after cleanup.
          if (this.snapshots.has(session.target.key)) await waitForSetup(this.finishSnapshot(session.target.key), call.signal)
          try { await session.backend?.close() }
          catch (error) {
            const owned = session.backend instanceof IosMirror && session.backend.closingSession()
            if (owned && await offerStalledIos(session.target.connectionId!, owned, call.signal)) {
              throw Object.assign(new Error('Previous iPhone session could not be closed'), { code: 'IOS_WDA_STALLED' })
            }
            if (!session.hasConnected) throw error
            await this.recoverRunner(session, call.signal)
            // A replacement Runner must still pass the old backend's ownership checks.
            await session.backend?.close()
          }
          call.signal.throwIfAborted()
          try { await prepareManagedIos(session.target.connectionId!, call.signal) }
          catch (error) {
            if ((error as Error).message !== 'status-unknown') throw error
            await this.recoverRunner(session, call.signal)
            await prepareManagedIos(session.target.connectionId!, call.signal)
          }
          call.signal.throwIfAborted()
        } finally { session.setupCalls.delete(call) }
      } else {
        if (session.audio) await session.audio.stop()
        await session.backend?.close()
      }
      session.gate.reset(true)
      if (!inUse(session) || session.usbMissing) throw new Error('Mirror device unavailable')
      if (session.target.platform === 'ios') this.restoreIosMode(session)
      else if (!preset && !session.pendingQuality && !session.hasConnected && session.restoreMode && session.info.quality) {
        const saved = readMirrorPreference(session.target)
        session.info.quality.requested = saved === 'smooth' || saved === 'detail' ? saved : 'default'
        if (!canRememberMirrorPreference(session.target)) session.info.preferenceStatus = 'temporary'
      }
      const proposed = session.pendingQuality
      let warned = false
      backend = session.target.platform === 'android' ? new AndroidMirror(session.target, session.info.quality?.requested,
        (state, cleanup) => {
          if (session.backend !== backend) return
          // Automation can keep the same control stream through several
          // GUI visits. Suppress repeats only until this restore succeeds.
          if (state === 'on-accepted') warned = false
          if (state === 'unconfirmed' && cleanup && !warned) {
            warned = true
            // Either document may already be closing. Delivery must never
            // prevent the other notice or strand the original USB lease.
            try { windows.sendTo('main', 'androidDisplayRecovery', session.target.mirrorTitle) }
            catch { console.warn('Android display recovery notice unavailable') }
          }
          if (session.ready && !session.contents.isDestroyed()) {
            try { session.contents.send('androidDisplayPowerState', state) }
            catch { console.warn('Android display status unavailable') }
          }
        })
        : new IosMirror(session.target, session.existingWdaOnly)
      session.videoRetriesLeft = session.hasConnected || session.lastRunnerRecovery ? 3 : undefined
      session.backend = backend
      if (backend instanceof IosMirror) session.info.videoMode = session.videoRequested ? 'video-starting' : 'screenshot'
      this.state(session, 'starting')
      await backend.start(frame => {
        if (!session.ready || !inUse(session) || session.usbMissing || session.backend !== backend) return
        if (session.existingWdaOnly && ['error', 'disconnected'].includes(session.info.state)) return
        session.recording?.frame(frame)
        const revision = backend instanceof IosMirror ? backend.inputRevision : undefined
        // If a turn reversed during video, resume the decoder on a keyframe.
        const changed = revision && revision !== session.iosDisplay?.revision
        const packet = session.gate.push(changed && !frame.format ? { ...frame, reset: true } : frame)
        if (packet) {
          if (session.target.platform === 'android' && !session.info.temporaryAndroid &&
              (packet.reset || packet.geometryEpoch !== session.androidDisplay?.geometryEpoch)) {
            const { width, height, rotation = 0, geometryEpoch, sequence } = packet
            session.androidDisplay = width && height && geometryEpoch
              ? { width, height, rotation, geometryEpoch, first: sequence, painted: false } : undefined
          }
          // Only forwarded frames can authorize input. The first sequence is
          // also the renderer tag for commands buffered before reaching IPC.
          if (revision && changed)
            session.iosDisplay = { revision, first: packet.sequence, last: packet.sequence, painted: false }
          if (session.iosDisplay) {
            session.iosDisplay.last = packet.sequence
            packet.geometryEpoch = session.iosDisplay.first
          }
          if (packet.format !== 'png') {
            session.firstVideoSequence ??= packet.sequence
            session.lastVideoSequence = packet.sequence
          }
          session.contents.send('nativeMirrorFrame', { ...packet, sessionId: session.info.id })
        }
      }, (value: string, failure?: 'timeout') => {
        if (session.usbMissing || session.backend !== backend) return
        if (session.existingWdaOnly && ['error', 'disconnected'].includes(session.info.state)) return
        // Only a painted frame from the backend opened for this choice can commit it.
        if (proposed && proposed === session.pendingQuality && value === 'connected' && session.ready && inUse(session)) {
          session.info.preferenceStatus = writeMirrorPreference(session.target, proposed)
          session.pendingQuality = undefined
        }
        if (failure && session.info.quality) session.info.quality.failure = failure
        this.state(session, value)
        // Stop the backend's own observation retries after a lost connection.
        if (session.existingWdaOnly && (value === 'error' || value === 'disconnected') && backend)
          this.trackRecovery(session, backend.close())
      }).catch(async error => {
        if (!session.existingWdaOnly && error?.code === 'IOS_WDA_SESSION_BUSY' && !session.usbMissing && inUse(session)) {
          const call = new AbortController()
          session.setupCalls.add(call)
          try { await inspectContendedIos(session.target.connectionId!, call.signal) }
          finally { session.setupCalls.delete(call) }
        }
        throw error
      })
      if (backend instanceof IosMirror && !session.nextIosTarget && session.videoRequested &&
        (!session.existingWdaOnly || session.info.state === 'running'))
        await this.enableIosVideo(session, backend)
    })().catch(async error => {
      let cleaned = false, cleanupError: unknown
      try {
        // A confirmed stalled backend must remain available for cleanup after repair.
        if (error?.code !== 'IOS_WDA_STALLED') { await backend?.close(); cleaned = true }
      } catch (failure) { cleanupError = failure }
      if (session.androidWait) return
      if (inUse(session)) {
        if (cleaned) session.backend = undefined
        const message = error && typeof error.message === 'string' ? error.message : ''
        if (session.target.platform === 'android' && /LIBUSB_ERROR_(ACCESS|BUSY)|device is already in use/i.test(message)) {
          session.info.connectionIssue = 'usb-access'
        }
        // WDA-specific setup errors open the account/repair dialog automatically.
        if (!session.existingWdaOnly && session.target.platform === 'ios' && session.target.transport === 'usb') {
          const failure = (cleanupError || error) as { code?: string } | undefined
          session.info.connectionIssue = failure?.code === 'IOS_WDA_STALLED' ? 'ios-wda-stalled'
            : failure?.code === 'IOS_WDA_ALLOCATION_UNKNOWN' ? 'ios-cleanup-unknown'
            : failure?.code === 'IOS_WDA_SESSION_BUSY' ? 'ios-wda-busy'
            : failure?.code === 'IOS_WDA_UPDATE_REQUIRED' ? 'ios-wda-update' : 'ios-wda'
        }
        this.state(session, 'error')
      }
      console.error('Native mirror startup failed:', error instanceof Error ? error.message : 'unknown')
      throw new Error('Native mirror connection failed')
    }).then(() => {
      session.starting = undefined
      // Discovery may replace the phone during start() or video negotiation.
      // Close the old transport before applying the next identity and its mode.
      if (!session.existingWdaOnly && session.nextIosTarget && !session.usbMissing && !session.manualSetup && inUse(session)) {
        this.state(session, 'disconnected')
        session.reconnectPending = false
        return this.open(session)
      }
    }, error => {
      session.starting = undefined
      throw error
    })
    return session.starting
  }

  stop(id: string, reason: 'force' | 'gui' = 'force'): Promise<void> {
    const session = this.sessions.get(id)
    if (!session) return Promise.resolve()
    session.selection?.cancel()
    const released = drainMappedKeys(session.contents)
    for (const respond of session.drawRequests.values()) respond()
    reportActions.stop(session.contents)
    if (reason === 'gui' && session.automation && !session.window.isDestroyed()) {
      const display = session.androidDisplay ?? session.iosDisplay
      if (display) display.firstMirror = undefined
      if (session.info.cleanupOnly || !session.automation.closeRequested()) return session.automation.closeBackend()
      // Automation may retain this backend after the last visible GUI closes.
      const restore = session.backend instanceof AndroidMirror ? session.backend.restoreDisplayPower() : undefined
      return Promise.all([released, restore, session.audio?.stop(), session.recording?.stop('closed')]).then(() => {})
    }
    const saved = session.recording?.stop('closed')
    const audio = session.audio?.stop()
    if (session.stopping) return session.stopping
    clearTimeout(session.androidWait?.expiry)
    session.androidWait = undefined
    session.info.cleanupOnly = true
    for (const call of session.setupCalls) call.abort(Error('cancelled'))
    session.firstOpen.resolve()
    const wasReady = session.ready
    session.info.state = 'stopping'; session.ready = false; session.gate.reset()
    session.stopping = (async () => {
      try {
        // state('stopping') discards the GUI queue which still owes up.
        if (released) await released
        retireMappedKeys(session.contents)
        session.automation?.state('stopping')
        if (audio) await audio
        await session.backend?.close()
      } finally { await saved }
      await session.starting?.catch(() => {})
      // A start that completed after cancellation is closed once more.
      await session.backend?.close()
      if (!session.window.isDestroyed()) session.window.destroy()
      this.sessions.delete(id)
    })().catch(error => {
      session.stopping = undefined
      session.info.state = 'error'
      session.automation?.state('error')
      if (!session.automation && wasReady && !session.window.isDestroyed()) session.contents.send('nativeMirrorState', { ...session.info })
      console.error('Native mirror cleanup failed')
      throw error
    })
    return session.stopping
  }
  inputBackend(key: string, geometry: MirrorDisplay | undefined) {
    const session = [...this.sessions.values()].find(session => session.info.temporaryAndroid
      ? selectWorkflowEmulator(session.target)?.key === key : session.info.deviceKey === key)
    if (!session || !session.ready || !inUse(session) || session.info.state !== 'running' || !(session.backend instanceof AndroidMirror)) throw new Error('Control unavailable')
    const backend = session.backend
    return (input: NativeMirrorInput, signal: AbortSignal, onDispatch?: () => void) => {
      validateNativeInput(input)
      return backend.input(input, geometry, signal, onDispatch)
    }
  }
  iosInput(key: string, action: InputAction, geometry: { width: number; height: number; rotation?: number } | undefined, signal: AbortSignal, checkPresentation: () => void) {
    const session = [...this.sessions.values()].find(session => session.info.deviceKey === key)
    if (!session || !session.ready || !inUse(session) || !(session.backend instanceof IosMirror)) throw new Error('iOS control unavailable')
    return session.backend.perform(action, geometry, signal, checkPresentation)
  }
  private async finishSnapshot(key: string) {
    const entry = this.snapshots.get(key)
    if (!entry) return
    await entry.done
    // Retry cleanup if the previous DELETE could not be confirmed.
    try { await entry.backend.close() } catch { throw new WdaAllocationUnknown() }
    if (this.snapshots.get(key) === entry) this.snapshots.delete(key)
  }
  ownsIosSession(target: ITarget, runner: string, id: string) {
    return [...this.sessions.values()].some(session =>
      session.target.key === target.key && session.target.connectionGeneration === target.connectionGeneration &&
      inUse(session) && session.info.state === 'running' && session.backend instanceof IosMirror && session.backend.ownsSession(runner, id))
  }
  iosWorkspaceLink(target: ITarget, request: LinkRequest, signal: AbortSignal, beforeDispatch: () => void, accepted: () => void) {
    return this.iosWorkspaceOperation(target, signal, backend => backend.workspaceLink(request, signal, beforeDispatch, accepted), true)
  }
  iosWorkspaceSnapshot(target: ITarget, panel: IosWdaPanel, signal: AbortSignal, verifyLayout = false): Promise<IosWdaSnapshot> {
    return this.iosWorkspaceOperation(target, signal, backend => backend.workspaceSnapshot(panel, signal, verifyLayout))
  }
  private async iosWorkspaceOperation<T>(target: ITarget, signal: AbortSignal, operation: (backend: IosMirror) => Promise<T>, pin = false): Promise<T> {
    signal.throwIfAborted()
    if (this.disposed || target.platform !== 'ios' || target.transport !== 'usb' || target.state !== 'ready') throw Error('iOS USB device unavailable')
    if (this.snapshots.has(target.key)) {
      await waitForSetup(this.finishSnapshot(target.key), signal)
      return this.iosWorkspaceOperation(target, signal, operation, pin)
    }
    const session = [...this.sessions.values()].find(session => session.info.deviceKey === target.key)
    if (session) {
      if (session.info.state === 'starting' && !session.starting) {
        await waitForSetup(session.firstOpen.promise, AbortSignal.any([signal, AbortSignal.timeout(15000)]))
      }
      if (session.starting) await waitForSetup(session.starting, signal)
      if (!inUse(session) || session.info.state !== 'running' || !(session.backend instanceof IosMirror)) throw Error('iOS mirror unavailable')
      if (pin && session.target.connectionGeneration !== target.connectionGeneration) throw Error('USB connection changed')
      return operation(session.backend)
    }
    const backend = new IosMirror(target, pin)
    const capture = operation(backend).finally(async () => {
      await backend.close()
      this.snapshots.delete(target.key)
    })
    this.snapshots.set(target.key, { backend, done: capture.catch(() => {}) })
    return capture
  }
  async dispose() {
    this.disposed = true
    const results = await Promise.allSettled([
      ...[...this.sessions.keys()].map(id => this.stop(id)),
      ...[...this.snapshots.values()].map(async entry => {
        try { await entry.backend.close() }
        finally { await entry.done }
      }),
    ])
    const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason] : [])
    if (failures.length) throw new AggregateError(failures, 'Native mirror cleanup unconfirmed')
  }
  reportSource(event: Electron.IpcMainInvokeEvent): ReportSource {
    const session = this.owner(event)
    if (session.info.temporaryAndroid) throw Error('Report unavailable')
    const { backend, target } = session
    return {
      guiSignal: session.automation?.guiSignal,
      connected: () => session.automation?.hasGui?.() !== false && !!backend && session.backend === backend && session.ready &&
        inUse(session) && session.info.state === 'running',
      target, backend,
    }
  }

  private owner(event: Electron.IpcMainInvokeEvent, allowWaiting = false) {
    const session = [...this.sessions.values()].find(session => session.contents === event.sender)
    if (!session || !session.ready || (!allowWaiting && session.androidWait) || !inUse(session) ||
        event.senderFrame !== event.sender.mainFrame) throw new Error('Mirror document unavailable')
    return session
  }
  private registerApkInstallation() {
    const androidOwner = (event: Electron.IpcMainInvokeEvent) => {
      const session = this.owner(event)
      if (session.target.platform !== 'android' || session.info.temporaryAndroid) throw Error('Android installation unavailable')
      return session
    }
    ipcMain.handle('beginMirrorApkBatch', async (event): Promise<MirrorApkBatchId | 'connection-changed'> => {
      const session = androidOwner(event)
      const backend = session.backend
      if (session.info.state !== 'running' || !(backend instanceof AndroidMirror) || !backend.canInstallApks)
        throw Error('Android installation unavailable')
      // Reopening for a quality change can keep the same window, device key and ADB lease.
      const frame = session.contents.mainFrame
      const batches = session.apkBatches ??= new Map()
      const current = () => session.apkBatches === batches && inUse(session) && session.ready &&
        session.contents.mainFrame === frame && session.info.state === 'running' &&
        session.backend === backend && backend.canInstallApks
      let user: string
      try { user = await backend.getInstallUser() }
      catch (error) {
        if (!current()) return 'connection-changed'
        throw error
      }
      if (!current()) return 'connection-changed'
      const id = randomUUID() as MirrorApkBatchId
      batches.set(id, { backend, user, current: () => batches.has(id) && current() })
      return id
    })
    ipcMain.handle('installMirrorApk', async (event, id: MirrorApkBatchId, file: string): Promise<MirrorApkInstallResult> => {
      const session = androidOwner(event)
      if (typeof id !== 'string' || !id) throw Error('Android APK batch scope unavailable')
      const batch = session.apkBatches?.get(id)
      if (!batch?.current()) return 'connection-changed'
      let dispatched = false
      try {
        await batch.backend.installApk(file, batch.user, () => {
          // Recheck after the upload and user check, just before pm install.
          if (!batch.current()) throw Error('Android mirror changed')
          dispatched = true
        })
      } catch (error) {
        if (!batch.current()) return dispatched ? 'unconfirmed-after-disconnect' : 'connection-changed'
        if (error instanceof AndroidUserChanged) return 'user-changed'
        throw error
      }
      windows.sendTo('main', 'applicationListChanged', session.target.key)
      if (!batch.current()) return 'installed-before-disconnect'
    })
    ipcMain.handle('endMirrorApkBatch', (event, id: MirrorApkBatchId) => {
      androidOwner(event).apkBatches?.delete(id)
    })
  }
  private init() {
    if (this.initialized) return
    this.initialized = true
    ipcMain.handle('nativeMirrorInfo', (event): NativeMirrorInfo => {
      const session = this.owner(event, true)
      return { ...session.info, target: session.target }
    })
    ipcMain.handle('iosSetup', async (event, action: IosSetupAction) => {
      const session = this.owner(event)
      if (session.target.platform !== 'ios' || session.target.transport !== 'usb' || !session.target.connectionId) throw Error('device-unavailable')
      if (action?.action === 'cancel' && session.manualSetup) {
        // A queued caller can stop waiting while automatic preparation continues.
        session.manualSetup.abort(manualSetupCancelled)
        return { phase: 'cancelled' }
      }
      const release = action?.action === 'release'
      const stalled = session.info.state === 'error' && session.info.connectionIssue === 'ios-wda-stalled'
      if (release && ((session.backend && !stalled) || session.starting || this.snapshots.has(session.target.key))) {
        return { phase: 'deferred' }
      }
      const prepares = release || ['login','team','prepare'].includes(action?.action)
      if (prepares && session.manualSetup) throw Error('busy')
      const call = new AbortController()
      session.setupCalls.add(call)
      if (prepares) session.manualSetup = call
      try {
        if (prepares) {
          let prepared: IosSetupState | undefined
          if (session.recovery) await waitForSetup(session.recovery.catch(() => {}), call.signal)
          if (session.starting) await waitForSetup(session.starting.catch(() => {}), call.signal)
          call.signal.throwIfAborted()
          if (this.snapshots.has(session.target.key)) await waitForSetup(this.finishSnapshot(session.target.key), call.signal)
          if (stalled && action.action === 'prepare' && session.backend instanceof IosMirror) {
            const owned = session.backend.closingSession()
            if (owned && await offerStalledIos(session.target.connectionId, owned, call.signal)) {
              return await iosSetup(session.target.connectionId, { action: 'status' }, call.signal)
            }
            // The previous restart may have stopped the old Runner but timed out waiting
            // for iPhone authorization. Bring the bound service online before checking cleanup.
            prepared = await iosSetup(session.target.connectionId, action, call.signal, { useDeviceBinding: true })
            if (prepared.phase !== 'ready') return prepared
          }
          if (session.backend && !(release && stalled)) {
            retireMappedKeys(session.contents)
            await session.backend.close()
            session.backend = undefined
            this.state(session, 'disconnected'); session.gate.reset()
            call.signal.throwIfAborted()
          }
          // The setup dialog opens the mirror once preparation succeeds.
          session.reconnectPending = false
          if (prepared) return prepared
        }
        call.signal.throwIfAborted()
        const result = await iosSetup(session.target.connectionId, action, call.signal)
        // Avoid immediately putting the repaired Runner back into the video path that hung.
        if (release && result.resumeWithScreenshots) {
          session.videoRequested = false
          session.restoreMode = false
        }
        return result
      } catch (error) {
        if (error === manualSetupCancelled) return { phase: 'cancelled' }
        throw error
      } finally {
        if (session.manualSetup === call) session.manualSetup = undefined
        session.setupCalls.delete(call)
      }
    })
    ipcMain.handle('androidAudio', (event, enabled: boolean) => {
      const session = this.owner(event)
      if (!session.audio || typeof enabled !== 'boolean') throw Error('Invalid playback request')
      if (!enabled) return session.audio.stop()
      if (session.info.state !== 'running' || session.automation?.hasGui?.() === false ||
        !(session.backend instanceof AndroidMirror)) throw Error('Playback unavailable')
      session.audio.start(session.backend)
    })
    ipcMain.handle('androidAudioAck', (event, sequence: number) => {
      const audio = this.owner(event).audio
      if (!audio || !Number.isSafeInteger(sequence) || sequence <= 0) throw Error('Invalid playback receipt')
      audio.ack(sequence)
    })
    ipcMain.handle('androidRecording', (event, action: 'start' | 'stop', deviceAudio = false) => {
      const session = this.owner(event)
      const recording = session.recording
      if (!recording || session.automation?.hasGui?.() === false) throw Error('Recording unavailable')
      if (typeof deviceAudio !== 'boolean') throw Error('Invalid recording request')
      if (action === 'stop') return recording.stop('stop')
      const source = deviceAudio ? session.audio?.source : undefined
      if (deviceAudio && (!source || source.aborted)) throw Error('Device audio unavailable')
      if (action !== 'start' || session.info.state !== 'running') throw Error('Recording unavailable')
      return recording.start(async () => {
        const { canceled, filePath } = await dialog.showSaveDialog(session.window.mirrorHost ?? session.window, {
          defaultPath: `Android-${Date.now()}.mkv`,
          filters: [{ name: 'Matroska', extensions: ['mkv'] }],
        })
        if (!canceled && filePath) return /\.mkv$/i.test(filePath) ? filePath : filePath + '.mkv'
      }, source)
    })
    const save = (session: Session, value: 'video' | 'screenshot' | null) => {
      session.info.preferenceStatus = writeMirrorPreference(session.target, value)
      session.contents.send('nativeMirrorState', { ...session.info })
    }
    const changeQuality = (session: Session, preset: AndroidPreset, reset = false) => {
      const quality = session.info.quality
      if (session.info.temporaryAndroid || !quality || typeof preset !== 'string' || !Object.hasOwn(androidPresets, preset))
        throw Error('Unsupported Android quality')
      const backend = session.backend
      const run = async () => {
        if (!inUse(session) || session.starting || !session.ready || backend !== session.backend ||
          !['running', 'error', 'disconnected'].includes(session.info.state)) throw Error('Mirror busy')
        if (session.info.state === 'running') {
          if (preset === quality.requested) {
            if (reset) save(session, null)
            return
          }
          if (backend instanceof AndroidMirror && backend.busyForQuality) throw Error('Mirror busy')
        }
        if (reset) save(session, null)
        session.pendingQuality = reset ? undefined : preset
        await this.open(session, preset)
      }
      return session.automation ? session.automation.input(undefined, run) : run()
    }
    ipcMain.handle('androidQuality', (event, preset: AndroidPreset) => changeQuality(this.owner(event), preset))
    ipcMain.handle('nativeMirrorOpen', (event, restart?: boolean) => {
      const session = this.owner(event)
      if (restart !== undefined && typeof restart !== 'boolean') throw new Error('Invalid reconnect request')
      if (session.info.temporaryAndroid && (restart || session.starting || session.backend || session.info.state !== 'starting'))
        throw Error('Select the current Android connection again')
      if (restart && !session.starting) this.state(session, 'disconnected')
      // Renderer mount sends no argument. Only the retry and repair buttons
      // pass a boolean, including false for an ordinary user retry.
      if (session.existingWdaOnly && restart !== undefined && ['error', 'disconnected'].includes(session.info.state))
        return this.manualIosRetry(session)
      return this.open(session)
    })
    this.registerApkInstallation()
    const changeVideo = (session: Session, enabled: boolean, reason?: 'decode-error', reset = false) => {
      if (typeof enabled !== 'boolean' || !(session.backend instanceof IosMirror)) throw new Error('Video control unavailable')
      if (reason !== undefined && (reason !== 'decode-error' || enabled)) throw new Error('Invalid video fallback')
      const backend = session.backend
      if (reason) backend.videoDecodeFailed?.()
      const run = async () => {
        if (backend !== session.backend || !inUse(session) || !session.ready || session.usbMissing) return
        if (!reason) {
          if (reset) save(session, null)
          session.videoRequested = enabled
          session.restoreMode = true
        }
        try {
          await backend.setVideo(enabled)
          if (backend !== session.backend || !inUse(session) || !session.ready || session.usbMissing) return
          if (!reason && !reset) save(session, enabled ? 'video' : 'screenshot')
          if (reason && session.videoRequested) this.state(session, 'video-error')
        }
        catch (error) {
          if ((error as { code?: string })?.code === 'IOS_WDA_ALLOCATION_UNKNOWN') {
            session.info.connectionIssue = 'ios-cleanup-unknown'; this.state(session, 'error')
          }
          throw error
        }
      }
      if (!session.automation) return run()
      return reason === 'decode-error'
        ? session.automation.automaticVideo(run)
        : session.automation.input(undefined, run)
    }
    ipcMain.handle('nativeMirrorVideo', (event, enabled: boolean, reason?: 'decode-error') =>
      changeVideo(this.owner(event), enabled, reason))
    ipcMain.handle('resetMirrorPreference', event => {
      const session = this.owner(event)
      if (session.target.platform === 'android') return changeQuality(session, 'default', true)
      return changeVideo(session, true, undefined, true)
    })
    ipcMain.handle('nativeMirrorFit', (event, width: number, height: number, verticalInset: number, horizontalInset: number) => {
      fitNativeMirror(this.owner(event).window, width, height, verticalInset, horizontalInset)
    })
    ipcMain.handle('androidDraws', (event, token: string, sequence: number, count: number) => {
      const session = this.owner(event)
      const respond = session.drawRequests.get(token)
      if (!respond) return
      if (session.info.state !== 'running' || !Number.isSafeInteger(count) || count < 1 ||
          !Number.isSafeInteger(sequence) || session.firstVideoSequence === undefined ||
          sequence < session.firstVideoSequence || sequence > session.lastVideoSequence!) return respond()
      respond({ stream: session.info.id + '/' + session.firstVideoSequence, count, at: performance.now() })
    })
    ipcMain.handle('nativeMirrorAck', (event, sequence: number, painted?: boolean | 'png') => {
      const session = this.owner(event)
      if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Invalid frame acknowledgement')
      const geometryEpoch = session.gate.ack(sequence)
      const display = session.iosDisplay
      if (display && (painted === true || painted === 'png') && sequence >= display.first && sequence <= display.last)
        display.painted = true
      if (painted === true && session.firstVideoSequence !== undefined && sequence >= session.firstVideoSequence &&
          sequence <= session.lastVideoSequence!) {
        if (session.backend instanceof IosMirror) session.backend.framePainted?.()
        else if (geometryEpoch !== undefined) {
          session.backend?.framePainted(geometryEpoch)
          const android = session.androidDisplay
          if (android && sequence >= android.first && geometryEpoch === android.geometryEpoch) android.painted = true
        }
      }
    })
    const pinAndroidPane = (session: Session) => {
      const { backend, contents, window, target } = session
      const frame = contents.mainFrame
      const lifetime = session.automation?.guiSignal
      const host = window.mirrorHost ?? window
      // A single borderless mirror also has a focusMirrorTile callback. Its
      // host belongs to the original window, not a shared arrangement.
      const merged = window.mirrorHost !== window.presentation
      const tile = merged ? pinMergedTile(session.info.deviceKey, 'selection') : undefined
      if (merged && !tile) return
      const current = () => this.sessions.get(session.info.id) === session && session.ready && inUse(session) &&
        (session.automation?.hasGui() ?? session.gui) && session.info.state === 'running' && !session.androidWait &&
        !lifetime?.aborted && session.backend === backend && session.target === target &&
        !contents.isDestroyed() && contents.mainFrame === frame && contents.isFocused() &&
        (window.mirrorHost ?? window) === host && (tile ? tile() : window.mirrorHost === window.presentation)
      return { host, current }
    }
    ipcMain.handle('nativeMirrorSelection', async (event, action: unknown): Promise<MirrorSelectionStatus> => {
      const session = this.owner(event)
      if (action === 'cancel') {
        session.selection?.cancel()
        return 'cancelled'
      }
      const { backend, target } = session
      if (action !== 'copy' || target.platform !== 'android' || target.transport !== 'usb' ||
          session.info.temporaryAndroid || !(backend instanceof AndroidMirror)) return 'unsupported'
      const pane = pinAndroidPane(session)
      if (!pane) return 'unavailable'
      return (session.selection ??= new SelectionCopy()).copy(pane.host, () => pane.current() && backend.canReadSelection,
        signal => backend.readSelection(signal), clipboard)
    })
    ipcMain.handle('androidDisplayPower', async (event, action: unknown, epoch: number) => {
      const session = this.owner(event)
      const { backend, contents, target } = session
      if ((action !== 'off' && action !== 'on') || !Number.isSafeInteger(epoch) || epoch <= 0 ||
          target.platform !== 'android' || target.transport !== 'usb' || target.ambiguousIdentity || target.transientIdentity ||
          session.info.temporaryAndroid || !(backend instanceof AndroidMirror)) return false
      const pane = pinAndroidPane(session)
      if (!pane) return false
      const { host } = pane
      const expires = performance.now() + 3000
      let left = false
      const cancel = () => { left = true }
      const current = () => !left && performance.now() < expires && pane.current() && !session.usbMissing &&
        !host.isDestroyed() && host.isVisible() && !host.isMinimized() && host.isFocused() &&
        session.androidDisplay?.painted === true && session.androidDisplay.geometryEpoch === epoch
      if (!current()) return false
      contents.once('blur', cancel)
      host.once('blur', cancel)
      host.once('hide', cancel)
      const run = async (checkPresentation?: () => void) => backend.setDisplayPower(action, epoch, () => {
        if (!current()) return false
        checkPresentation?.()
        return true
      })
      try { return await (session.automation ? session.automation.input(undefined, run) : run()) }
      finally {
        contents.off('blur', cancel)
        host.off('blur', cancel)
        host.off('hide', cancel)
      }
    })
    const mappedTarget = (event: Electron.IpcMainInvokeEvent, display: MirrorDisplay) => {
      const session = this.owner(event)
      const { backend, target } = session
      if (!backend) throw Error('Control unsupported')
      const revision = presentedIosRevision(session)
      const current = () => this.sessions.get(session.info.id) === session && session.ready && inUse(session) &&
        (session.automation?.hasGui() ?? session.gui) && session.info.state === 'running' && !session.androidWait &&
        session.backend === backend && session.target === target && (backend instanceof IosMirror
          ? !!revision && revision === presentedIosRevision(session) && display.geometryEpoch === session.iosDisplay?.first
          : backend.hasPaintedDisplay(display))
      return nativeKeyTarget(backend instanceof IosMirror ? { ios: backend } : { android: backend },
        display, current, session.automation)
    }
    ipcMain.handle('nativeMirrorMappedKeys', async (event, request) => {
      const owner = request?.action === 'up' && [...this.sessions.values()].find(s => s.contents === event.sender)
      const operated = owner ? confirmOperation(owner) : undefined
      const reply = await handleMappedKeys(event, request, display => mappedTarget(event, display))
      if (reply.status === 'released') operated?.()
      return reply
    })
    ipcMain.handle('nativeMirrorInput', (event, input: NativeMirrorInput | { type: 'cancelPaste' }) => {
      const session = this.owner(event)
      if (input?.type === 'cancelPaste') {
        session.pasteEpoch = Symbol()
        return
      }
      validateNativeInput(input)
      if (isMappedTouch(session.contents)) {
        // A competing input was never dispatched. Treating it as a failed
        // transport would put the iOS input flow into permanent quarantine.
        if (input.type === 'text' && (input.composition || input.paste)) void stopMappedKeys(session.contents)
        else {
          session.contents.send('mappedKeysBusy')
          return
        }
      }
      // Chromium can end an outstanding composition before its renderer
      // sees blur. Check the owning view once, before queueing the commit.
      if (input.type === 'text' && input.composition && !session.contents.isFocused()) return
      const backend = session.backend
      if (!(backend instanceof AndroidMirror) && !(backend instanceof IosMirror)) throw new Error('Control unsupported')
      if (session.info.quality && session.info.state !== 'running') throw Error('Android painted frame unavailable')
      const android = !(backend instanceof IosMirror)
      const operated = confirmOperation(session, input)
      const confirmed = session.info.temporaryAndroid ? undefined : reportActions.native(event.sender, input, android)
      const normalized = android && input.type === 'touch' && input.action === 'cancel' ? { ...input, action: 'up' as const } : input
      const release = normalized.type === 'touch' && normalized.action === 'up'
      const displayed = backend instanceof IosMirror || release || backend.hasPaintedDisplay(input.display)
      const revision = presentedIosRevision(session)
      // Check again after the automation queue and immediately before the
      // device write. A blur followed by refocus must not revive a paste.
      const epoch = session.pasteEpoch
      const pasteCurrent = input.type === 'text' && input.paste ? () =>
        epoch === session.pasteEpoch && inUse(session) && session.backend === backend &&
        session.info.state === 'running' && !session.contents.isDestroyed() && session.contents.isFocused() &&
        (!(backend instanceof IosMirror) || revision === presentedIosRevision(session)) : undefined
      const run = async (checkPresentation?: () => void) => {
        if (pasteCurrent && !pasteCurrent()) return
        if (backend instanceof IosMirror) {
          if (backend !== session.backend || !inUse(session)) return
          if (!revision || revision !== presentedIosRevision(session) || input.display?.geometryEpoch !== session.iosDisplay?.first) {
            // A missing display can hide the release during a format switch.
            // Drop the local press as well as the shared queue's reservation.
            if (input.type === 'touch' && (input.action === 'up' || input.action === 'cancel'))
              await backend.input({ ...input, action: 'cancel' })
            return
          }
        }
        if (session.info.quality && (session.info.state !== 'running' || !inUse(session) || backend !== session.backend)) return
        let delivered = false
        const dispatch = async () => {
          // A rejected move must retire the recorded press in queue order.
          // Its cleanup release still goes to the device.
          if (!displayed) throw new DisplayChangedBeforeInput('Android painted frame unavailable')
          if (backend instanceof IosMirror) return backend.input(normalized, input.display, () => { delivered = true }, pasteCurrent)
          return backend.input(normalized, input.display, undefined, () => {
            if (pasteCurrent && !pasteCurrent()) throw pasteCancelled
            if (!release) checkPresentation?.()
            delivered = true
          }).catch(error => {
            if (error !== pasteCancelled) throw error
          })
        }
        if (session.info.temporaryAndroid) return dispatch()
        await mirrorRecording.observe(session.target.key, dispatch, (capture, time, layout) => {
          if (delivered || (!android && !pasteCurrent)) capture.native(input, time, layout, android)
          else capture.drop()
        }, input.type === 'text' ? input.text : undefined)
        if (delivered) operated?.()
        if (delivered || (input.type === 'touch' && input.action === 'cancel')) confirmed?.()
      }
      return session.automation ? session.automation.input(input.type === 'touch' ? input.action === 'cancel' ? 'up' : input.action : undefined, run) : run()
    })
  }
}
export const nativeMirrors = new NativeMirrors()
