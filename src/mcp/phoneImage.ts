// SPDX-License-Identifier: MIT
import { PNG } from 'pngjs'
import { MAX_IMAGE_BYTES } from '../common/automation/protocol'
import type { Bounds, PhoneElement } from '../automation/phoneLayout'

// A small digit alphabet keeps labels identical without host fonts or native canvas.
const digits = [
  [14, 17, 19, 21, 25, 17, 14],
  [4, 12, 4, 4, 4, 4, 14],
  [14, 17, 1, 2, 4, 8, 31],
  [30, 1, 1, 14, 1, 1, 30],
  [2, 6, 10, 18, 31, 2, 2],
  [31, 16, 16, 30, 1, 1, 30],
  [14, 16, 16, 30, 17, 17, 14],
  [31, 1, 2, 4, 8, 8, 8],
  [14, 17, 17, 14, 17, 17, 14],
  [14, 17, 17, 15, 1, 1, 14],
]
const ink = 0x062f42ff,
  paper = 0xffffffff,
  accent = 0x00dfd2ff

export function annotateFrame(
  bytes: Uint8Array,
  frame: { width: number; height: number },
  elements: PhoneElement[],
) {
  if (!elements.length) return bytes
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const { width, height } = frame
  // Check the IHDR before allocating decoded pixels.
  if (
    source.length < 33 ||
    source.readUInt32BE(16) !== width ||
    source.readUInt32BE(20) !== height ||
    width * height > 16777216 ||
    source[24] !== 8 ||
    source[28] !== 0
  )
    throw new Error('Invalid or unsupported PNG frame')
  const image = PNG.sync.read(source)
  const unit = Math.max(1, Math.min(6, Math.round(Math.min(width, height) / 300)))
  const fill = (x: number, y: number, w: number, h: number, color: number) => {
    for (let row = Math.max(0, y); row < Math.min(height, y + h); row++) {
      for (let col = Math.max(0, x); col < Math.min(width, x + w); col++)
        image.data.writeUInt32BE(color, (row * width + col) * 4)
    }
  }
  const outline = ([x, y, right, bottom]: Bounds, size: number, color: number) => {
    fill(x, y, right - x, size, color)
    fill(x, bottom - size, right - x, size, color)
    fill(x, y, size, bottom - y, color)
    fill(right - size, y, size, bottom - y, color)
  }
  for (const element of elements) {
    outline(element.bounds, unit + 1, ink)
    outline(element.bounds, unit, accent)
  }
  const used: Bounds[] = []
  for (const {
    id,
    bounds: [left, top, right, bottom],
  } of elements) {
    const label = String(id),
      w = (label.length * 6 + 3) * unit,
      h = 11 * unit
    const corners = [
      [left, top],
      [right - w, top],
      [left, bottom - h],
      [right - w, bottom - h],
      [left, top - h],
      [left, bottom],
    ]
    const choices = corners.map(([x, y]) => [
      Math.max(0, Math.min(width - w, x)),
      Math.max(0, Math.min(height - h, y)),
    ])
    const [x, y] =
      choices.find(([x, y]) => !used.some(([l, t, r, b]) => x < r && y < b && x + w > l && y + h > t)) ??
      choices[0]
    used.push([x, y, x + w, y + h])
    fill(x, y, w, h, ink)
    outline([x, y, x + w, y + h], unit, accent)
    for (let i = 0; i < label.length; i++) {
      digits[Number(label[i])].forEach((bits, row) => {
        for (let col = 0; col < 5; col++)
          if (bits & (16 >> col)) fill(x + (2 + i * 6 + col) * unit, y + (2 + row) * unit, unit, unit, paper)
      })
    }
  }
  const output = PNG.sync.write(image, { deflateLevel: 3, filterType: 1 })
  if (output.length > MAX_IMAGE_BYTES) throw new Error('Annotated frame too large')
  return output
}
