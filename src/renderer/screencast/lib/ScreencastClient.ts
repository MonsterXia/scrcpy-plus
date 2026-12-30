import type { CaptureFrameMetadata, MirrorDisplay, ScreencastInputAction } from 'common/types'
import type { AutomationFrameSource } from '../../lib/AutomationFrameSource'
import store from '../store'
import H264Decoder from './H264Decoder'
import { pointerPosition } from './pointerPosition'
import { loadImage } from './util'

export type CaptureState = 'loading' | 'ready' | 'failed'
type Codec = 'JPEG' | 'H.264'
type Size = { width: number; height: number }
type Timer = ReturnType<typeof setTimeout>

const FIRST_PICTURE_TIMEOUT = 5000
const START_LIMIT = 3

interface Promotion {
  id: number
  timeout?: Timer
  completion?: Promise<void>
}

interface CaptureRun {
  generation: number
  accepting: boolean
  settled: boolean
  images: AbortController
  jpeg?: Uint8Array
  previousJpeg?: Uint8Array
  video?: VideoFrame
  decoder?: H264Decoder
  sawVideoPacket: boolean
  sawVideoPicture: boolean
  codec: Codec | null
  painted: number
  gesture?: { pointerId: number; last: NonNullable<ReturnType<typeof pointerPosition>>; crop?: string }
  retry?: Timer
  stream?: number
  promotion?: Promotion
}

export default class ScreencastClient {
  canvas = document.createElement('canvas')
  ctx = this.canvas.getContext('2d')!
  private firstPaint?: () => void
  ready = new Promise<void>(resolve => { this.firstPaint = resolve })

  private readonly unsubscribe: () => void
  private readonly unbindPointer: () => void
  private readonly stateListeners = new Set<(state: CaptureState) => void>()
  private state: CaptureState = 'loading'
  private destroyed = false
  private sessionId?: string
  private sessionPromise?: Promise<string>
  private generation = 0
  private run?: CaptureRun
  private captureTask = Promise.resolve()
  private isDrawing = false
  private displaySize: Size | null = null

  private attempts = 0
  private preferVideo = true
  private recoveredTransport = false
  private attemptedPromotion = false
  private nextPromotion = 0

  constructor(private connectKey: string, private frames?: AutomationFrameSource) {
    this.unsubscribe = main.on('captureScreen',
      (sessionId: string, generation: number, bytes: Uint8Array, metadata?: CaptureFrameMetadata) => {
        const run = this.run
        if (!run?.accepting || sessionId !== this.sessionId || generation !== run.generation) return
        if (metadata) this.receiveVideo(run, bytes, metadata)
        else this.receiveJpeg(run, bytes)
      })
    this.unbindPointer = this.bindPointer()
    void this.start()
  }

  subscribeState(listener: (state: CaptureState) => void) {
    this.stateListeners.add(listener)
    listener(this.state)
    return () => { this.stateListeners.delete(listener) }
  }

  start(automatic = false): Promise<void> {
    if (this.destroyed) return this.captureTask
    this.attempts = automatic ? this.attempts + 1 : 1
    if (this.run) this.retire(this.run)
    const run: CaptureRun = {
      generation: ++this.generation,
      accepting: false,
      settled: false,
      images: new AbortController(),
      sawVideoPacket: false,
      sawVideoPicture: false,
      codec: null,
      painted: 0,
    }
    this.run = run
    // The local queue skips superseded starts. Main owns serialization across
    // renderer lifetimes and releases the device lease independently.
    const task = this.captureTask.then(() => this.open(run)).catch(console.error)
    this.captureTask = task
    this.frames?.reset()
    this.setState('loading')
    return task
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    if (this.run) this.retire(this.run)
    this.run = undefined
    this.frames?.dispose()
    this.stateListeners.clear()
    this.unsubscribe()
    this.unbindPointer()
    this.displaySize = null
    if (this.sessionId) this.release(this.sessionId)
  }

  reportFrame() {
    return this.state === 'ready' && this.run?.painted && this.run.accepting && this.displaySize ? this.canvas : undefined
  }
  get pointing() { return !!this.run?.gesture }
  mappingDisplay(): MirrorDisplay | undefined {
    if (!this.reportFrame() || !this.run || !this.displaySize) return
    return { ...this.displaySize, rotation: 0, geometryEpoch: this.run.generation }
  }

