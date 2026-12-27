// SPDX-License-Identifier: MIT
import type Emitter from '@scrcpy-plus/utilities/Emitter'

type CaptureRequest = (
  api: 'startCaptureScreen' | 'stopCaptureScreen',
  args: { options?: { scale?: number } },
  timeout?: number,
  onDispatch?: () => void
) => Promise<{ sessionId: number }>

export default class ScreenCapture {
  private listener?: (id: number, frame: Buffer) => void

  constructor(private readonly events: Emitter, private readonly request: CaptureRequest) {}

  async start(deliver: (frame: Buffer) => void, options: { scale?: number }, onDispatch?: () => void) {
    const scale = options.scale
    if (scale !== undefined && (scale <= 0 || scale >= 1)) delete options.scale

    const { sessionId } = await this.request('startCaptureScreen', { options }, undefined, onDispatch)
    // Concurrent starts acquire the listener in acknowledgement order.
    if (this.listener) throw new Error('Capture screen is already started')
    this.listener = (id, frame) => {
      if (id === sessionId) deliver(frame)
    }
    this.events.on('message', this.listener)
  }

  async stop() {
    const stopping = this.listener
    await this.request('stopCaptureScreen', {}, 3000)
    if (this.listener === stopping) this.detach()
  }

  detach() {
    if (!this.listener) return
    this.events.off('message', this.listener)
    this.listener = undefined
  }
}
