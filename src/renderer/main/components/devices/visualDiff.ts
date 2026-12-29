// SPDX-License-Identifier: MIT
import type { BaselineInfo } from 'common/automation/checkpointBaseline'
import { alignedMasks, anchorFor, type ControlAnchors } from '../../../../common/automation/checkpointAnchors'

import { mapSide, maxVisualPixels, validTolerance, type PixelCounts, type VisualCounts } from '../../../../common/automation/visualHistory'
export { maxVisualPixels, visualVerdict } from '../../../../common/automation/visualHistory'

type Rules = Pick<BaselineInfo, 'regions' | 'critical'> & Pick<VisualCounts, 'tolerance'> & {
  currentAnchors?: ControlAnchors
}

// Write the highlight into a temporary copy of the current pixels. Retain
// grayscale context so even changes to originally red content stand out.
export function highlightChanges(before: ImageData, after: ImageData, { regions = [], critical = [], tolerance }: Rules = {},
  top = 0, cells?: number[], imageHeight = after.height, changes?: Uint8Array): VisualCounts {
  const { width, height, data } = after
  const total = width * height
  if (before.width !== width || before.height !== height || !total ||
    data.length !== total * 4 || data.length !== before.data.length) throw Error('Invalid comparison buffers')
  if (tolerance !== undefined && !validTolerance(tolerance)) throw Error('Invalid color tolerance')
  // A strip-sized mask counts overlapping rectangles just once. Coordinates
  // are in the original baseline, including for the final partial strip.
  const state = regions.length || critical.length ? new Uint8Array(total) : undefined
  const ignoredPixel = 1
  const changedPixel = 2
  const filteredPixel = 3
  if (state) {
    for (const region of regions) {
      const bottom = Math.min(top + height, region.y + region.height)
      for (let y = Math.max(top, region.y); y < bottom; y++) {
        const start = (y - top) * width + region.x
        state.fill(ignoredPixel, start, start + region.width)
      }
    }
  }
  let changed = 0
  let rawChanged = 0
  let ignored = 0
  for (let i = 0; i < data.length; i += 4) {
    if (state?.[i / 4] === ignoredPixel) {
      ++ignored
      data[i] = 48
      data[i + 1] = 122
      data[i + 2] = 214
      data[i + 3] = 255
      continue
    }
    const red = Math.abs(data[i] - before.data[i])
    const green = Math.abs(data[i + 1] - before.data[i + 1])
    const blue = Math.abs(data[i + 2] - before.data[i + 2])
    const alphaChanged = data[i + 3] !== before.data[i + 3]
    const different = alphaChanged || red !== 0 || green !== 0 || blue !== 0
    if (different) ++rawChanged
    if (different && (!tolerance || alphaChanged || red > tolerance.red ||
      green > tolerance.green || blue > tolerance.blue)) {
      ++changed
      if (changes) changes[top * width + i / 4] = 1
      if (state) state[i / 4] = changedPixel
      if (cells) {
        const cols = Math.min(width, mapSide)
        const rows = Math.min(imageHeight, mapSide)
        const x = Math.floor((i / 4 % width) * cols / width)
        const y = Math.floor((top + Math.floor(i / 4 / width)) * rows / imageHeight)
        cells[y * cols + x]++
      }
      data[i] = 235
      data[i + 1] = 40
      data[i + 2] = 90
      data[i + 3] = 255
    } else {
      if (state && different) state[i / 4] = filteredPixel
      const gray = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
      data[i] = data[i + 1] = data[i + 2] = gray
    }
  }
  const counts: VisualCounts = { changed, total: total - ignored }
  if (tolerance) {
    counts.tolerance = tolerance
    counts.rawChanged = rawChanged
  }
  // Each required region counts the same unmasked pixels independently,
  // including overlapping regions and rectangles crossing strip boundaries.
  if (state && critical.length) counts.local = critical.map(r => {
    // Never measure the previous location when the current control is absent.
    if (r.control) return { changed: 0, total: 0 }
    let total = 0
    let changed = 0
    let filtered = 0
    const bottom = Math.min(top + height, r.y + r.height)
    for (let y = Math.max(r.y, top); y < bottom; y++) {
      const start = (y - top) * width + r.x
      for (let i = start; i < start + r.width; i++) {
        if (state[i] !== ignoredPixel) ++total
        if (state[i] === changedPixel) ++changed
        if (state[i] === filteredPixel) ++filtered
      }
    }
    return { changed, total, ...(tolerance && { rawChanged: changed + filtered }) }
  })
  return counts
}

