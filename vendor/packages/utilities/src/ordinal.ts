// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.5.2
 */

const suffixes = ['th', 'st', 'nd', 'rd']

function ordinal(value: number): string {
  const digit = value % 10
  const lastPair = value % 100
  const suffix = (digit === 1 || digit === 2 || digit === 3) && lastPair !== digit + 10
    ? suffixes[digit] : suffixes[0]
  return value + suffix
}

export = ordinal
