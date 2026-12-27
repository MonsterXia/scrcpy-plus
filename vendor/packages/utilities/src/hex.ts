// SPDX-License-Identifier: MIT
function encode(input: number[] | Uint8Array | ArrayBufferView): string {
  const bytes = input as ArrayLike<number>
  let text = ''
  for (let i = 0; i < bytes.length; i++) {
    const digits = (bytes[i] >>> 0).toString(16)
    text += digits.length === 1 ? '0' + digits : digits
  }
  return text
}

function decode(text: string): number[] {
  const bytes: number[] = []
  for (let i = 0; i + 1 < text.length; i += 2) bytes.push(parseInt(text.slice(i, i + 2), 16))
  return bytes
}

export = { encode, decode }
