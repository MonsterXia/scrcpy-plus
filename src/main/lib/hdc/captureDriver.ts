import { AsyncLocalStorage } from 'node:async_hooks'
import { UiDriver } from '@scrcpy-plus/hdc-client'
import types from '@scrcpy-plus/utilities/types'
import type { CaptureFrameMetadata } from 'common/types'
import type { BindNativeCleanupRoute, NativeVideo } from './nativeVideo'
import type { ControlRecovery } from './controlRecovery'

// A detached capture still owns its resources. Only a verified replacement
// route can complete the pending stop.
export class CaptureRoutePending extends Error {}

export function isControlRecoveryError(error: unknown) {
  return typeof error === 'object' && error !== null &&
    'code' in error && (error.code === 'UITEST_TRANSPORT' || error.code === 'UITEST_SDK_UPDATE_REQUIRED')
}

// UiDriver owns its private callback. Track only registrations made by its
// capture-start async chain, using public Emitter methods, without clearing
// unrelated listeners or changing the dependency's private state.
const registration = new AsyncLocalStorage<{
  driver: CaptureUiDriver
  scope: CaptureScope
}>()

export class CaptureScope {
  readonly video = { jpegFallback: false }
  private readonly abort = new AbortController()
  readonly signal = this.abort.signal
  active = true
  private listeners: Array<{ driver: CaptureUiDriver; listener: types.AnyFn }> =
    []
  constructor(private receive?: (image: Buffer, metadata?: CaptureFrameMetadata) => void) {}
  deliver = (image: Buffer, metadata?: CaptureFrameMetadata) => this.receive?.(image, metadata)
  track(driver: CaptureUiDriver, listener: types.AnyFn) {
    this.listeners.push({ driver, listener })
  }
  dispose() {
    this.active = false
    this.abort.abort()
    // The dependency may retain its private callback until stop succeeds.
    // Release its route to the renderer immediately, including pending starts.
    this.receive = undefined
    for (const { driver, listener } of this.listeners) {
      driver.off('message', listener)
    }
    this.listeners = []
  }
}

export class CaptureUiDriver extends UiDriver {
  protected allowDaemonRestart = false
  nativeVideo?: NativeVideo
  controlRecovery?: ControlRecovery
  private nativeActive = false
  private jpegCaptureAttempted = false
  private jpegChannel?: object | null
  private restartedChannel?: object
  private capture?: { scope: CaptureScope; scale: number; videoReceived: boolean }
  private promotion?: {
    scope: CaptureScope; id: number; active: boolean; committed?: boolean
    task: Promise<boolean>; settled?: Promise<boolean>; finish?: Promise<void>
  }
  // Application-scoped drivers defer socket retirement while cleanup is owed.
  holdControl(): () => void { return () => {} }
  retireControl() { this.closeControlConnection() }
  protected assertCurrentService() {}

