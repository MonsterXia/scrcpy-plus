// SPDX-License-Identifier: MIT
function bytesToWords(bytes: number[]): number[] {
  const words: number[] = []
  for (let i = 0; i < bytes.length; i++) {
    const index = i >>> 2
    words[index] |= bytes[i] << (24 - (i % 4) * 8)
  }
  return words
}

export = bytesToWords
