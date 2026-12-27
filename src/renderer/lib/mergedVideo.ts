// SPDX-License-Identifier: MIT
import { columnHeight, columnWidth, frameInterval, type VideoColumn, type IpcMergedVideo } from '../../common/mergedVideo'
import { encodeKeyFrame } from './encodeKeyFrame'

// One read → composite → encode → acknowledged write. If any stage is slow,
// skip sampling opportunities and retain wall-clock spacing in the file.
export async function recordColumns(send: IpcMergedVideo, columns: VideoColumn[], token: string,
  stop: AbortSignal, started: () => void, missing: () => string) {
  const width = columnWidth * columns.length
  const canvas = new OffscreenCanvas(width, columnHeight)
  const context = canvas.getContext('2d', { alpha: false })!
  let stoppedAt: number | undefined
  const stopping = () => { stoppedAt = performance.now() }
  try {
    stop.addEventListener('abort', stopping, { once: true })
    if ((await send({ command: 'start', columns, token })).cancelled) return false
    started()
    const start = performance.now()
    let first = true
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
      const vp8 = await encodeKeyFrame(canvas)
      await send({ command: 'write', token, timestamp, vp8, keyFrame: true })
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
    canvas.width = canvas.height = 0
  }
}