  async prepareNativeCapture(scale: number, valid: () => boolean) {
    if (!this.nativeVideo || !valid()) return false
    // A cached driver's control connection may have closed since last use.
    await this.initializeControl(true)
    if (!valid()) return false
    return this.nativeVideo.prepare(scale, valid)
  }
  async discardNativePreparation(bindCleanupRoute?: BindNativeCleanupRoute) {
    if (!this.nativeActive) await this.nativeVideo?.stop(undefined, bindCleanupRoute)
  }
  async initializeControl(background = false, canRecover = () => true, checkService = () => {}) {
    // UiDriver checks the agent version and handshakes before this read-only
    // query. Reuse a healthy daemon left by the previous application process.
    try {
      if (!background && canRecover()) await this.nativeVideo?.recoverOrphans(true, canRecover)
      checkService()
      await this.controlRecovery?.remember()
      checkService()
      try { await this.getDisplaySize() }
      catch (error) {
        // Background setup never interrupts another tool. Foreground setup
        // uses the same recorded-process guard as a cached driver's recovery.
        if (background || !isControlRecoveryError(error) || !this.controlRecovery || !canRecover()) throw error
        await this.recoverControl(canRecover)
        return
      }
      checkService()
      await this.controlRecovery?.remember(true)
    } catch (error) {
      // A failed identity read must not orphan a live, uncached connection.
      this.closeControlConnection()
      throw error
    }
  }
  async recoverControl(canRecover = () => true) {
    const check = () => {
      if (!canRecover()) throw new Error('UITest recovery cancelled or HDC service changed')
    }
    check()
    if (!this.controlRecovery) throw new Error('Control recovery is unavailable')
    // Finish/cancel any promotion before touching its process. Native cleanup
    // must still be confirmed even when the separate control daemon is sick.
    if (this.promotion) {
      this.promotion.active = false
      await (this.promotion.settled || this.promotion.task).catch(() => {})
      await this.promotion.finish?.catch(() => {})
    }
    await this.nativeVideo?.stop()
    check()
    this.closeControlConnection()
    await this.nativeVideo?.recoverOrphans(true, canRecover)
    check()
    if (this.nativeVideo && !await this.nativeVideo.available()) {
      throw new Error('Control recovery blocked by another native capture')
    }
    check()
    this.closeControlConnection()
    await this.controlRecovery.reset(check)
    this.clearStoppedCapture()
    this.nativeActive = false
    this.jpegCaptureAttempted = false
    this.jpegChannel = undefined
    this.promotion = undefined
    this.capture = undefined
    // Exactly one reset, never the broad initial-setup fallback a second time.
    check()
    await this.initializeControl(true)
  }
  on(event: string, listener: types.AnyFn): this {
    const current = registration.getStore()
    if (event === 'message' && current?.driver === this) {
      if (!current.scope.active) return this
      current.scope.track(this, listener)
    }
    super.on(event, listener)
    return this
  }
  async startOwnedCapture(scope: CaptureScope, scale: number, preferVideo = true) {
    const restarted = this.restartedChannel
    this.restartedChannel = undefined
    const checkChannel = () => {
      if (restarted && restarted !== this.controlConnectionIdentity) throw new Error('Restarted UITest channel changed')
    }
    checkChannel()
    const capture: NonNullable<CaptureUiDriver['capture']> = { scope, scale, videoReceived: false }
    this.capture = capture
    const startJpeg = async () => {
      try {
        await registration.run({ driver: this, scope }, () =>
          super.startCaptureScreen(image => {
            if (!capture.videoReceived) scope.deliver(image)
          }, { scale }, () => {
            scope.signal.throwIfAborted()
            this.assertCurrentService()
            checkChannel()
            // Once dispatched, a lost reply still leaves a stop obligation.
            this.jpegCaptureAttempted = true
            this.jpegChannel = this.controlConnectionIdentity
          }),
        )
      } catch (error) {
        if (!scope.signal.aborted || error !== scope.signal.reason) throw error
      }
    }
    if (preferVideo && this.nativeVideo) {
      // The capture lease also takes ownership of any prepared native session.
      this.nativeActive = true
      // Bootstrap UITest's control server before the native extension is up.
      // The old preflight stop did this incidentally; a read-only query does
      // not depend on an idle JPEG capture acknowledging a stop request.
      await this.getDisplaySize()
      if (!scope.active) return
      // Static displays may not produce an encoded frame until they change.
      // Show the real screen immediately while native startup is in flight.
      let previewError: unknown
      try { await startJpeg() }
      catch (error) { previewError = error; console.error('JPEG startup preview failed:', error) }
      if (!scope.active) return
      checkChannel()
      this.assertCurrentService()
      const started = await this.nativeVideo.start(scale,
        ({ data, ...metadata }) => {
          if (!metadata.config) capture.videoReceived = true
          scope.deliver(data, { codec: 'h264', ...metadata })
        },
        (error) => {
          console.error('Native video stream interrupted:', error)
          scope.deliver(Buffer.alloc(0), { codec: 'error' })
        },
        scope.signal,
      )
      if (started) {
        if (this.jpegCaptureAttempted) await this.stopJpegCapture()
        return
      }
      this.nativeActive = false
      scope.video.jpegFallback = true
      console.error('Native video unavailable; using JPEG compatibility capture')
      await this.discardNativePreparation()
      if (previewError) throw previewError
      return // Keep the preview's live JPEG capture, without a second start.
    }
    // A failed start can still have reached the device; only a confirmed stop
    // clears this flag. Native-only sessions never need a JPEG stop command.
    await this.discardNativePreparation()
    if (scope.active) return startJpeg()
  }
  retryCaptureVideo(scope: CaptureScope, id: number): Promise<boolean> {
    const capture = this.capture
    if (!this.nativeVideo || this.nativeActive || this.promotion || !this.jpegCaptureAttempted ||
      capture?.scope !== scope || !scope.active) return Promise.resolve(false)
    const promotion = { scope, id, active: true, task: Promise.resolve(false) } as NonNullable<CaptureUiDriver['promotion']>
    this.promotion = promotion
    this.nativeActive = true
    promotion.task = this.nativeVideo.start(capture.scale, ({ data, ...metadata }) => {
      if (promotion.active && scope.active) scope.deliver(data, { codec: 'h264', ...metadata, promotion: id })
    }, () => {
      if (promotion.active && scope.active) scope.deliver(Buffer.alloc(0), { codec: 'error', promotion: id })
    }, scope.signal)
    // Keep live JPEG until the renderer acknowledges an actually painted frame.
    // Never hold the device input queue while waiting for the encoder.
    promotion.settled = promotion.task.then(async started => {
      if (!started) await this.finishCaptureVideo(scope, id, false)
      return started
    }, async error => {
      await this.finishCaptureVideo(scope, id, false)
      throw error
    })
    return promotion.settled
  }
  finishCaptureVideo(scope: CaptureScope, id: number, commit: boolean): Promise<void> {
    const promotion = this.promotion
    if (!promotion || promotion.scope !== scope || promotion.id !== id) return Promise.resolve()
    if (promotion.finish) return promotion.finish
    if (!commit) promotion.active = false
    promotion.finish = (async () => {
      const started = await promotion.task.catch(() => false)
      if (commit && started && scope.active && this.capture?.scope === scope) {
        this.capture.videoReceived = true
        scope.video.jpegFallback = false
        await this.stopJpegCapture()
        promotion.committed = true
      } else {
        promotion.active = false
        await this.nativeVideo!.stop()
        this.nativeActive = false
        if (this.promotion === promotion) this.promotion = undefined
      }
    })()
    return promotion.finish
  }
  protected canRecoverJpeg() { return false }
  async confirmRestartedControl(replacement: ControlRecovery) {
    const channel = this.controlConnectionIdentity
    if (!channel || !this.controlRecovery || !await this.nativeVideo?.confirmSocketFree()) {
      throw new Error('Restarted UITest control unavailable')
    }
    await this.controlRecovery.verifyCaptureOwner(replacement)
    this.assertCurrentService()
    if (channel !== this.controlConnectionIdentity) throw new Error('Restarted UITest channel changed')
    this.restartedChannel = channel
  }
  get retiredJpegOwner() {
    if (!this.nativeActive && !this.promotion && !this.controlConnectionIdentity &&
        this.jpegCaptureAttempted && this.lostJpegChannel && this.canRecoverJpeg()) {
      return this.controlRecovery
    }
  }
  confirmRetiredJpegExit(previous: ControlRecovery) {
    if (this.retiredJpegOwner !== previous) throw new Error('Retired JPEG lease changed')
    // The original process was confirmed gone. Never send its stop to
    // the replacement process, even if it reuses the same device port.
    this.clearStoppedCapture()
    this.jpegCaptureAttempted = false
    this.jpegChannel = undefined
  }
  protected get controlUsers(): number | undefined { return undefined }
  get lostJpegChannel() {
    return !!this.jpegChannel && this.jpegChannel !== this.controlConnectionIdentity
  }
  // A mapped gesture must never let UiDriver bootstrap a replacement socket,
  // even for cleanup. Retain only a comparison with the capture's own channel.
  bindCaptureControl() {
    const channel = this.controlConnectionIdentity
    return () => !!channel && channel === this.controlConnectionIdentity
  }
  get currentCaptureStream(): object | undefined {
    if (!this.promotion) return this.capture
    return this.promotion.committed ? this.promotion : undefined
  }

