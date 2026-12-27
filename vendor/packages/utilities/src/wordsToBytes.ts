// SPDX-License-Identifier: MIT
function wordsToBytes(words: number[]): number[] {
  const bytes: number[] = []
  for (const word of words) {
    bytes.push(word >>> 24, (word >>> 16) & 255, (word >>> 8) & 255, word & 255)
  }
  return bytes
}

export = wordsToBytes
