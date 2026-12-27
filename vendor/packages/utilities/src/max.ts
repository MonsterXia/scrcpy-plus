// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function max(...values: number[]): number {
  // Start with the first value (including NaN or signed zero), not -Infinity.
  let winner = values[0]
  for (let index = 1; index < values.length; index++) {
    const candidate = values[index]
    if (candidate > winner) winner = candidate
  }
  return winner
}

export = max
