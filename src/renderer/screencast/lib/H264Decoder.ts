import { h264Units, nalPayload, sameParameterSet } from '../../../common/h264'

export interface H264Metadata {
  timestamp: number
  config?: boolean
  keyFrame?: boolean
}

export default class H264Decoder {
  private decoder?: VideoDecoder
  private sps?: Uint8Array
  private pps?: Uint8Array
  private codec?: string
  private waitingForKey = true
  private destroyed = false
  constructor(
    private output: (frame: VideoFrame) => void,
    private error: (error: Error) => void,
    private onReset?: () => void,
  ) {}
  push(data: Uint8Array, metadata: H264Metadata) {
    if (this.destroyed) return
    try {
      const units = h264Units(data)
      // Validate within each NAL before replacing any parameter sets. A later
      // Annex-B start code may belong to a different NAL in the same packet.
      if (units.some(unit => unit.type === 7 && nalPayload(unit.data).length < 4)) {
        throw new Error('Truncated H.264 SPS')
      }
      for (const unit of units) {
        if (unit.type !== 7 && unit.type !== 8) continue
        const previous = unit.type === 7 ? this.sps : this.pps
        if (sameParameterSet(previous, unit.data)) continue
        this.retire()
        if (unit.type === 7) {
          this.sps = Uint8Array.from(unit.data)
          this.codec = 'avc1.' + Array.from(nalPayload(unit.data).subarray(1, 4))
            .map((b) => b.toString(16).padStart(2, '0')).join('')
        } else this.pps = Uint8Array.from(unit.data)
      }
      if (metadata.config || !this.codec || !this.sps || !this.pps) return
      const key = metadata.keyFrame || units.some((unit) => unit.type === 5)
      if (this.decoder && this.decoder.decodeQueueSize >= 4) this.retire()
      if (this.waitingForKey && !key) return
      if (!this.decoder) {
        const decoder = new VideoDecoder({
          output: (frame) => {
            if (this.destroyed || this.decoder !== decoder) frame.close()
            else this.output(frame)
          },
          error: (error) => {
            if (this.destroyed || this.decoder !== decoder) return
            this.reset()
            this.error(error)
          },
        })
        this.decoder = decoder
        decoder.configure({ codec: this.codec, optimizeForLatency: true })
      }
      let chunkData = data
      if (this.waitingForKey) {
        chunkData = new Uint8Array(this.sps.length + this.pps.length + data.length)
        chunkData.set(this.sps)
        chunkData.set(this.pps, this.sps.length)
        chunkData.set(data, this.sps.length + this.pps.length)
      }
      this.decoder.decode(new EncodedVideoChunk({
        type: key ? 'key' : 'delta', timestamp: metadata.timestamp, data: chunkData,
      }))
      this.waitingForKey = false
    } catch (error) {
      this.reset()
      this.error(error as Error)
    }
  }
  private retire() {
    if (!this.decoder) return
    this.reset()
    this.onReset?.()
  }
  private reset() {
    if (this.decoder?.state !== 'closed') this.decoder?.close()
    this.decoder = undefined
    this.waitingForKey = true
  }
  destroy() {
    this.destroyed = true
    this.reset()
    this.sps = this.pps = undefined
  }
}
