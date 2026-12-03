// SPDX-License-Identifier: MIT
/* module
 * since: 1.5.9
 * callMode: legacy
 */
import isStr = require('./isStr')
import strToBytes = require('./strToBytes')

type Input = string | number[]
// Build the MSB-first table for polynomial 0x07 without requiring typed arrays.
const table: number[] = []
for (let byte = 0; byte < 256; byte++) {
  let residue = byte
  for (let bit = 0; bit < 8; bit++) residue = ((residue << 1) & 255) ^ (residue & 128 ? 0x07 : 0)
  table[byte] = residue
}

const compute = function exports(input: Input, previous?: number): number {
  return compute.signed(input, previous) >>> 0
}
compute.signed = function(input: Input, previous?: number): number {
  const bytes = isStr(input) ? strToBytes(input) : input
  let residue = previous! | 0
  for (let i = 0, length = bytes.length; i < length; i++) residue = table[(residue ^ bytes[i]) & 255]
  return residue
}

const crc8: (input: Input, previous?: number) => number = compute
export = crc8
