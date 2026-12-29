// SPDX-License-Identifier: MIT

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function luminance(hex: string) {
  if (!isHexColor(hex)) throw new RangeError('Expected an sRGB color in #RRGGBB format')
  function linear(offset: number) {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5)
}

export function contrastRatio(a: string, b: string) {
  const first = luminance(a), second = luminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

// Keep the exact pixel the user pointed at. A mean or a majority color
// could turn a thin glyph into its background. The surrounding pixels only
// establish whether the sampled patch is uniformly opaque.
export function sampleColor(
  { data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>,
  { x, y } = { x: Math.floor(width / 2), y: Math.floor(height / 2) },
) {
  if (![width, height, x, y].every(Number.isSafeInteger) ||
      x < 0 || y < 0 || x >= width || y >= height || data.length !== width * height * 4)
    throw new RangeError('Invalid RGBA sample or position')
  const offset = (y * width + x) * 4
  let uncertain = x === 0 || y === 0 || x === width - 1 || y === height - 1
  for (let i = 0; i < data.length; i++) {
    const value = data[i]
    if (!Number.isInteger(value) || value < 0 || value > 255) throw new RangeError('Expected 8-bit color channels')
    const channel = i % 4
    if (value !== (channel === 3 ? 255 : data[offset + channel])) uncertain = true
  }
  const hex = '#' + [0, 1, 2].map(i => data[offset + i].toString(16).padStart(2, '0')).join('').toUpperCase()
  return { hex, uncertain }
}
