// SPDX-License-Identifier: MIT
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const digits: number[] = []
for (let i = 0; i < alphabet.length; i++) digits[alphabet.charCodeAt(i)] = i

function encode(input: number[] | Uint8Array | ArrayBufferView): string {
  // Utilities accepts indexed elements. A DataView has no indexed elements.
  const bytes = input as ArrayLike<number>
  let result = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const group = (bytes[i] << 16) + (bytes[i + 1] << 8) + bytes[i + 2]
    result += alphabet.charAt((group >> 18) & 63) + alphabet.charAt((group >> 12) & 63)
      + alphabet.charAt((group >> 6) & 63) + alphabet.charAt(group & 63)
  }
  if (bytes.length - i === 1) {
    const last = bytes[i]
    return result + alphabet.charAt(last >> 2) + alphabet.charAt((last & 3) << 4) + '=='
  }
  if (bytes.length - i === 2) {
    const pair = (bytes[i] << 8) + bytes[i + 1]
    return result + alphabet.charAt(pair >> 10) + alphabet.charAt((pair >> 4) & 63)
      + alphabet.charAt((pair & 15) << 2) + '='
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
    const group = (digits[text.charCodeAt(i)] << 18) | (digits[text.charCodeAt(i + 1)] << 12)
      | (digits[text.charCodeAt(i + 2)] << 6) | (digits[text.charCodeAt(i + 3)] || 0)
    bytes[output++] = group >> 16
    if (output < size) bytes[output++] = (group >> 8) & 255
    if (output < size) bytes[output++] = group & 255
  }
  return bytes
}

export = { encode, decode }
