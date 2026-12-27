// SPDX-License-Identifier: MIT
import { columnHeight, columnWidth, frameInterval, type VideoColumn, type IpcMergedVideo } from '../../common/mergedVideo'

// One read → composite → encode → acknowledged write. If any stage is slow,
// skip sampling opportunities and retain wall-clock spacing in the file.
export async function recordColumns(send: IpcMergedVideo, columns: VideoColumn[], token: string,
  stop: AbortSignal, started: () => void, missing: () => string) {
  const width = columnWidth * columns.length
  const canvas = new OffscreenCanvas(width, columnHeight)
  const context = canvas.getContext('2d', { alpha: false })!
  let packet: EncodedVideoChunk | undefined
  let failure: DOMException | undefined
  let stoppedAt: number | undefined
  const stopping = () => { stoppedAt = performance.now() }
  const encoder = new VideoEncoder({
    output: chunk => { packet = chunk },
    error: error => { failure = error },
  })
  try {
    stop.addEventListener('abort', stopping, { once: true })
    encoder.configure({ codec: 'vp8', width, height: columnHeight, framerate: 10,
      bitrate: 1_200_000 * columns.length, latencyMode: 'realtime' })
    if ((await send({ command: 'start', columns, token })).cancelled) return false
    started()
    const start = performance.now()
    let lastKey = -Infinity, first = true
    do {
      const timestamp = first ? 0 : Math.round(performance.now() - start)
      const { frames, ended } = await send({ command: 'read', token })
      if (ended || stop.aborted) break
      if (!frames || frames.length !== columns.length) throw Error('Missing columns')
      frames.forEach((pixels, index) => {
        const left = index * columnWidth
        if (pixels) {
          context.putImageData(new ImageData(new Uint8ClampedArray(pixels), columnWidth), left, 0)
        } else {
          context.fillStyle = '#17212b'
          context.fillRect(left, 0, columnWidth, columnHeight)
          context.fillStyle = '#ffffff'
          context.font = '20px sans-serif'
          context.textAlign = 'center'
          context.fillText(missing(), left + columnWidth / 2, columnHeight / 2)
        }
      })
      const frame = new VideoFrame(canvas, { timestamp: timestamp * 1000 })
      try { encoder.encode(frame, { keyFrame: timestamp - lastKey >= 2000 }) }
      finally { frame.close() }
      await encoder.flush()
      if (failure || !packet) throw failure ?? Error('No encoded frame')
      const chunk: EncodedVideoChunk = packet
      packet = undefined
      const vp8 = new Uint8Array(chunk.byteLength)
      chunk.copyTo(vp8)
      if (chunk.type === 'key') lastKey = timestamp
      await send({ command: 'write', token, timestamp, vp8, keyFrame: chunk.type === 'key' })
      first = false
      const delay = start + timestamp + frameInterval - performance.now()
      if (delay > 0 && !stop.aborted) await new Promise(resolve => setTimeout(resolve, delay))
    } while (!stop.aborted)
    const elapsed = Math.max(0, Math.round((stoppedAt ?? performance.now()) - start))
    await send({ command: 'finish', token, elapsed })
    return true
  } catch (error) {
    await send({ command: 'cancel', token }).catch(() => {})
    throw error
  } finally {
    stop.removeEventListener('abort', stopping)
    if (encoder.state !== 'closed') encoder.close()
    canvas.width = canvas.height = 0
  }
}