  private async stopJpegCapture(replacement?: CaptureUiDriver, confirmLostReply = false) {
    const original = this.jpegChannel
    const previous = this.controlRecovery
    // A layout read may already have reopened the connection. A non-null
    // socket alone does not grant permission to stop a daemon-wide capture.
    if (this.lostJpegChannel) {
      if (!previous) throw new Error('JPEG capture ownership unconfirmed')
      if (this.canRecoverJpeg()) {
        if (!replacement) throw new CaptureRoutePending('Retired JPEG capture stop unconfirmed')
        await replacement.confirmJpegStop(previous)
        this.clearStoppedCapture()
      } else {
        // A replacement on this driver holds a temporary acquisition in
        // addition to the original lease. Other readers must have left.
        await this.confirmJpegStop(previous, replacement === this ? 2 : 1)
      }
    } else {
      try {
        await super.stopCaptureScreen()
      } catch (error) {
        // USB can disappear between dispatch on the original channel and
        // receipt of its reply. An explicit device refusal is still a failure.
        if (!replacement && previous && this.lostJpegChannel && this.canRecoverJpeg() &&
            typeof error === 'object' && error !== null && 'code' in error && error.code === 'UITEST_TRANSPORT') {
          throw new CaptureRoutePending('Retired JPEG capture stop unconfirmed', { cause: error })
        }
        // The stop timed out or the channel closed. Only a final, exclusive
        // close can confirm this once, never a promotion or another start.
        if (!confirmLostReply || !original || !previous || this.controlConnectionIdentity ||
            !isControlRecoveryError(error)) throw error
        await this.confirmJpegStop(previous)
      }
    }
    this.jpegCaptureAttempted = false
    this.jpegChannel = undefined
  }

