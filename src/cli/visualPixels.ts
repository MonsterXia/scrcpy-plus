// SPDX-License-Identifier: MIT
import { setImmediate } from 'node:timers/promises'
import { inflateSync } from 'node:zlib'
import { PNG } from 'pngjs'
import { validAnchors } from '../common/automation/checkpointAnchors'
import type { BaselineImage } from '../common/automation/checkpointBaseline'
import type { WorkflowCheckpoint } from '../common/automation/desktopWorkflow'
import { MAX_IMAGE_BYTES } from '../common/automation/protocol'
import { maxVisualPixels, type ColorTolerance, type VisualCounts } from '../common/automation/visualHistory'
import { compareStrips } from '../common/automation/visualPixels'

// Check both images before asking the decoder to allocate pixel buffers.
// pngjs accepts a second IHDR, which could override the checked dimensions.
function checkedPng(bytes: Uint8Array, width: number, height: number) {
  if (bytes.byteLength < 45 || bytes.byteLength > MAX_IMAGE_BYTES) throw Error('Invalid PNG length')
  const png = Buffer.from(bytes)
  if (png.readBigUInt64BE() !== 0x89504e470d0a1a0an || png.readUInt32BE(8) !== 13 ||
      png.toString('latin1', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== width ||
      png.readUInt32BE(20) !== height) throw Error('Invalid PNG header')
  let palette = false
  const chunks: Buffer[] = []
  for (let offset = 33; offset + 12 <= png.length;) {
    const size = png.readUInt32BE(offset)
    const type = png.toString('latin1', offset + 4, offset + 8)
    offset += size + 12
    if (type === 'IHDR' || offset > png.length) throw Error('Invalid PNG chunk')
    if (type === 'IDAT' && size) chunks.push(png.subarray(offset - size - 4, offset - 4))
    if (type === 'PLTE') {
      if (palette || size > 256 * 3) throw Error('Invalid PNG palette')
      palette = true
    }
    if (type === 'IEND') {
      if (size === 0 && offset === png.length) return { png, chunks }
      break
    }
  }
  throw Error('Invalid PNG end')
}

// pngjs uses a custom synchronous inflater for ordinary images. On some
// Node versions it may truncate excess rows or miss a zlib error. Check
// the entire stream against the declared scanlines before decoding pixels.
const adam7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
  [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]

function checkRows(png: Buffer, chunks: Buffer[], width: number, height: number) {
  const depth = png[24]
  const type = png[25]
  const channels = [1, 0, 3, 1, 2, 0, 4][type]
  if (!channels || ![1, 2, 4, 8, 16].includes(depth) || png[28] > 1 ||
      (channels > 1 && depth < 8) || (type === 3 && depth > 8)) throw Error()
  const passes = (png[28] ? adam7 : [[0, 0, 1, 1]]).flatMap(([x, y, dx, dy]) => {
    if (x >= width || y >= height) return []
    const pixels = Math.ceil((width - x) / dx)
    return [{ stride: 1 + Math.ceil(pixels * channels * depth / 8), rows: Math.ceil((height - y) / dy) }]
  })
  const expected = passes.reduce((total, pass) => total + pass.rows * pass.stride, 0)
  const raw = inflateSync(Buffer.concat(chunks), { maxOutputLength: expected })
  if (raw.length !== expected) throw Error()
  let offset = 0
  for (const { stride, rows } of passes) {
    for (let row = 0; row < rows; row++, offset += stride) if (raw[offset] > 4) throw Error()
  }
}

async function decode({ png, chunks }: ReturnType<typeof checkedPng>, width: number, height: number, signal: AbortSignal) {
  await setImmediate(undefined, { signal })
  try {
    checkRows(png, chunks, width, height)
    // The stream parser can throw uncaught filter errors on corrupt rows.
    // Decode one bounded image at a time and yield between images and strips.
    const image = PNG.sync.read(png)
    if (image.width !== width || image.height !== height || image.data.length !== width * height * 4)
      throw Error('Unexpected decoded size')
    return image.data
  } catch {
    throw Error('PNG decode failed')
  }
}

export async function compareVisual(
  saved: BaselineImage,
  row: WorkflowCheckpoint['frames'][number],
  tolerance: ColorTolerance,
  signal: AbortSignal,
): Promise<VisualCounts> {
  signal.throwIfAborted()
  const { width, height, regions, critical } = saved.info
  if (row.shot.status !== 'captured' || row.shot.metadata.width !== width || row.shot.metadata.height !== height ||
      !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 16384 || height > 16384 || width * height > maxVisualPixels) throw Error('Invalid comparison size')
  if (row.anchors !== undefined && !validAnchors(row.anchors, saved.info)) throw Error('Invalid frame anchors')
  const before = checkedPng(saved.png, width, height)
  const after = checkedPng(row.shot.png, width, height)
  const images = [await decode(before, width, height, signal), await decode(after, width, height, signal)]
  return compareStrips(width, height, signal, { regions, critical, tolerance, currentAnchors: row.anchors },
    (side, x, y, w, h) => {
      const data = new Uint8ClampedArray(w * h * 4)
      for (let line = 0; line < h; line++) {
        const start = ((y + line) * width + x) * 4
        data.set(images[side].subarray(start, start + w * 4), line * w * 4)
      }
      // Match the desktop's premultiplied 8-bit canvas round trip. Hidden
      // RGB vanishes at alpha zero. Alpha itself is always compared exactly.
      for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3]
        if (alpha === 255) continue
        for (let j = i; j < i + 3; j++)
          data[j] = alpha ? Math.round(data[j] * alpha / 255) * 255 / alpha : 0
      }
      return { width: w, height: h, data }
    })
}
