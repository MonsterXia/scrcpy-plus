// SPDX-License-Identifier: MIT
import type { DeviceSoundPacket } from 'common/androidAudio'
import { audioCluster } from './androidMatroska'

// Stereo signed 16-bit PCM. Keep the cursor in samples, rounding only at
// Matroska boundaries. Both scrcpy streams report device monotonic µs.
export class RecordingSound {
  private cursor = 0
  private previous?: number
  private buffered: DeviceSoundPacket[] = []
  private origin?: number
  audible = false

  constructor(private write: (chunk: Buffer, end: number) => void) {}

  begin(timestamp: number) {
    this.origin = timestamp
    const pending = this.buffered
    this.buffered = []
    for (const packet of pending) this.push(packet, 0)
  }

  push(packet: DeviceSoundPacket, elapsed: number) {
    const { timestamp, data } = packet
    if (this.origin === undefined) {
      // Audio may arrive before the IDR covering the same point in time.
      if (this.buffered.length >= 64) this.buffered.shift()
      this.buffered.push({ timestamp, data: data.slice() })
      return
    }
    const us = timestamp - this.origin
    const position = Math.round(us * 48 / 1000)
    if (position + data.length / 4 <= 0 && this.previous === undefined) return
    if (Math.abs(us / 1000 - elapsed) > 5000 || (this.previous !== undefined && timestamp < this.previous))
      throw Error('Incompatible audio clock')
    this.previous = timestamp
    const delta = position - this.cursor
    if (delta > 48000 * 5) throw Error('Audio clock jumped')
    // Preserve real pauses, but absorb sub-millisecond capture jitter.
    const adjust = this.cursor === 0 || Math.abs(delta) >= 48 ? delta : 0
    const samples = data.subarray(Math.max(0, -adjust) * 4)
    if (!samples.length) return
    const payload = adjust > 0 ? Buffer.concat([Buffer.alloc(adjust * 4), samples]) : samples
    const start = Math.round(this.cursor / 48)
    this.cursor += payload.length / 4
    this.audible ||= samples.some(value => value !== 0)
    this.write(audioCluster(start, payload), Math.ceil(this.cursor / 48))
  }
}
