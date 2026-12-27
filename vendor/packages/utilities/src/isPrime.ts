// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.2.0
 */

function isPrime(value: number): boolean {
  const lastDivisor = Math.floor(Math.sqrt(value))
  if (lastDivisor === Infinity) return false
  if (typeof value === 'number') {
    if (lastDivisor >= 2 && value % 2 === 0) return false
    for (let divisor = 3; divisor <= lastDivisor; divisor += 2) {
      if (value % divisor === 0) return false
    }
  } else {
    // Untyped callers can supply coercion hooks: keep each trial division in
    // order in that case. Neither path rejects fractions before the trials.
    for (let divisor = 2; divisor <= lastDivisor; divisor++) {
      if (value % divisor === 0) return false
    }
  }
  return value >= 2
}

export = isPrime
