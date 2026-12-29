// SPDX-License-Identifier: MIT
import { maxVisualPixels, type VisualCounts } from '../../../../common/automation/visualHistory'
import { compareStrips, stripRows, type VisualRules } from '../../../../common/automation/visualPixels'
export { maxVisualPixels, visualVerdict } from '../../../../common/automation/visualHistory'
export { highlightChanges } from '../../../../common/automation/visualPixels'

export async function renderDifference(
  canvas: HTMLCanvasElement,
  saved: Uint8Array,
  current: Uint8Array,
  width: number,
  height: number,
  signal: AbortSignal,
  rules: VisualRules = {},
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
    const rows = stripRows(width, height)
    const read = new OffscreenCanvas(width, rows).getContext('2d', { willReadFrequently: true })
    canvas.width = width
    canvas.height = height
    const output = canvas.getContext('2d')
    if (!read || !output) throw Error('Canvas unavailable')
    read.globalCompositeOperation = 'copy'
    return await compareStrips(width, height, signal, rules, (side, x, y, w, h) => {
      read.drawImage(images[side], x, y, w, h, 0, 0, w, h)
      const strip = read.getImageData(0, 0, w, h)
      if (read.isContextLost()) throw Error('Canvas unavailable')
      return strip
    }, (strip, y) => {
      output.putImageData(strip, 0, y)
      if (output.isContextLost()) throw Error('Canvas unavailable')
    }, cells, changes)
  } finally {
    for (const image of images) image.close()
  }
}
