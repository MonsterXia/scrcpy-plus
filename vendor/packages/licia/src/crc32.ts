// SPDX-License-Identifier: MIT
/* module
 * since: 1.5.9
 * callMode: legacy
 */
import isStr = require('./isStr')
import strToBytes = require('./strToBytes')

type Input = string | number[]
// Build by linearity: adding an input bit XORs its one-bit residue into
// every entry formed so far. Each stage fills the slots for one more bit.
const table: number[] = [0]
for (let weight = 128, residue = 1; weight > 0; weight >>>= 1) {
  residue = (residue >>> 1) ^ (residue & 1 ? 0xedb88320 : 0)
  for (let i = 0; i < 256; i += weight * 2) table[i + weight] = table[i] ^ residue
}

const compute = function exports(input: Input, previous?: number): number {
  return compute.signed(input, previous) >>> 0
}
compute.signed = function(input: Input, previous?: number): number {
  const bytes = isStr(input) ? strToBytes(input) : input
  // Passing zero explicitly starts at the uncomplemented zero residue.
  let residue = previous === 0 ? 0 : ~(previous! | 0)
  for (let i = 0, length = bytes.length; i < length; i++) {
    residue = (residue >>> 8) ^ table[(residue ^ bytes[i]) & 255]
  }
  return ~residue
}

const crc32: (input: Input, previous?: number) => number = compute
export = crc32
