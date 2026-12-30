import { setTimeout as delay } from 'node:timers/promises'
import type { ITarget, NativeMirrorInput } from 'common/types'
import { AutomationFault } from '../../../common/automation/protocol'
import { iosKeyCodes } from '../../../common/automation/phone'
import { UnsafeInputFault, type InputAction } from '../../automation/input'
import type { NativeFrame } from './media'
import { WdaClient, WdaRejected, pngSize, type WdaInputRead } from './ios-wda'
import type { IosWdaPanel, IosWdaSnapshot } from 'common/iosWdaTools'
import { parseIosLayout } from './ios-layout'
import type { LinkRequest } from 'common/appLinks'
import { runIosLinkSession } from './iosLinkSession'
import { IosVideo } from './ios-video'
import { cleanupOwner, ownershipRunner, WdaAllocation, WdaSessionBusy } from './ios-ownership'

export interface IosGeometry { width: number; height: number; rotation: number }
interface MappedInput { app: { name: string; id: string }; signal: AbortSignal; elapsedMs?: number }
interface Gesture { geometry: IosGeometry; points: Array<{ x: number; y: number; at: number }>; mapped?: MappedInput }
const same = (a: IosGeometry, b: IosGeometry) => a.width === b.width && a.height === b.height && a.rotation === b.rotation
const MIN_SWIPE_DURATION_MS = 120
class CaptureGeometryChanged extends Error {}
class StaleIosInput extends AutomationFault {
  constructor() { super('UNAVAILABLE', 'iOS display changed; capture again') }
}

// The canvas is already oriented. The bundled /mobilerun/actions endpoint
// passes digitizer points to XCTest, which applies the interface rotation.
function digitizerPoint({ width, height, rotation }: IosGeometry, point: { x: number; y: number }) {
  const x = point.x * width, y = point.y * height
  const bounded = (x: number, y: number, w: number, h: number) =>
    ({ x: Math.min(w - 1, x), y: Math.min(h - 1, y) })
  switch (rotation) {
    case 90: return bounded(y, width - x, height, width)
    case 180: return bounded(width - x, height - y, width, height)
    case 270: return bounded(height - y, x, height, width)
    default: return bounded(x, y, width, height)
  }
}