  private async confirmJpegStop(previous: ControlRecovery, expectedUsers = 1) {
    const check = () => {
      this.assertCurrentService()
      if (this.controlUsers !== expectedUsers) throw new Error('JPEG control is no longer exclusive')
    }
    check()
    if (!this.controlRecovery) throw new Error('No current JPEG control channel')
    if (!await this.nativeVideo?.confirmSocketFree()) throw new Error('JPEG recovery blocked by native capture')
    check()
    if (!this.controlConnectionIdentity) {
      // Only the current driver may reconnect, never a retired USB route.
      await this.controlRecovery.verifyCaptureOwner(previous, 0)
      check()
      try { await this.getDisplaySize() }
      catch (cause) { throw new Error('JPEG control channel unavailable', { cause }) }
      check()
    }
    const channel = this.controlConnectionIdentity
    if (!channel) throw new Error('No current JPEG control channel')
    await this.controlRecovery.verifyCaptureOwner(previous)
    check()
    if (channel !== this.controlConnectionIdentity) throw new Error('JPEG control channel changed')
    // Do not turn an ambiguous stop reply into a reset of the new daemon.
    try { await super.stopCaptureScreen() }
    catch (cause) { throw new Error('Retired JPEG capture stop unconfirmed', { cause }) }
    this.assertCurrentService()
  }
  async stopCaptureScreen(bindCleanupRoute?: BindNativeCleanupRoute, replacement?: CaptureUiDriver, confirmLostReply = false) {
    const confirm = confirmLostReply && !!this.capture && !this.nativeActive && !this.promotion && !replacement
    this.capture = undefined
    const promotion = this.promotion
    if (promotion) {
      promotion.active = false
      await (promotion.settled || promotion.task).catch(() => {})
      await promotion.finish?.catch(() => {})
      this.promotion = undefined
    }
    const failures: unknown[] = []
    if (this.nativeActive) {
      try { await this.nativeVideo!.stop(undefined, bindCleanupRoute); this.nativeActive = false }
      catch (error) { failures.push(error) }
    }
    if (!this.nativeVideo || this.jpegCaptureAttempted) {
      try { await this.stopJpegCapture(replacement, confirm) }
      catch (error) { failures.push(error) }
    }
    // Defer only when every outstanding operation needs a new route.
    for (const error of failures) if (!(error instanceof CaptureRoutePending)) throw error
    if (failures.length) throw failures[0]
  }
}
