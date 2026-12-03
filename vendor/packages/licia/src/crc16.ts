// SPDX-License-Identifier: MIT
/* module
 * since: 1.5.9
 * callMode: legacy
 */
import isStr = require('./isStr')
import strToBytes = require('./strToBytes')

type Input = string | number[]
// Each entry is the reflected, zero-seeded residue of a single byte.
const table: number[] = []
for (let byte = 0; byte < 256; byte++) {
  let residue = byte
  for (let bit = 0; bit < 8; bit++) residue = (residue >>> 1) ^ (residue & 1 ? 0xa001 : 0)
  table[byte] = residue
}

const compute = function exports(input: Input, previous?: number): number {
  return compute.signed(input, previous) >>> 0
}
compute.signed = function(input: Input, previous?: number): number {
  const bytes = isStr(input) ? strToBytes(input) : input
  let residue = previous! | 0
  for (let i = 0, length = bytes.length; i < length; i++) {
    const entry = table[(residue ^ bytes[i]) & 255]
    residue = ((residue >> 8) ^ entry) & 0xffff
  }
  return residue
}

const crc16: (input: Input, previous?: number) => number = compute
export = crc16