export class IosMirror {
  readonly client: WdaClient
  private readonly connectionGeneration?: number
  private readonly fixedPhoneDisplay: boolean
  private sessionId?: string
  private runnerId?: string
  private allocation = new WdaAllocation()
  private lifetime = new AbortController()
  private inputLifetime = new AbortController()
  private inputEpoch: symbol | undefined = Symbol()
  private closed = false
  private unsafe = false
  private startWork?: Promise<void>
  private closing?: Promise<void>
  private readWork?: Promise<void>
  private timer?: ReturnType<typeof setTimeout>
  private readFailures = 0
  private tail: Promise<unknown> = Promise.resolve()
  private pending = 0
  private gesture?: Gesture
  private geometry?: IosGeometry
  private video?: IosVideo
  private videoGeometry?: IosGeometry
  private onVideoGeometryChange?: () => void
  private videoWork?: Promise<void>
  private frame?: (frame: NativeFrame) => void
  private state?: (state: string) => void
  constructor(target: ITarget, startup = false) {
    if (target.transport !== 'usb' || !target.connectionId || target.key !== `ios:${target.connectionId}`) throw new Error('Invalid iOS USB target')
    const generation = target.connectionGeneration
    if (Number.isSafeInteger(generation) && (generation ?? 0) > 0) this.connectionGeneration = generation
    if (startup && !this.connectionGeneration) throw new Error('Missing iOS startup connection')
    this.client = new WdaClient(target.connectionId, startup ? this.connectionGeneration : undefined)
    this.fixedPhoneDisplay = /^iPhone\d+,\d+$/.test(target.model ?? '')
  }
  start(frame: (frame: NativeFrame) => void, state: (state: string) => void) {
    if (this.startWork) return this.startWork
    this.frame = frame; this.state = state
    this.startWork = (async () => {
      await this.openSession(this.lifetime.signal)
      await this.capture()
      this.schedule()
    })()
    return this.startWork
  }
  // A one-shot workspace capture uses the same atomic allocation and cleanup
  // as a mirror, without starting frame polling or ReplayKit.
  async workspaceSnapshot(panel: IosWdaPanel, caller: AbortSignal, verifyLayout = false): Promise<IosWdaSnapshot> {
    const signal = AbortSignal.any([caller, this.lifetime.signal])
    this.check(signal)
    if (!this.startWork) this.startWork = this.openSession(signal)
    await this.startWork
    this.check(signal)
    const { data, size, geometry, elements } = await this.readSnapshot(panel === 'layout', signal, verifyLayout)
    return { png: data.toString('base64'), ...size, rotation: geometry.rotation, screenWidth: geometry.width, screenHeight: geometry.height, elements }
  }
  ownsSession(runner: string, session: string) {
    return !this.closed && this.runnerId === runner && this.sessionId === session
  }
  async workspaceLink(request: LinkRequest, caller: AbortSignal, beforeDispatch: () => void, accepted: () => void) {
    const signal = AbortSignal.any([caller, this.lifetime.signal, this.inputLifetime.signal])
    this.check(signal)
    if (!this.startWork) this.startWork = this.openSession(signal)
    await this.startWork
    return this.enqueue(async () => {
      this.check(signal)
      const generation = request.connectionGeneration
      const status = await this.client.request('GET', '/status', undefined, signal, 5000, undefined, generation)
      if (status.value?.ready !== true || !status.sessionId || !this.ownsSession(ownershipRunner(status), status.sessionId) || this.gesture)
        throw new WdaSessionBusy()
      return runIosLinkSession(request, signal, async (method, route, body, onDispatch) => {
        const { value } = await this.client.request(method, this.path(route), body, signal, 10000, () => {
          this.check(signal)
          onDispatch?.()
        }, generation)
        if (method === 'POST' && value === null) accepted()
        return value
      }, beforeDispatch)
    })
  }
  private async openSession(signal: AbortSignal) {
    this.check(signal)
    const status = await this.client.request('GET', '/status', undefined, signal)
    this.check(signal)
    this.runnerId = ownershipRunner(status)
    if (status.sessionId) throw new WdaSessionBusy()
    // Do not cancel session creation mid-response: close waits for the bounded
    // result so it can delete exactly the session it created.
    this.allocation.begin(this.runnerId)
    const result = await this.client.request('POST', '/session', { scrcpyPlusRunnerId: this.runnerId, capabilities: { alwaysMatch: {} } })
    if (result.value?.scrcpyPlusSessionBusy || result.value?.scrcpyPlusRunnerChanged) {
      this.allocation.settled()
      if (result.value.scrcpyPlusSessionBusy) throw new WdaSessionBusy('WDA ownership changed; session already in use')
      throw new Error('WDA ownership changed; retry with a dedicated runner')
    }
    const id = result.value?.sessionId
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(id)) throw new Error('Invalid WDA session identifier')
    this.sessionId = id; this.allocation.settled()
    this.check(signal)
    await this.client.request('POST', this.path('/appium/settings'), { settings: { screenshotQuality: 0 } }, signal)
  }
  private report(state: string) {
    if (this.closed) return
    if (state === 'disconnected' || state === 'error') {
      this.inputLifetime.abort(); this.gesture = undefined
    } else if (state === 'connected' && this.inputLifetime.signal.aborted) this.inputLifetime = new AbortController()
    this.state?.(state)
  }
  private check(signal?: AbortSignal) {
    if (this.closed) throw new Error('iOS session closed')
    this.lifetime.signal.throwIfAborted(); signal?.throwIfAborted()
  }
  private path(route: string) {
    if (!this.sessionId) throw new Error('WDA session unavailable')
    return `/session/${this.sessionId}${route}`
  }
  private async readRotation(signal = this.lifetime.signal, read?: WdaInputRead): Promise<number> {
    const rotation = (await (read ? read('/rotation', signal) : this.client.request('GET', this.path('/rotation'), undefined, signal))).value?.z
    if (![0,90,180,270].includes(rotation)) throw new Error('Invalid iOS screen rotation')
    // A release or the first capture read can see the turn before the PNG.
    // Do not leave earlier keyboard or pointer commands eligible to send.
    if (this.geometry && rotation !== this.geometry.rotation) this.invalidateInputGeometry()
    return rotation
  }
  private async readGeometry(signal = this.lifetime.signal): Promise<IosGeometry> {
    const screen = (await this.client.request('GET', this.path('/wda/screen'), undefined, signal)).value
    const w = screen?.screenSize?.width, h = screen?.screenSize?.height
    if (![w,h].every(n => Number.isFinite(n) && n > 0 && n <= 16384)) throw new Error('Invalid iOS screen geometry')
    const short = Math.min(w, h), long = Math.max(w, h)
    const oriented = (rotation: number) => ({ width: rotation % 180 ? long : short, height: rotation % 180 ? short : long, rotation })
    // A queued write can run between any two WDA reads.
    if (this.geometry && !same(oriented(this.geometry.rotation), this.geometry)) this.invalidateInputGeometry()
    return oriented(await this.readRotation(signal))
  }
  private async readSnapshot(withLayout: boolean, signal: AbortSignal, verifyLayout = false) {
    const geometry = await this.readGeometry(signal)
    const encoded = (await this.client.request('GET', this.path('/screenshot'), undefined, signal)).value
    if (typeof encoded !== 'string' || encoded.length > 44 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new Error('Invalid WDA screenshot')
    const data = Buffer.from(encoded, 'base64'), size = pngSize(data)
    const mismatched = Math.abs(size.width / size.height - geometry.width / geometry.height) > 0.01
    if (mismatched) this.invalidateInputGeometry()
    const elements = withLayout
      ? parseIosLayout((await this.client.request('GET', this.path('/source?format=json'), undefined, signal, 30000)).value)
      : undefined
    // Only the desktop layout inspector overlays the tree on this PNG.
    // Keep read-only automation dumps independent of animations on screen.
    if (withLayout && verifyLayout &&
        (await this.client.request('GET', this.path('/screenshot'), undefined, signal)).value !== encoded)
      throw new CaptureGeometryChanged('iOS screen changed during capture')
    const rotation = await this.readRotation(signal)
    if (rotation !== geometry.rotation || mismatched) {
      throw new CaptureGeometryChanged('iOS screen changed during capture')
    }
    this.check(signal)
    return { data, size, geometry, elements }
  }
  private async readMirrorFrame() {
    const signal = this.lifetime.signal
    for (let attempt = 0; ; attempt++) {
      try { return await this.readSnapshot(false, signal) }
      catch (error) {
        // During rotation XCTest can return a PNG in the previous orientation.
        // Discard it and sample again on the same session. A transport failure
        // still invalidates input immediately, and no command is replayed.
        if (!(error instanceof CaptureGeometryChanged)) throw error
        this.invalidateInputGeometry()
        if (attempt >= 2) throw error
        await delay(120, undefined, { signal })
      }
    }
  }
  private capture(): Promise<void> {
    if (this.readWork) return this.readWork
    this.readWork = (async () => {
      const { data, geometry } = await this.readMirrorFrame()
      if (this.video?.rendered) return
      this.inputEpoch ??= Symbol()
      const rotation = geometry.rotation
      this.geometry = geometry
      if (this.videoGeometry && !same(this.videoGeometry, geometry)) this.onVideoGeometryChange?.()
      this.frame?.({ data, timestamp: Date.now() * 1000, format: 'png', rotation })
      this.report('connected')
    })().finally(() => { this.readWork = undefined })
    return this.readWork
  }
  private schedule(delay = this.readFailures ? 1000 : 700) {
    if (this.closed) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      const video = this.videoWork ? undefined : this.video, geometry = this.videoGeometry
      let switchingToScreenshots = false
      const read = video && geometry ? (this.fixedPhoneDisplay && this.inputEpoch
        ? this.readRotation().then(rotation => rotation !== geometry.rotation)
        : this.readGeometry().then(current => !same(current, geometry)))
        .then(async changed => {
          if (this.video !== video) return
          // An input may have seen a transient turn that already reversed.
          if (!changed) { this.inputEpoch ??= Symbol(); return }
          switchingToScreenshots = true
          await this.setVideo(false)
        }) : this.capture()
      void read.then(() => {
        if (this.readFailures) this.report('connected')
        this.readFailures = 0
        // setVideo schedules polling; leave a post-input refresh scheduled during the switch intact.
        if (!switchingToScreenshots) this.schedule()
      }, error => {
        if (this.closed) return
        console.warn('iOS frame polling failed:', error instanceof Error ? error.message : 'unknown')
        this.report('disconnected')
        // Only retry observation. Never recreate sessions or replay input writes.
        if (++this.readFailures < 3) this.schedule()
      })
    }, delay)
  }
  private refreshAfterGesture(signal: AbortSignal) {
    const refresh = () => {
      if (!signal.aborted && !this.closed && !this.video && !this.videoWork && !this.gesture) this.schedule(0)
    }
    const observing = this.videoWork || this.readWork
    if (observing) void observing.then(refresh, () => {})
    else refresh()
  }
  framePainted() { this.video?.painted?.() }
  videoDecodeFailed() {
    // The renderer has lost its display, even on a same-orientation fallback.
    this.invalidateInputGeometry()
    this.video?.decodeFailed?.()
  }
  setVideo(enabled: boolean): Promise<void> {
    this.check()
    if (this.videoWork) {
      if (!enabled) return this.videoWork.catch(() => {}).then(() => this.setVideo(false))
      return Promise.reject(new Error('iOS video transition in progress'))
    }
    if (enabled && this.video) return Promise.resolve()
    clearTimeout(this.timer)
    this.videoWork = (async () => {
      await this.readWork?.catch(() => {})
      this.check()
      if (!enabled) {
        try {
          await this.video?.close(); this.video = undefined
          await this.capture(); this.report('screenshot'); return
        } catch (error) { this.report('error'); throw error }
      }
      if (!this.sessionId || !this.geometry) throw new Error('iOS screenshot required before video')
      try {
        await this.validateGeometry(this.geometry)
      } catch (error) {
        this.check()
        // No video was allocated. Refresh the screenshot if possible, and
        // keep polling even if the device is still changing orientation.
        await this.capture().catch(() => {})
        this.check()
        this.report('video-error')
        throw Object.assign(new Error('iOS display changed; capture again', { cause: error }), { code: 'IOS_VIDEO_GEOMETRY_CHANGED' })
      }
      this.report('video-starting')
      // Preview polling may update this.geometry while broadcast setup waits
      // for a painted keyframe. Keep the capture's original basis immutable.
      const geometry = this.geometry
      const changed = Promise.withResolvers<never>()
      const displayChanged = () => Object.assign(new Error('iOS display changed; capture again'), { code: 'IOS_VIDEO_GEOMETRY_CHANGED' })
      const video = new IosVideo(this.client, this.sessionId, geometry, frame => {
        if (!this.closed && this.video === video && this.geometry && same(this.geometry, geometry)) this.frame?.(frame)
      }, () => {
        void Promise.resolve().then(async () => {
          await this.videoWork?.catch(() => {})
          if (this.closed || this.video !== video) return
          try { await this.setVideo(false); this.report('video-error') }
          catch { if (!this.closed) this.report('error') }
        })
      }, this.runnerId!)
      this.video = video
      this.videoGeometry = geometry
      this.onVideoGeometryChange = () => changed.reject(displayChanged())
      this.schedule()
      try {
        await Promise.race([video.start(), changed.promise])
        this.check()
        const current = await this.readGeometry()
        this.check()
        if (!same(current, geometry) || !same(this.geometry, geometry)) throw displayChanged()
        this.report('video')
      } catch (error) {
        try { await video.close() } catch (cleanupError) { this.report('error'); throw cleanupError }
        this.video = undefined
        if (!this.closed) {
          try { await this.capture(); this.report('video-error') }
          catch (captureError) { this.report('error'); throw captureError }
        }
        throw error
      }
    })().finally(() => {
      this.onVideoGeometryChange = undefined
      if (!this.video) this.videoGeometry = undefined
      this.videoWork = undefined
      this.schedule()
    })
    return this.videoWork
  }
  // The shared device queue can hold a command before it reaches this mirror.
  get inputRevision() { return this.inputEpoch }
  get busyForMapping() { return !!this.gesture || !!this.pending }
  private invalidateInputGeometry() {
    this.gesture = undefined
    this.inputEpoch = undefined
  }
  // A release can already be waiting for USB with its own copy of the
  // gesture. Check again at req.end, without aborting a write awaiting its reply.
  private inputGuard() {
    const epoch = this.inputEpoch
    return () => {
      if (!epoch || epoch !== this.inputEpoch) throw new StaleIosInput()
    }
  }
  async mappedForeground(signal: AbortSignal): Promise<MappedInput['app']> {
    return this.readMappedApp(signal, (route, caller) =>
      this.client.request('GET', this.path(route), undefined, caller, 2000, undefined, this.connectionGeneration))
  }
  private async readMappedApp(caller: AbortSignal, read: WdaInputRead, rotation?: number) {
    const signal = AbortSignal.any([caller, this.lifetime.signal, this.inputLifetime.signal, AbortSignal.timeout(2000)])
    const guard = this.inputGuard()
    try {
      this.check(signal)
      guard()
      if (!this.geometry || !this.sessionId || this.unsafe || !this.connectionGeneration) throw new StaleIosInput()
      if ((await read('/element/active', signal)).value !== false) throw new StaleIosInput()
      if (rotation !== undefined && await this.readRotation(signal, read) !== rotation) throw new StaleIosInput()
      const { value } = await read('/wda/activeAppInfo', signal)
      this.check(signal)
      guard()
      const name: unknown = value?.bundleId
      if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,254}$/i.test(name) ||
          !Number.isSafeInteger(value.pid) || value.pid < 1) throw new StaleIosInput()
      return { name, id: String(value.pid) }
    } catch {
      // WDA responses may include process arguments, UI data, or error details.
      throw new Error('iOS foreground unavailable')
    }
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    if (this.pending >= 64) return Promise.reject(new Error('iOS input queue full'))
    this.pending++
    const task = this.tail.then(() => { this.check(); if (this.unsafe) throw new UnsafeInputFault(); return operation() })
      .finally(() => { this.pending-- })
    this.tail = task.catch(() => {})
    return task
  }
  private async validateGeometry(expected: IosGeometry, signal?: AbortSignal, guard?: () => void) {
    this.check(signal)
    const current = await this.readGeometry(signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal)
    this.check(signal)
    guard?.()
    if (!same(current, expected)) throw new Error('iOS display changed; capture again')
    return current
  }
  private async validateTouchGeometry(expected: IosGeometry, signal: AbortSignal, guard: () => void) {
    const video = this.video
    if (!this.fixedPhoneDisplay || !video || this.videoWork) return this.validateGeometry(expected, signal, guard)
    // ReplayKit was configured from validated full-screen dimensions. During
    // that iPhone capture, /wda/screen would snapshot the status bar on every
    // release. Check orientation directly and remeasure if the capture changes.
    const rotation = await this.readRotation(AbortSignal.any([signal, this.lifetime.signal]))
    this.check(signal)
    guard()
    if (video !== this.video || this.videoWork) {
      await this.videoWork
      return this.validateGeometry(expected, signal, guard)
    }
    if (!this.geometry || !same(this.geometry, expected) || rotation !== expected.rotation) {
      throw new Error('iOS display changed; capture again')
    }
  }
  private async write(route: string, body: unknown, signal?: AbortSignal, beforeDispatch?: () => void, generation?: number,
    preflight?: { signal: AbortSignal; inspect(read: WdaInputRead): Promise<void> }) {
    this.check(signal)
    const duration = route.startsWith('/mobilerun/actions') && Array.isArray(body) ? body.reduce((sum, action) => sum + (Number(action.duration) || 0), 0) : 0
    let dispatched = false
    let cancel: (() => void) | undefined
    try {
      let requestSignal = signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal
      if (preflight) {
        // Leave the queue immediately on blur, but never cancel a dispatched
        // write just because its key mapping was stopped during the hold.
        const waiting = new AbortController()
        preflight.signal.throwIfAborted()
        cancel = () => { if (!dispatched) waiting.abort() }
        preflight.signal.addEventListener('abort', cancel, { once: true })
        requestSignal = AbortSignal.any([requestSignal, waiting.signal])
      }
      await this.client.request('POST', this.path(route), body, requestSignal,
        10000 + Math.min(10000, duration), () => {
          // The WDA queue and USB setup can outlive the original presentation.
          // Once req.end runs, a renderer reset must not discard the reply.
          beforeDispatch?.()
          dispatched = true
        }, generation, preflight?.inspect)
    } catch (error) {
      if (!dispatched || error instanceof WdaRejected) throw error
      this.unsafe = true
      throw new UnsafeInputFault()
    } finally {
      if (cancel) preflight?.signal.removeEventListener('abort', cancel)
    }
  }
  private actions(geometry: IosGeometry, points: Array<{ x: number; y: number; at: number }>, releasedAt?: number) {
    const result: Array<Record<string, unknown>> = [{ type: 'pointerDown', ...digitizerPoint(geometry, points[0]) }]
    const [start] = points
    const moved = releasedAt !== undefined && points.some(point =>
      Math.hypot((point.x - start.x) * geometry.width, (point.y - start.y) * geometry.height) >= 10)
    // A desktop drag can arrive as just a down and an up at different positions.
    // Give XCTest a sampled path even when the mouse events share a timestamp.
    if (moved && points.length === 2) {
      const [a, b] = points
      const duration = Math.max(MIN_SWIPE_DURATION_MS, b.at - a.at)
      points = [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, at: a.at + Math.round(duration / 2) }, { ...b, at: a.at + duration }]
    }
    const moves = points.slice(1).map((point, i) => ({
      type: 'pointerMove', ...digitizerPoint(geometry, point), duration: Math.max(1, Math.min(10000, point.at - points[i].at)),
    }))
    const moveDuration = moves.reduce((sum, move) => sum + move.duration, 0)
    if (moved && moveDuration < MIN_SWIPE_DURATION_MS) {
      for (const move of moves) move.duration = Math.ceil(move.duration * MIN_SWIPE_DURATION_MS / moveDuration)
    }
    result.push(...moves)
    const hold = Math.max(points.length === 1 ? 50 : 0, (releasedAt ?? points[points.length - 1].at) - points[points.length - 1].at)
    if (hold) result.push({ type: 'pause', duration: hold })
    result.push({ type: 'pointerUp' })
    return result
  }
  input(input: NativeMirrorInput, expected?: { width: number; height: number; rotation?: number }, accepted?: () => void,
    current?: () => boolean, mapped?: MappedInput) {
    const receivedAt = Date.now(), signal = this.inputLifetime.signal
    const checkDisplay = this.inputGuard()
    const guard = () => {
      checkDisplay()
      if (mapped && (!this.connectionGeneration || mapped.signal.aborted || !current?.())) throw new StaleIosInput()
    }
    return this.enqueue(async () => {
      // A late release must not complete another key or a mouse gesture.
      if (this.gesture?.mapped?.signal.aborted) this.gesture = undefined
      if (input.type === 'touch' && input.action !== 'down') {
        if (mapped?.signal !== this.gesture?.mapped?.signal) return
        if (input.action === 'cancel') { this.gesture = undefined; return }
      }
      if (mapped && (input.type !== 'touch' || input.action === 'move')) return
      this.check(signal)
      guard()
      const geometry = this.geometry
      if (!geometry) throw new Error('iOS screen unavailable')
      if ((input.type === 'touch' && input.action === 'down') || input.type === 'scroll') this.validateDisplay(expected, geometry)
      if (input.type === 'touch') {
        if (![input.x,input.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) throw new Error('Invalid iOS input position')
        if (input.action === 'down') {
          if (this.gesture) throw new Error('iOS gesture already active')
          this.gesture = { geometry: { ...geometry }, points: [{ x: input.x, y: input.y, at: receivedAt }],
            mapped: mapped && { app: { ...mapped.app }, signal: mapped.signal } }
          accepted?.(); return
        }
        const gesture = this.gesture
        if (!gesture) return
        if (receivedAt - gesture.points[0].at > 10000 || gesture.points.length >= 640) { this.gesture = undefined; throw new Error('iOS gesture too long') }
        const previous = gesture.points[gesture.points.length - 1]
        let releasedAt = receivedAt
        if (mapped) {
          this.validateDisplay(expected, gesture.geometry)
          if (input.x !== previous.x || input.y !== previous.y || mapped.app.name !== gesture.mapped?.app.name ||
              mapped.app.id !== gesture.mapped.app.id) throw new StaleIosInput()
          // Exclude the time spent waiting for the key-up foreground check.
          if (mapped.elapsedMs !== undefined) {
            if (!Number.isInteger(mapped.elapsedMs) || mapped.elapsedMs < 1 || mapped.elapsedMs > 9000) throw new StaleIosInput()
            releasedAt = previous.at + mapped.elapsedMs
          }
        }
        if (previous.x !== input.x || previous.y !== input.y) gesture.points.push({ x: input.x, y: input.y, at: receivedAt })
        if (input.action !== 'up') { accepted?.(); return }
        this.gesture = undefined
        const binding = gesture.mapped
        const validation = binding ? AbortSignal.any([signal, binding.signal]) : signal
        await this.validateTouchGeometry(gesture.geometry, validation, guard)
        await this.write('/mobilerun/actions?scale=1', this.actions(gesture.geometry, gesture.points, releasedAt), signal, guard,
          binding ? this.connectionGeneration : undefined, binding && {
            signal: binding.signal,
            inspect: async read => {
              guard()
              const app = await this.readMappedApp(binding.signal, read, gesture.geometry.rotation)
              if (app.name !== binding.app.name || app.id !== binding.app.id) throw new StaleIosInput()
              guard()
            },
          })
        this.refreshAfterGesture(signal)
      } else if (input.type === 'scroll') {
        await this.validateGeometry(geometry, signal, guard)
        const end = { x: Math.max(0, Math.min(1, input.x + input.dx / 2)), y: Math.max(0, Math.min(1, input.y + input.dy / 2)), at: 250 }
        await this.write('/mobilerun/actions?scale=1', this.actions(geometry, [{ x: input.x, y: input.y, at: 0 }, end]), signal, guard)
        this.refreshAfterGesture(signal)
      } else if (input.type === 'text') await this.text(input.text, signal, () => {
        guard()
        if (current && !current()) throw new StaleIosInput()
      })
      else await this.key(input.keyCode, signal, guard)
      accepted?.()
    }).catch(error => {
      // No GUI pointer was sent. Complete the local release so the shared
      // queue stays usable. A lost acknowledgement must still quarantine it.
      if (mapped && !(error instanceof UnsafeInputFault)) {
        if (this.gesture?.mapped?.signal === mapped.signal) this.gesture = undefined
        return
      }
      if (!(error instanceof StaleIosInput)) throw error
    })
  }
  private async text(text: string, signal?: AbortSignal, beforeDispatch?: () => void) {
    if (typeof text !== 'string' || text.length > 16384 || text.includes('\0')) throw new Error('Invalid iOS text')
    await this.write('/wda/keys', { value: [...text] }, signal, beforeDispatch)
  }
  private async key(code: number, signal?: AbortSignal, beforeDispatch?: () => void) {
    const text: Record<number, string> = { 66: '\n', 67: '\b', 61: '\t' }
    if (text[code]) return this.text(text[code], signal, beforeDispatch)
    const names: Record<number, string> = { 3: 'home', 24: 'volumeUp', 25: 'volumeDown' }
    if (!names[code]) throw new Error('Unsupported iOS key')
    await this.write('/wda/pressButton', { name: names[code] }, signal, beforeDispatch)
  }
  private validateDisplay(expected: { width: number; height: number; rotation?: number } | undefined, geometry: IosGeometry) {
    if (!expected || ![expected.width,expected.height].every(n => Number.isFinite(n) && n > 0) ||
      expected.rotation === undefined) throw new Error('Invalid iOS display')
    if (expected.rotation !== geometry.rotation || Math.abs(expected.width / expected.height - geometry.width / geometry.height) > .01)
      throw new StaleIosInput()
  }
  perform(action: InputAction, expected: { width: number; height: number; rotation?: number; generationId?: number; touchSize?: {width: number; height: number} } | undefined, signal?: AbortSignal, beforeDispatch?: () => void) {
    const guard = this.inputGuard()
    const dispatch = () => { guard(); beforeDispatch?.() }
    return this.enqueue(async () => {
      this.check(signal)
      guard()
      if (action.type === 'text') return this.text(action.text, signal, dispatch)
      if (action.type === 'key') {
        return this.key(iosKeyCodes[action.key], signal, dispatch)
      }
      const geometry = this.geometry
      if (!geometry || !expected) throw new Error('iOS display unavailable')
      this.validateDisplay(expected, geometry)
      if (expected.touchSize && (geometry.width !== expected.touchSize.width || geometry.height !== expected.touchSize.height))
        throw new StaleIosInput()
      const normalize = (x: number, y: number) => {
        if (![x,y].every(Number.isFinite) || x < 0 || x >= expected.width || y < 0 || y >= expected.height) throw new Error('Invalid iOS position')
        return { x: x / expected.width, y: y / expected.height }
      }
      const points = [{ ...normalize(action.x,action.y), at: 0 }]
      if (action.type === 'swipe') {
        if (!Number.isInteger(action.durationMs) || action.durationMs < 1 || action.durationMs > 10000) throw new Error('Invalid iOS gesture duration')
        points.push({ ...normalize(action.toX,action.toY), at: action.durationMs })
      } else if (action.type === 'scroll') {
        if (![action.dx,action.dy].every(n => Number.isFinite(n) && Math.abs(n) <= 1)) throw new Error('Invalid iOS scroll')
        points.push({ x: Math.max(0,Math.min(1,points[0].x + action.dx / 2)), y: Math.max(0,Math.min(1,points[0].y + action.dy / 2)), at: 250 })
      } else if (action.type !== 'tap') throw new Error('Unsupported iOS action')
      await this.validateGeometry(geometry, signal, guard)
      await this.write('/mobilerun/actions?scale=1', this.actions(geometry, points), signal, dispatch, expected.generationId)
    })
  }
  closingSession() {
    if (this.closed && this.runnerId && this.sessionId) return { runnerId: this.runnerId, sessionId: this.sessionId }
  }
  close(): Promise<void> {
    if (this.closing) return this.closing
    this.closed = true; this.lifetime.abort(); clearTimeout(this.timer); this.gesture = undefined
    this.closing = (async () => {
      await this.startWork?.catch(() => {})
      await this.video?.close()
      await this.videoWork?.catch(() => {})
      await this.video?.close(); this.video = undefined
      await this.tail; await this.readWork?.catch(() => {})
      const { client, owned } = this.runnerId && (this.sessionId || this.allocation.pending)
        ? await cleanupOwner(this.client, this.runnerId, this.sessionId) : { client: this.client, owned: true }
      await this.allocation.confirmCleanup(client)
      if (this.sessionId && owned) {
        try { await client.request('DELETE', this.path(''), undefined, undefined, 5000) }
        catch (error) {
          // A restarted runner no longer knows our session. Confirm that before
          // releasing ownership; an unreachable or unchanged runner must fail.
          const status = await client.request('GET', '/status', undefined, undefined, 5000)
          if (status.sessionId === this.sessionId || status.value?.ready !== true) throw error
        }
      }
      this.sessionId = undefined
    })().catch(error => { this.closing = undefined; throw error })
    return this.closing
  }
}
