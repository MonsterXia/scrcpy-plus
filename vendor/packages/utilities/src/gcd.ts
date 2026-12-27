// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function gcd(a: number, b: number): number {
  // Do not take absolute values: the ordering and sign of the inputs matter.
  while (b !== 0) {
    const remainder = a % b
    if (a !== a && b !== b) {
      // NaN never reaches the base case of the original recursive calculation.
      throw new RangeError('Maximum call stack size exceeded')
    }
    a = b
    b = remainder
  }
  return a
}

export = gcd
