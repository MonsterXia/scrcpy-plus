// Only raised before a device write. A stale gesture can be rejected without
// treating it as a press whose acknowledgement was lost.
export class DisplayChangedBeforeInput extends Error {}

export interface NativeFrame {
  width?: number
  height?: number
  format?: 'png'
  rotation?: number
  geometryEpoch?: number
  data: Uint8Array
  timestamp: number
  config?: boolean
  keyFrame?: boolean
  reset?: boolean
  // Main process only. The recorder and frame gate reuse the stream parse.
  h264?: H264Packet
}
export function h264Units(data: Uint8Array) {
  const result: Array<{ type: number; data: Uint8Array }> = []
  let start = -1, body = -1
  for (let i = 0; i + 3 < data.length; i++) {
    if (data[i] || data[i + 1]) continue
    const n = data[i + 2] === 1 ? 3 : data[i + 2] === 0 && data[i + 3] === 1 ? 4 : 0
    if (!n) continue
    if (start >= 0) result.push({ type: data[body] & 31, data: new Uint8Array(data.subarray(start, i)) })
    start = i; body = i + n; i += n - 1
  }
  if (start >= 0) result.push({ type: data[body] & 31, data: new Uint8Array(data.subarray(start)) })
  return result
}
interface H264Packet {
  units: ReturnType<typeof h264Units>
  changed: boolean
  configuration?: Uint8Array
}
// SPS/PPS can arrive separately or in-band with a slice. Inspect them before
// backpressure or a missing keyframe can hide a configuration change.
export class H264Stream {
  private sps?: Uint8Array
  private pps?: Uint8Array
  private configuration?: Uint8Array
  inspect(data: Uint8Array): H264Packet | undefined {
    if (data.byteLength > 8 * 1024 * 1024) return
    const units = h264Units(data)
    let changed = false
    for (const unit of units) {
      if (unit.type !== 7 && unit.type !== 8) continue
      const previous = unit.type === 7 ? this.sps : this.pps
      if (previous?.length === unit.data.length && previous.every((byte, i) => byte === unit.data[i])) continue
      changed = true
      if (unit.type === 7) this.sps = unit.data
      else this.pps = unit.data
    }
    if (changed && this.sps && this.pps) {
      this.configuration = new Uint8Array(this.sps.length + this.pps.length)
      this.configuration.set(this.sps); this.configuration.set(this.pps, this.sps.length)
    }
    return { units, changed, configuration: this.configuration }
  }
}
// At most two unacknowledged frames per window. After loss, wait for a keyframe
// and prepend the last configuration, rather than decoding an incomplete GOP.
export class FrameGate {
  private pending = new Set<number>()
  private sequence = 0
  private display?: { first: number; epoch: number }
  private stream = new H264Stream()
  private waitingForKey = true
  push({ h264, ...frame }: NativeFrame) {
    if (frame.format === 'png') {
      if (frame.data.byteLength > 32 * 1024 * 1024 || this.pending.size >= 2) return undefined
      const sequence = ++this.sequence; this.pending.add(sequence)
      return { ...frame, sequence }
    }
    const packet = h264 ?? this.stream.inspect(frame.data)
    if (!packet) return undefined
    if (packet.changed || frame.reset) this.waitingForKey = true
    if (frame.config) return undefined
    const keyFrame = frame.keyFrame || packet.units.some(unit => unit.type === 5)
    if (this.pending.size >= 2) { this.waitingForKey = true; return undefined }
    if (this.waitingForKey && (!keyFrame || !packet.configuration)) return undefined
    const reset = this.waitingForKey
    this.waitingForKey = false
    const sequence = ++this.sequence; this.pending.add(sequence)
    if (frame.geometryEpoch !== undefined && frame.geometryEpoch !== this.display?.epoch)
      this.display = { first: sequence, epoch: frame.geometryEpoch }
    return { ...frame, keyFrame, sequence, configuration: reset ? packet.configuration : undefined, reset }
  }
  ack(sequence: number) {
    this.pending.delete(sequence)
    // WebCodecs can paint after the packet slot has been released. An old
    // decoder cannot acknowledge the first draw of the new geometry.
    if (this.display && sequence >= this.display.first && sequence <= this.sequence) return this.display.epoch
  }
  reset(clearConfiguration = false) {
    this.pending.clear(); this.waitingForKey = true; this.display = undefined
    if (clearConfiguration) this.stream = new H264Stream()
  }
}
