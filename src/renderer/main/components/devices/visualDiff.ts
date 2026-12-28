// SPDX-License-Identifier: MIT
import type { IgnoreRegion } from 'common/automation/checkpointBaseline'

export interface PixelCounts {
  changed: number
  total: number
}

export function visualVerdict(counts: PixelCounts, threshold: string) {
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(threshold)) return
  const limit = Math.round(Number(threshold) * 100)
  const { changed, total } = counts
  if (limit > 10000 || !Number.isSafeInteger(total) || total < 1 ||
    !Number.isSafeInteger(changed) || changed < 0 || changed > total) return
  // Never compare a rounded display value with the user's limit.
  return {
    // At the pixel cap, a difference from a two-decimal limit can be as
    // small as 0.01 / 16,777,216 percentage points. Keep it visible.
    percent: Number((100 * changed / total).toFixed(9)),
    passed: changed * 10000 <= total * limit,
  }
}

// Write the highlight into a temporary copy of the current pixels. Retain
// grayscale context so even changes to originally red content stand out.
export function highlightChanges(before: ImageData, after: ImageData, regions: IgnoreRegion[] = [], top = 0): PixelCounts {
  const { width, height, data } = after
  const total = width * height
  if (before.width !== width || before.height !== height || !total ||
    data.length !== total * 4 || data.length !== before.data.length) throw Error('Invalid comparison buffers')
  // A strip-sized mask counts overlapping rectangles just once. Coordinates
  // are in the original baseline, including for the final partial strip.
  const excluded = regions.length ? new Uint8Array(total) : undefined
  if (excluded) {
    for (const region of regions) {
      const bottom = Math.min(top + height, region.y + region.height)
      for (let y = Math.max(top, region.y); y < bottom; y++) {
        const start = (y - top) * width + region.x
        excluded.fill(1, start, start + region.width)
      }
    }
  }
  let changed = 0
  let ignored = 0
  for (let i = 0; i < data.length; i += 4) {
    if (excluded?.[i / 4]) {
      ++ignored
      data[i] = 48
      data[i + 1] = 122
      data[i + 2] = 214
      data[i + 3] = 255
    } else if (data[i] !== before.data[i] || data[i + 1] !== before.data[i + 1] ||
        data[i + 2] !== before.data[i + 2] || data[i + 3] !== before.data[i + 3]) {
      ++changed
      data[i] = 235
      data[i + 1] = 40
      data[i + 2] = 90
      data[i + 3] = 255
    } else {
      const gray = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
      data[i] = data[i + 1] = data[i + 2] = gray
    }
  }
  return { changed, total: total - ignored }
}

export const maxVisualPixels = 16 * 1024 * 1024

export async function renderDifference(
  canvas: HTMLCanvasElement,
  saved: Uint8Array,
  current: Uint8Array,
  width: number,
  height: number,
  signal: AbortSignal,
  regions: IgnoreRegion[] = [],
): Promise<PixelCounts> {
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
    let changed = 0
    let total = 0
    for (let y = 0; y < height; y += rows) {
      signal.throwIfAborted()
      const h = Math.min(rows, height - y)
      const [before, after] = images.map(image => {
        read.drawImage(image, 0, y, width, h, 0, 0, width, h)
        return read.getImageData(0, 0, width, h)
      })
      const counts = highlightChanges(before, after, regions, y)
      changed += counts.changed
      total += counts.total
      output.putImageData(after, 0, y)
      if (read.isContextLost() || output.isContextLost()) throw Error('Canvas unavailable')
      if (y + h < height) await new Promise(resolve => setTimeout(resolve, 0))
    }
    return { changed, total }
  } finally {
    for (const image of images) image.close()
  }
}
