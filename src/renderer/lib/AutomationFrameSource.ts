import type { FrameMetadata, FrameMethod, FrameResponse, FrameState } from '../../common/automation/frames'
import type { MirrorDisplay } from '../../common/types'
import { columnWidth, columnHeight } from '../../common/mergedVideo'
import { cameraWidth, cameraHeight } from '../../common/virtualCamera'
interface FrameRequest { requestId: string; method: FrameMethod; comparison?: boolean }
interface FramePort {
  on(channel: string, listener: (value: FrameRequest) => void): () => void
  automationFrameState(state: FrameState): Promise<unknown>
  automationFrameResult(requestId: string, result: FrameResponse): Promise<unknown>
}
// Only presented mirror pixels are captured. Toolbar, window chrome and
// placeholders never enter the automation observation stream.
export class AutomationFrameSource {
  private generation = 1
  private sequence = 0
  private latest?: FrameMetadata
  private presentedPng?: Blob
  private disposed = false
  // An in-flight comparison must never block a workflow observation,
  // including while a cancelled PNG finishes encoding.
  private encoding = new Set<boolean>()
  private unsubscribe: () => void
  constructor(private port: FramePort, private canvas: () => HTMLCanvasElement | null, private now = Date.now) {
    this.unsubscribe = port.on('automationFrameRequest', request => this.respond(request))
  }
  presented(display?: MirrorDisplay, png?: Blob) {
    const canvas = this.canvas()
    if (this.disposed || !canvas || !canvas.width || !canvas.height) return
    const { rotation = 0, geometryEpoch } = display ?? {}
    const previous = this.latest
    this.presentedPng = png
    // Bitmap is already oriented. Device rotation also invalidates old input
    // references when an iPhone turns 180 degrees without changing dimensions.
    this.latest = { sequence: ++this.sequence, capturedAt: this.now(), width: canvas.width, height: canvas.height,
      rotation, generation: this.generation, ...(geometryEpoch !== undefined && { geometryEpoch }) }
    if (!previous || previous.width !== canvas.width || previous.height !== canvas.height ||
        previous.rotation !== rotation || previous.geometryEpoch !== geometryEpoch)
      this.report({ state: 'presented', metadata: this.latest })
  }
  reset(state: 'starting' | 'error' | 'disconnected' = 'starting') {
    this.generation++; this.latest = undefined; this.presentedPng = undefined
    this.report({ state })
  }
  private report(state: FrameState) { if (!this.disposed) void this.port.automationFrameState(state).catch(() => {}) }
  private async respond(request: FrameRequest) {
    if (this.disposed) return
    let result: FrameResponse = { ok: false, code: 'UNAVAILABLE' }
    const comparison = request.comparison === true
    const canvas = this.canvas(), meta = this.latest && { ...this.latest }
    if (canvas && meta && request.method === 'metadata') {
      result = { ok: true, metadata: meta }
    } else if (canvas && meta && (request.method === 'video' || request.method === 'camera') &&
        canvas.width === meta.width && canvas.height === meta.height) {
      // Scale before crossing IPC. Read only the device bitmap, never the surrounding document.
      try {
        const width = request.method === 'camera' ? cameraWidth : columnWidth
        const height = request.method === 'camera' ? cameraHeight : columnHeight
        const context = new OffscreenCanvas(width, height).getContext('2d', { alpha: false })!
        const scale = Math.min(width / meta.width, height / meta.height)
        const w = meta.width * scale, h = meta.height * scale
        context.drawImage(canvas, (width - w) / 2, (height - h) / 2, w, h)
        const pixels = context.getImageData(0, 0, width, height)
        result = { ok: true, metadata: meta, rgba: new Uint8Array(pixels.data.buffer) }
      } catch { result = { ok: false, code: 'INTERNAL' } }
    } else if (!this.encoding.has(comparison) && canvas && meta && request.method === 'capture') {
      this.encoding.add(comparison)
      try {
        result = { ok: true, metadata: meta }
        // WDA already provided the exact bitmap drawn 1:1. Re-encoding it
        // on a low-FPS canvas can exceed the frame freshness budget.
        const blob = this.presentedPng ?? await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Encoding failed')), 'image/png'))
        if (blob.size > 32 * 1024 * 1024) throw new Error('Image too large')
        result.png = new Uint8Array(await blob.arrayBuffer())
        if (this.generation !== meta.generation || this.latest?.geometryEpoch !== meta.geometryEpoch)
          result = { ok: false, code: 'UNAVAILABLE' }
      } catch { result = { ok: false, code: 'INTERNAL' } }
      finally { this.encoding.delete(comparison) }
    }
    if (!this.disposed) await this.port.automationFrameResult(request.requestId, result).catch(() => {})
  }
  dispose() {
    if (this.disposed) return
    this.reset('disconnected'); this.disposed = true; this.unsubscribe()
  }
}
