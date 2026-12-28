// SPDX-License-Identifier: MIT
// scrcpy raw audio is signed 16-bit little-endian PCM, interleaved stereo.
export class DevicePlayer {
  private next = 0
  private nodes = new Set<AudioBufferSourceNode>()
  private muted = false
  private readonly output: GainNode

  constructor(private context: AudioContext) {
    // Only the local playback graph sees the gain. Recording uses the original PCM.
    this.output = context.createGain()
    this.output.connect(context.destination)
  }

  volume(value: number) {
    if (!Number.isInteger(value) || value < 0 || value > 100) throw new RangeError('Invalid playback volume')
    this.output.gain.value = value / 100
  }

  play(data: Uint8Array) {
    if (this.muted) return
    if (this.context.state !== 'running') throw Error('Playback interrupted')
    const now = this.context.currentTime
    if (this.next - now > 0.25 || this.nodes.size >= 32) this.flush()
    const samples = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const buffer = this.context.createBuffer(2, data.byteLength / 4, 48000)
    for (let channel = 0; channel < 2; channel++) {
      const values = buffer.getChannelData(channel)
      for (let i = 0; i < values.length; i++)
        values[i] = samples.getInt16(i * 4 + channel * 2, true) / 32768
    }
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.connect(this.output)
    source.onended = () => { this.nodes.delete(source); source.disconnect() }
    this.nodes.add(source)
    if (this.next <= now) this.next = now + 0.06
    source.start(this.next)
    this.next += buffer.duration
  }

  mute(value: boolean) {
    this.muted = value
    if (value) this.flush()
  }

  private flush() {
    for (const node of this.nodes) {
      node.onended = null
      node.disconnect()
      try { node.stop() } catch { /* already stopped */ }
    }
    this.nodes.clear()
    this.next = 0
  }

  close() {
    this.flush()
    this.output.disconnect()
    void this.context.close().catch(() => {})
  }
}