  getCaptureStats() {
    const run = this.run
    return {
      codec: run?.codec ?? null,
      frames: run?.painted ?? 0,
      generation: this.generation,
      upgrading: Boolean(run?.promotion),
      canRetryVideo: Boolean(run?.accepting && run.settled && run.codec === 'JPEG' &&
        !run.sawVideoPicture && !run.promotion && typeof VideoDecoder !== 'undefined'),
    }
  }

  async retryVideo() {
    const run = this.run
    const id = this.sessionId
    if (!run || !id || !this.getCaptureStats().canRetryVideo) return

    this.attemptedPromotion = true
    this.preferVideo = true
    this.clearRetry(run)
    this.discardVideo(run)
    const promotion: Promotion = { id: ++this.nextPromotion }
    run.promotion = promotion
    run.stream = promotion.id
    try {
      const started = await main.retryCaptureVideo(id, run.generation, promotion.id)
      if (!run.accepting || run.promotion !== promotion) return
      if (!started) {
        await this.finishPromotion(run, false)
      } else if (run.codec !== 'H.264' && !promotion.completion) {
        promotion.timeout = setTimeout(() => {
          void this.finishPromotion(run, false)
        }, FIRST_PICTURE_TIMEOUT)
      }
    } catch (error) {
      console.error(error)
      if (run.accepting && run.promotion === promotion) await this.finishPromotion(run, false)
    }
  }

  async input(action: ScreencastInputAction) {
    const run = this.run
    if (!run?.accepting || !run.painted) throw new Error('Capture is not ready')
    const id = await this.acquire()
    if (!run.accepting) throw new Error('Capture changed')
    await main.screencastInput(id, action)
  }

  private setState(state: CaptureState) {
    if (this.state === state) return
    this.state = state
    if (state === 'failed') this.frames?.reset('error')
    for (const listener of this.stateListeners) listener(state)
  }

  private acquire() {
    return this.sessionPromise ??= main.createCaptureSession(this.connectKey).then(
      id => {
        if (this.destroyed) this.release(id)
        else this.sessionId = id
        return id
      },
      error => {
        this.sessionPromise = undefined
        throw error
      },
    )
  }

  private release(id: string) {
    this.sessionId = undefined
    // Detach now, even if start is still pending. Main waits as needed before
    // it stops the device, and owns cleanup of any held pointer gesture.
    void main.stopCaptureScreen(id).catch(console.error)
  }

  private async open(run: CaptureRun) {
    if (this.run !== run) return
    try {
      const sessionId = await this.acquire()
      if (this.run !== run) return
      run.accepting = true
      await main.startCaptureScreen(sessionId, store.scale, run.generation,
        this.preferVideo && typeof VideoDecoder !== 'undefined', !this.preferVideo)
    } catch (error) {
      console.error(error)
      if (this.run !== run) return
      this.retire(run)
      // Keep the preview on the canvas under the loading overlay. Automation
      // must drop it because this generation never finished starting.
      if (run.painted) this.frames?.reset()
      this.setState('loading')
    }
    if (this.run !== run) return
    run.settled = true
    if (run.accepting && run.painted) {
      this.attempts = 0
      if (!run.sawVideoPicture || run.codec === 'H.264') return
    }
    if (!run.accepting && this.attempts >= START_LIMIT) {
      this.setState('failed')
      return
    }
    run.retry = setTimeout(() => {
      run.retry = undefined
      if (this.run !== run) return
      if (this.attempts >= START_LIMIT) {
        this.setState('failed')
        return
      }
      if (run.sawVideoPacket) this.preferVideo = false
      void this.start(true)
    }, FIRST_PICTURE_TIMEOUT)
  }

  private clearRetry(run: CaptureRun) {
    clearTimeout(run.retry)
    run.retry = undefined
  }

  private retire(run: CaptureRun) {
    run.accepting = false
    // The main process releases any held touch with the old capture lease.
    run.gesture = undefined
    this.clearRetry(run)
    clearTimeout(run.promotion?.timeout)
    run.promotion = undefined
    run.previousJpeg = run.jpeg = undefined
    run.images.abort()
    this.discardVideo(run)
  }

  private discardVideo(run: CaptureRun) {
    const decoder = run.decoder
    run.decoder = undefined
    decoder?.destroy()
    run.video?.close()
    run.video = undefined
    run.sawVideoPicture = false
  }

