// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function min(...values: number[]): number {
  // A tie keeps the original value, even if its representation differs.
  let winner = values[0]
  for (let index = 1; index < values.length; index++) {
    const candidate = values[index]
    if (candidate < winner) winner = candidate
  }
  return winner
}

export = min
