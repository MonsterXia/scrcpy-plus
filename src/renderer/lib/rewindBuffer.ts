// SPDX-License-Identifier: MIT
import { columnHeight, columnWidth, frameInterval } from '../../common/mergedVideo'
import { SilentWebm, webmDuration } from '../../common/silentWebm'

const windowMs = 30_000
const frameLimit = 300
const byteLimit = 16 * 1024 * 1024
// Any frame may become the first one after trimming. Leave room for the
// file header and cluster within SilentWebm's 8 MiB chunk limit.
const packetLimit = 8 * 1024 * 1024 - 256

interface Frame { ms: number; vp8: Uint8Array }
export interface RewindClip { frames: Frame[]; duration: number }

export interface RewindStill {
  vp8: Uint8Array
  delta: number
  signal: AbortSignal
}

// Associate host capture instants with the existing packets. A freeze rebases
// the playback clock, but never moves wall time or exports it with the clip.
const instants = new WeakMap<Frame, number>()
const previews = new WeakMap<Frame, AbortController>()

export function nearestRewind(clip: RewindClip, at: number): RewindStill | 'empty' | 'unknown' | 'outside' {
  const { frames } = clip
  if (!frames.length) return 'empty'
  if (!Number.isSafeInteger(at) || at < 0) return 'unknown'
  const first = instants.get(frames[0])
  const tail = clip.duration - frames[frames.length - 1].ms
  if (first === undefined || !Number.isSafeInteger(tail) || tail <= 0) return 'unknown'
  let last = -1
  let best = frames[0]
  let delta = Infinity
  for (const frame of frames) {
    const host = instants.get(frame)
    if (host === undefined || !Number.isSafeInteger(host) || host < 0 || host < last) return 'unknown'
    // A clock correction is not a gap in the recording.
    if (Math.abs((host - first) - (frame.ms - frames[0].ms)) > frameInterval) return 'unknown'
    if (Math.abs(host - at) < Math.abs(delta)) {
      best = frame
      delta = host - at
    }
    last = host
  }
  if (at < first || at >= last + Math.min(frameInterval, tail)) return 'outside'
  const lifetime = previews.get(best) ?? new AbortController()
  previews.set(best, lifetime)
  return { vp8: best.vp8, delta, signal: lifetime.signal }
}

export function releaseRewindFrame(frame: Frame) {
  previews.get(frame)?.abort()
  instants.delete(frame)
  frame.vp8.fill(0)
}

function clock(value: number) {
  if (!Number.isFinite(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER)
    throw Error('Invalid rewind time')
  return Math.floor(value)
}

export class RewindBuffer {
  private frames: Frame[] = []
  private bytes = 0
  private earliest = 0

  private evict() {
    const frame = this.frames.shift()!
    this.bytes -= frame.vp8.byteLength
    releaseRewindFrame(frame)
  }

  clear() {
    while (this.frames.length) this.evict()
    this.earliest = 0
  }

  prune(nowMs: number) {
    // A delayed encoder callback must not restore an already expired frame.
    this.earliest = Math.max(this.earliest, clock(nowMs) - windowMs)
    while (this.frames.length && this.frames[0].ms < this.earliest) this.evict()
  }

  at(host: number, nowMs: number) {
    this.prune(nowMs)
    const duration = Math.max((this.frames.at(-1)?.ms ?? 0) + 1, Math.floor(nowMs))
    return nearestRewind({ frames: this.frames, duration }, host)
  }

  append(timestampMs: number, vp8: Uint8Array, host?: number) {
    const ms = clock(timestampMs)
    if (!(vp8 instanceof Uint8Array) || !vp8.byteLength || vp8.byteLength > packetLimit)
      throw Error('Invalid rewind packet')
    if (ms < this.earliest) return
    if (ms <= (this.frames.at(-1)?.ms ?? -1)) throw Error('Rewind clock did not advance')
    this.prune(ms + 1) // Even an immediate freeze gives the newest frame 1 ms.
    while (this.frames.length >= frameLimit || this.bytes + vp8.byteLength > byteLimit) this.evict()
    // Copy only the view. A packet could otherwise retain a large backing
    // allocation, including bytes unrelated to the selected device.
    const frame = { ms, vp8: new Uint8Array(vp8) }
    if (host !== undefined) instants.set(frame, host)
    this.frames.push(frame)
    this.bytes += vp8.byteLength
  }

  freeze(nowMs: number): RewindClip | undefined {
    this.prune(nowMs)
    const frames = this.frames
    if (!frames.length) return
    const start = frames[0].ms
    const last = frames[frames.length - 1].ms
    const tail = Math.max(1, Math.min(frameInterval, Math.floor(nowMs) - last))
    this.frames = []
    this.bytes = 0
    this.earliest = 0
    for (const frame of frames) frame.ms -= start
    return { frames, duration: last - start + tail }
  }
}

export function frameEnd(clip: RewindClip, last: number) {
  return Math.min(clip.frames[last].ms + frameInterval, clip.frames[last + 1]?.ms ?? clip.duration)
}

export function trimRewind(clip: RewindClip, first: number, last: number) {
  const { frames } = clip
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last < first || last >= frames.length)
    throw Error('Invalid rewind range')
  const start = frames[first].ms
  const duration = frameEnd(clip, last) - start
  const mux = new SilentWebm(columnWidth, columnHeight)
  // Each VP8 packet is independently decodable. Never mux the unselected
  // prefix or suffix, including when exporting a single frame.
  const chunks = frames.slice(first, last + 1).map(({ ms, vp8 }) => mux.frame(vp8, ms - start, true))
  const webm = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0))
  let position = 0
  for (const chunk of chunks) {
    webm.set(chunk, position)
    position += chunk.byteLength
  }
  const patch = webmDuration(duration)
  webm.set(patch.bytes, patch.offset)
  return { webm, duration }
}
