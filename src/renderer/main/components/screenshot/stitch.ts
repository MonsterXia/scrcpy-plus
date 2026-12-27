// SPDX-License-Identifier: MIT

function validCrop(height: number, top: number, bottom: number) {
  return [height, top, bottom].every(n => Number.isSafeInteger(n) && n >= 0)
    && top + bottom < height
}

// Keep the first header and the last footer. Each join discards only the
// part of the next frame already present at the end of the previous one.
export function planStitch(height: number, top: number, bottom: number, overlaps: number[]) {
  if (!validCrop(height, top, bottom)) throw new RangeError('Invalid crop')
  const content = height - top - bottom
  return [0, ...overlaps].map((overlap, index) => {
    if (!Number.isSafeInteger(overlap) || overlap < 0 || overlap >= content)
      throw new RangeError('Invalid overlap')
    const y = index === 0 ? 0 : top + overlap
    const end = index === overlaps.length ? height : height - bottom
    return { y, height: end - y }
  })
}

// Average horizontal strips to damp JPEG noise without losing vertical
// resolution. Every source column contributes, including narrow text strokes.
function rows({ width, data }: ImageData, top: number, count: number) {
  const columns = Math.min(64, width)
  const stride = columns * 3
  const values = new Uint8Array(count * stride)
  for (let y = 0; y < count; y++) {
    let offset = (top + y) * width * 4
    let start = 0
    for (let x = 0; x < columns; x++) {
      const end = Math.floor((x + 1) * width / columns)
      let r = 0, g = 0, b = 0
      for (let i = start; i < end; i++, offset += 4) {
        r += data[offset]
        g += data[offset + 1]
        b += data[offset + 2]
      }
      const k = y * stride + x * 3
      values[k] = r / (end - start)
      values[k + 1] = g / (end - start)
      values[k + 2] = b / (end - start)
      start = end
    }
  }
  return { values, stride }
}

// Small JPEG deviations are acceptable. A large local difference still
// matters, even on mostly blank rows with a low average error.
function similarRow(before: Uint8Array, after: Uint8Array, index: number, shift: number, stride: number) {
  let error = 0
  for (let i = index; i < index + stride; i++) {
    const diff = Math.abs(before[i + shift] - after[i])
    if (diff > 22) return false
    error += diff
  }
  return error <= 7 * stride
}

// Return an overlap only for a unique forward scroll. A valid alignment
// in the other direction, or even a second matching length, is ambiguous.
export function estimateOverlap(a: ImageData, b: ImageData, top: number, bottom: number): number | null {
  if (a.width !== b.width || a.height !== b.height || !validCrop(a.height, top, bottom)) return null
  const height = a.height - top - bottom
  const minimum = Math.max(8, Math.ceil(height / 10))
  if (height <= minimum) return null
  const { values: first, stride } = rows(a, top, height)
  const { values: second } = rows(b, top, height)
  // Bound work on nearly periodic images, where many candidates can
  // survive the first comparison. Exhaustion requires manual alignment.
  let budget = 32 * height
  let match: number | null = null
  for (const [before, after] of [[first, second], [second, first]]) {
    let edges = 0
    let anchor = 0
    let strongest = 0
    candidate: for (let length = 2; length <= height; length++) {
      const row = (length - 1) * stride
      let contrast = 0
      for (let i = row; i < row + stride; i++)
        contrast = Math.max(contrast, Math.abs(after[i] - after[i - stride]))
      if (contrast >= 32) edges++
      if (contrast > strongest) {
        strongest = contrast
        anchor = row
      }
      // Require at least two clear transitions in the overlapping prefix.
      // Short matches are never sufficient on their own, but a short
      // repeated item can make a longer candidate ambiguous.
      if (length < 8 || edges < 2) continue
      const shift = (height - length) * stride
      // Probe both sides of the strongest edge before scanning the seam.
      if (!similarRow(before, after, anchor - stride, shift, stride)
        || !similarRow(before, after, anchor, shift, stride)) continue
      for (let i = 0; i <= row; i += stride) {
        if (--budget < 0) return null
        if (!similarRow(before, after, i, shift, stride)) continue candidate
      }
      if (length === height || before === second || match !== null) return null
      match = length
    }
  }
  if (match === null || match < minimum) return null

  // Opposite patterns within a strip can have the same average. Verify
  // the sole candidate at full resolution with a per-row RMS tolerance.
  const bytes = a.width * 4
  const offset = (height - match) * bytes
  for (let y = top; y < top + match; y++) {
    let squared = 0
    for (let i = y * bytes; i < (y + 1) * bytes; i++) {
      const delta = a.data[i + offset] - b.data[i]
      squared += delta * delta
    }
    if (squared > 16 * 16 * bytes) return null
  }
  return match
}
