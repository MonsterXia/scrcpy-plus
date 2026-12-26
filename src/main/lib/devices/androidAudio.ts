// SPDX-License-Identifier: MIT
import type { DeviceSoundPacket, SoundState } from 'common/androidAudio'
import type { AndroidMirror } from './android'
import { readPlayback } from './androidPlayback'

export class AndroidAudio {
  private controller?: AbortController
  private closing?: Promise<void>
  private sequence = 0
  private pending = new Set<number>()
  private state: SoundState = 'off'

  constructor(private publish: (state: SoundState) => void,
    private send: (data: Uint8Array, sequence: number) => void,
    private record?: (packet: DeviceSoundPacket) => void) {}

  get source() {
    return this.state === 'playing' || this.state === 'quiet' ? this.controller?.signal : undefined
  }

  private update(state: SoundState) {
    if (state === this.state) return
    this.state = state
    this.publish(state)
  }

  start(mirror: AndroidMirror) {
    if (this.controller) return
    const owner = this.controller = new AbortController()
    this.update('starting')
    // Serialize teardown and restart even if the user quickly toggles playback.
    const task = (this.closing ?? Promise.resolve()).then(async () => {
      if (owner.signal.aborted) return
      let received = false
      let silentBytes = 0
      const timeout = () => owner.abort()
      let watchdog = setTimeout(timeout, 20000)
      let result: SoundState = 'unavailable'
      try {
        result = await readPlayback(mirror, owner.signal, packet => {
          if (this.controller !== owner || owner.signal.aborted) return
          const { data, timestamp } = packet
          if (!data.length || data.length > 4096 || data.length % 4 || !Number.isSafeInteger(timestamp) || timestamp < 0)
            throw Error('Invalid device audio')
          received = true
          clearTimeout(watchdog)
          watchdog = setTimeout(timeout, 5000)
          silentBytes = data.some(value => value !== 0) ? 0 : silentBytes + data.length
          this.update(silentBytes >= 48000 * 4 * 2 ? 'quiet' : 'playing')
          this.record?.(packet)
          if (this.pending.size >= 8) return
          this.pending.add(++this.sequence)
          this.send(data, this.sequence)
        })
      } catch { result = received ? 'interrupted' : 'unavailable' }
      finally {
        clearTimeout(watchdog)
        owner.abort()
        if (this.controller === owner) {
          this.controller = undefined
          this.pending.clear()
          this.update(result)
        }
      }
    })
    this.closing = task
    void task.then(() => { if (this.closing === task) this.closing = undefined })
  }

  ack(sequence: number) { this.pending.delete(sequence) }

  stop(interrupted = false) {
    const owner = this.controller
    this.controller = undefined
    owner?.abort()
    this.pending.clear()
    this.update(owner && interrupted ? 'interrupted' : 'off')
    return this.closing
  }
}
