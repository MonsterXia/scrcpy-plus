// SPDX-License-Identifier: MIT
import { columnHeight, columnWidth, frameInterval } from '../../common/mergedVideo'
import { encodeKeyFrame } from './encodeKeyFrame'
import { RewindBuffer } from './rewindBuffer'

// One sampler belongs to one opt-in on one mirror document. Never queue a
// second encode or retain a source bitmap while the first one is pending.
export function startRewind(capture: () => HTMLCanvasElement | undefined, failed: () => void) {
  const buffer = new RewindBuffer()
  const surface = new OffscreenCanvas(columnWidth, columnHeight)
  const context = surface.getContext('2d', { alpha: false })
  if (!context) throw Error('Cannot create rewind canvas')
  let busy = false
  let stopped = false

  async function sample() {
    if (stopped) return
    const now = performance.now()
    buffer.prune(now)
    if (busy) return
    busy = true
    try {
      const host = Date.now()
      const image = capture()
      if (!image?.width || !image.height) throw Error('Mirror frame unavailable')
      const scale = Math.min(columnWidth / image.width, columnHeight / image.height)
      const w = image.width * scale, h = image.height * scale
      context!.clearRect(0, 0, columnWidth, columnHeight)
      context!.drawImage(image, (columnWidth - w) / 2, (columnHeight - h) / 2, w, h)
      const packet = await encodeKeyFrame(surface)
      if (!stopped) {
        buffer.prune(performance.now())
        buffer.append(now, packet, host)
      }
    } catch {
      if (!stopped) {
        stop()
        failed()
      }
    } finally {
      busy = false
    }
  }

  function stop() {
    stopped = true
    clearInterval(timer)
    buffer.clear()
    surface.width = 0
  }
  const timer = setInterval(sample, frameInterval)
  void sample()
  return {
    stop,
    at: (host: number) => buffer.at(host, performance.now()),
    freeze() {
      if (stopped) return
      const clip = buffer.freeze(performance.now())
      stop()
      return clip
    },
  }
}