  private receiveJpeg(run: CaptureRun, bytes: Uint8Array) {
    if (run.codec === 'H.264') return
    const previous = run.previousJpeg
    run.previousJpeg = run.jpeg = bytes
    void this.paintQueuedFrames()
    if (run.settled && this.preferVideo && !this.attemptedPromotion && previous &&
      (previous.length !== bytes.length || !previous.every((byte, index) => byte === bytes[index]))) {
      void this.retryVideo()
    }
  }

  private receiveVideo(run: CaptureRun, bytes: Uint8Array, metadata: CaptureFrameMetadata) {
    if (metadata.promotion !== run.stream) return
    run.sawVideoPacket = true
    if (metadata.codec === 'error') {
      this.videoFailed(run, true)
      return
    }
    if (!metadata.config) run.sawVideoPicture = true
    if (!run.decoder) {
      const decoder = new H264Decoder(frame => {
        if (!run.accepting || run.decoder !== decoder) {
          frame.close()
          return
        }
        run.video?.close()
        run.video = frame
        void this.paintQueuedFrames()
      }, () => {
        if (run.accepting && run.decoder === decoder) this.videoFailed(run, false)
      })
      run.decoder = decoder
    }
    run.decoder.push(bytes, { ...metadata, timestamp: metadata.timestamp || 0 })
  }

  private videoFailed(run: CaptureRun, transport: boolean) {
    if (run.promotion && run.codec !== 'H.264') {
      void this.finishPromotion(run, false)
      return
    }
    if (!this.preferVideo) return
    if (transport && !this.recoveredTransport) {
      this.recoveredTransport = true
      console.warn('Native video stream interrupted; retrying H.264 once')
    } else {
      console.error('Native video failed; restarting in JPEG compatibility mode')
      this.preferVideo = false
    }
    void this.start()
  }

  private finishPromotion(run: CaptureRun, commit: boolean): Promise<void> {
    const promotion = run.promotion
    const id = this.sessionId
    if (!run.accepting || !promotion || !id) return Promise.resolve()
    if (promotion.completion) return promotion.completion
    clearTimeout(promotion.timeout)
    if (!commit) {
      run.stream = undefined
      this.discardVideo(run)
      run.sawVideoPacket = false
    }
    promotion.completion = main.finishCaptureVideo(id, run.generation, promotion.id, commit)
      .catch(console.error)
      .finally(() => {
        if (run.promotion === promotion) run.promotion = undefined
      })
    return promotion.completion
  }

  private async paintQueuedFrames() {
    if (this.isDrawing) return
    this.isDrawing = true
    try {
      // A run has at most one waiting frame per codec. A decoded video frame
      // owns its bitmap until this loop finishes painting or discards it.
      for (let run = this.run; run?.accepting && (run.video || run.jpeg); run = this.run) {
        const video = run.video
        try {
          if (video) {
            const decoder = run.decoder
            run.video = undefined
            await this.present(run, video, video.displayWidth, video.displayHeight, 'H.264',
              () => run.decoder === decoder)
          } else {
            const bytes = run.jpeg!
            run.jpeg = undefined
            if (run.codec !== 'H.264') await this.decodeJpeg(run, bytes)
          }
        } catch (error) {
          console.error(error)
        } finally {
          video?.close()
        }
      }
    } finally {
      this.isDrawing = false
    }
  }

  private async decodeJpeg(run: CaptureRun, bytes: Uint8Array) {
    const payload = bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : Uint8Array.from(bytes)
    const url = URL.createObjectURL(new Blob([payload], { type: 'image/jpeg' }))
    const signal = run.images.signal
    let image: HTMLImageElement
    try {
      image = await loadImage(url, signal)
    } catch (error) {
      if (signal.aborted) return
      throw error
    } finally {
      URL.revokeObjectURL(url)
    }
    await this.present(run, image, image.naturalWidth, image.naturalHeight, 'JPEG')
  }

