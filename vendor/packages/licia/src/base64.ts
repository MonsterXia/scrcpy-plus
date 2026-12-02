// SPDX-License-Identifier: MIT
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const digits: { [symbol: string]: number } = {}
for (let i = 0; i < alphabet.length; i++) digits[alphabet.charAt(i)] = i

function encode(input: number[] | Uint8Array | ArrayBufferView): string {
  // Licia accepts indexed elements. A DataView has no indexed elements.
  const bytes = input as ArrayLike<number>
  let result = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const remaining = bytes.length - i
    const group = (bytes[i] << 16) + (remaining > 1 ? bytes[i + 1] << 8 : 0)
      + (remaining > 2 ? bytes[i + 2] : 0)
    const first = group >> 18
    result += alphabet.charAt(remaining > 2 ? first & 63 : first)
      + alphabet.charAt((group >> 12) & 63)
      + (remaining > 1 ? alphabet.charAt((group >> 6) & 63) : '=')
      + (remaining > 2 ? alphabet.charAt(group & 63) : '=')
  }
  return result
}

function decode(text: string): number[] {
  if (text.length % 4 !== 0) throw new RangeError('Invalid array length')
  let size = text.length / 4 * 3
  if (text.charAt(text.length - 2) === '=') size -= 2
  else if (text.charAt(text.length - 1) === '=') size--
  const bytes = new Array<number>(size)
  let output = 0
  for (let i = 0; i < text.length; i += 4) {
    // Unknown digits have historically contributed zero bits.
    const group = (digits[text.charAt(i)] << 18) | (digits[text.charAt(i + 1)] << 12)
      | (digits[text.charAt(i + 2)] << 6) | (digits[text.charAt(i + 3)] || 0)
    bytes[output++] = group >> 16
    if (output < size) bytes[output++] = (group >> 8) & 255
    if (output < size) bytes[output++] = group & 255
  }
  return bytes
}

export = { encode, decode }
