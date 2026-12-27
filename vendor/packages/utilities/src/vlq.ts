// SPDX-License-Identifier: MIT
/* module
 * since: 1.4.0
 * callMode: legacy
 */
import toArr = require('./toArr')

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function encode(number: number | number[]): string {
  let result = ''
  const values = toArr(number) as number[]
  for (let i = 0, length = values.length; i < length; i++) {
    const value = values[i]
    // Signed magnitudes are deliberately folded into 32 bits.
    let word = value < 0 ? (-value << 1) + 1 : value << 1
    while (word >>> 5) {
      result += alphabet.charAt(32 + (word & 31))
      word >>>= 5
    }
    result += alphabet.charAt(word & 31)
  }
  return result
}

function decode(string: string): number[] {
  const values: number[] = []
  let word = 0
  let shift = 0
  for (let i = 0, length = string.length; i < length; i++) {
    const char = string[i]
    const index = typeof char === 'string' && char.length === 1 ? alphabet.indexOf(char) : -1
    const digit = index < 0 ? 0 : index
    word += (digit & 31) << shift
    if ((digit & 32) !== 0 && i + 1 < length) {
      shift += 5
      continue
    }
    // An unfinished group still yields a result; missing digits act as zero.
    values.push(word & 1 ? -(word >> 1) : word >> 1)
    word = 0
    shift = 0
  }
  return values
}

const vlq = { encode, decode }
export = vlq
