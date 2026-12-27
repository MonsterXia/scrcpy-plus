// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function average(...values: number[]): number {
  let total = 0
  for (const value of values) total += value
  return total / values.length
}

export = average