function accumulate(sum: PixelCounts, strip: PixelCounts) {
  sum.changed += strip.changed
  sum.total += strip.total
  if (strip.rawChanged !== undefined) sum.rawChanged = (sum.rawChanged ?? 0) + strip.rawChanged
}

export async function renderDifference(
  canvas: HTMLCanvasElement,
  saved: Uint8Array,
  current: Uint8Array,
  width: number,
  height: number,
  signal: AbortSignal,
  rules: Rules = {},
  cells?: number[],
  changes?: Uint8Array,
): Promise<VisualCounts> {
  if (!width || !height || width * height > maxVisualPixels) throw Error('Invalid comparison size')
  const images: ImageBitmap[] = []
  try {
    for (const png of [saved, current]) {
      const image = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }))
      images.push(image)
      signal.throwIfAborted()
      if (image.width !== width || image.height !== height) throw Error('Unexpected decoded size')
    }

    // Keep the two readback buffers bounded. Yield to the dialog between strips.
    const rows = Math.min(height, Math.max(1, Math.floor(512 * 1024 / width)))
    const read = new OffscreenCanvas(width, rows).getContext('2d', { willReadFrequently: true })
    canvas.width = width
    canvas.height = height
    const output = canvas.getContext('2d')
    if (!read || !output) throw Error('Canvas unavailable')
    read.globalCompositeOperation = 'copy'
    const result: VisualCounts = { changed: 0, total: 0 }
    if (rules.tolerance) result.tolerance = rules.tolerance
    if (rules.critical?.length) result.local = rules.critical.map(() => ({ changed: 0, total: 0 }))
    for (let y = 0; y < height; y += rows) {
      signal.throwIfAborted()
      const h = Math.min(rows, height - y)
      const [before, after] = images.map(image => {
        read.drawImage(image, 0, y, width, h, 0, 0, width, h)
        return read.getImageData(0, 0, width, h)
      })
      const counts = highlightChanges(before, after, rules, y, cells, height, changes)
      accumulate(result, counts)
      result.local?.forEach((sum, i) => accumulate(sum, counts.local![i]))
      output.putImageData(after, 0, y)
      if (read.isContextLost() || output.isContextLost()) throw Error('Canvas unavailable')
      if (y + h < height) await new Promise(resolve => setTimeout(resolve, 0))
    }
    for (const [i, rule] of (rules.critical ?? []).entries()) {
      if (!rule.control) continue
      const position = anchorFor(rules.currentAnchors, rule.control)
      if (typeof position === 'string') continue
      const sum = result.local![i]
      sum.position = position
      if (position.width !== rule.width || position.height !== rule.height) continue
      const regions = alignedMasks(rules.regions ?? [], rule, position)
      for (let y = 0; y < rule.height; y += rows) {
        await new Promise(resolve => setTimeout(resolve, 0))
        signal.throwIfAborted()
        const h = Math.min(rows, rule.height - y)
        const [before, after] = [rule, position].map((box, side) => {
          read.drawImage(images[side], box.x, box.y + y, box.width, h, 0, 0, box.width, h)
          return read.getImageData(0, 0, box.width, h)
        })
        if (read.isContextLost()) throw Error('Canvas unavailable')
        accumulate(sum, highlightChanges(before, after, { regions, tolerance: rules.tolerance }, y))
      }
    }
    return result
  } finally {
    for (const image of images) image.close()
  }
}
