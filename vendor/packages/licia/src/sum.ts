// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function sum(...values: number[]): number {
  // Use ordered addition rather than separately converting each operand.
  let total = 0
  for (const value of values) total += value
  return total
}

export = sum