  private async present(run: CaptureRun, image: CanvasImageSource, width: number, height: number,
    codec: Codec, ownsFrame = () => true) {
    if (!run.accepting || !ownsFrame()) return
    const { canvas, ctx } = this
    let display = this.displaySize
    if (!run.painted || !display || canvas.width !== width || canvas.height !== height) {
      // Retire the old coordinate space *before* asking for the new touch
      // grid. A slow, rejected or invalid reply must leave input suspended.
      this.cancelGesture(run)
      this.displaySize = null
      if (run.painted) this.frames?.reset()
      if (canvas.dataset) {
        canvas.dataset.cropDisplay = ''
        if (canvas.dataset.crop !== undefined) canvas.dataset.crop = ''
      }
      const size = await main.getDisplaySize(this.connectKey)
      if (!run.accepting || !ownsFrame()) return
      if (!Number.isInteger(size.width) || !Number.isInteger(size.height) ||
        size.width <= 0 || size.height <= 0) return
      display = size
    }

    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0)
    if (!this.displaySize) {
      this.displaySize = display
      if (canvas.dataset) canvas.dataset.cropDisplay = `${display.width}x${display.height}`
    }
    // A late first frame can still recover a live stream after the timeout.
    if (this.state === 'failed' || (run.codec && run.codec !== codec)) this.frames?.reset()
    this.frames?.presented()
    run.codec = codec
    run.painted++
    if (run.settled) this.attempts = 0
    if (codec === 'H.264') {
      run.jpeg = run.previousJpeg = undefined
      if (run.promotion) void this.finishPromotion(run, true)
    }
    if (codec === 'H.264' || !run.sawVideoPicture) this.clearRetry(run)
    this.setState('ready')
    this.firstPaint?.()
    this.firstPaint = undefined
  }

  private cancelGesture(run: CaptureRun) {
    if (!run.gesture) return
    const { pointerX, pointerY } = run.gesture.last
    run.gesture = undefined
    void Promise.resolve(main.touchUp(this.connectKey, pointerX, pointerY, 'cancel')).catch(console.error)
  }

  private bindPointer() {
    const { canvas, connectKey } = this
    const position = (run: CaptureRun, event: PointerEvent) => {
      const point = pointerPosition(canvas, this.displaySize, event)
      if (run.gesture?.crop !== canvas.dataset?.crop || canvas.dataset?.cropEditing !== undefined ||
        (!point && run.gesture?.crop !== undefined)) {
        this.cancelGesture(run)
        return null
      }
      return point
    }
    const release = (event: PointerEvent) => {
      const run = this.run
      if (!run?.gesture || event.pointerId !== run.gesture.pointerId) return
      if (event.type === 'pointercancel' || event.type === 'lostpointercapture') return this.cancelGesture(run)
      const previous = run.gesture.last
      const point = position(run, event) ?? previous
      if (!run.gesture) return
      run.gesture = undefined
      if (event.type === 'pointerup' && (point.pointerX !== previous.pointerX || point.pointerY !== previous.pointerY)) {
        void Promise.resolve(main.touchMove(connectKey, point.pointerX, point.pointerY)).catch(console.error)
      }
      void Promise.resolve(main.touchUp(connectKey, point.pointerX, point.pointerY, this.displaySize ?? undefined)).catch(console.error)
    }
    const handlers = {
      pointerdown: (event: PointerEvent) => {
        const run = this.run
        if (!run?.accepting || !run.painted || run.gesture || event.isPrimary === false) return
        if (event.button !== 0 && event.button !== undefined) return
        const point = pointerPosition(canvas, this.displaySize, event, false)
        if (!point) return
        run.gesture = { pointerId: event.pointerId, last: point, crop: canvas.dataset?.crop }
        if (run.gesture.crop !== undefined) canvas.setPointerCapture?.(event.pointerId)
        void Promise.resolve(main.touchDown(connectKey, point.pointerX, point.pointerY, this.displaySize ?? undefined)).catch(console.error)
      },
      pointermove: (event: PointerEvent) => {
        const run = this.run
        if (!run?.gesture || run.gesture.pointerId !== event.pointerId) return
        const point = position(run, event)
        if (!point) return
        run.gesture.last = point
        void Promise.resolve(main.touchMove(connectKey, point.pointerX, point.pointerY)).catch(console.error)
      },
      pointerup: release,
      pointerleave: release,
      pointercancel: release,
      lostpointercapture: release,
    }
    for (const [type, handler] of Object.entries(handlers)) canvas.addEventListener(type, handler as EventListener)
    return () => {
      for (const [type, handler] of Object.entries(handlers)) canvas.removeEventListener(type, handler as EventListener)
    }
  }
}
