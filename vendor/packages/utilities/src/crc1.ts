// SPDX-License-Identifier: MIT
/* module
 * since: 1.5.7
 * callMode: legacy
 */
import isStr = require('./isStr')
import strToBytes = require('./strToBytes')

type Input = string | number[]
const compute = function exports(input: Input, previous?: number): number {
  return compute.signed(input, previous) >>> 0
}
compute.signed = function(input: Input, previous?: number): number {
  const bytes = isStr(input) ? strToBytes(input) : input
  const seed = previous! | 0
  let sum = 0
  for (let i = 0, length = bytes.length; i < length; i++) sum += bytes[i]
  return (seed + sum % 256) % 256
}

// The signed method is a writable runtime property, not in the public declaration.
const crc1: (input: Input, previous?: number) => number = compute
export = crc1
